-- Pro Plus, the third plan (REQ-2026-12-23-pro-plus-plan).
--
-- Pro Plus is Pro with higher tutor and Study limits, so it is stored as Pro plus a mark:
-- user_plans.plan stays 'pro' and user_plans.tier says 'pro_plus'. Older app code only knows
-- 'free' and 'pro' and reads or writes plan alone, so a Pro Plus student is Pro there.
--
-- 1. user_plans.tier. A trigger clears it whenever plan is not 'pro', so older code that moves a
--    student to Free, and later back to Pro, never brings an old Pro Plus back.
-- 2. pro_requests.plan: which plan a student asks for ('pro' unless it says 'pro_plus'). Asking
--    gives nothing; an admin decides.
-- 3. plan_info() and my_plan() also return "tier": 'free', 'pro' or 'pro_plus'. The trial and
--    admins are 'pro'; an admin who was given Pro Plus keeps it. my_plan() also returns
--    "requested_plan".
-- 4. Limits: study_settings.daily_pro_plus (30), and tutor_settings.daily_messages_pro_plus and
--    daily_tokens_pro_plus (empty = the server's own default, 600 and 900,000). Pro Plus never
--    gets less than Pro, also when only the Pro limit is raised later.
--
-- Needs 20261117090000_plans.sql, 20261222190000_tutor_settings.sql, 20261223120000_study_mode.sql
-- and 20261223150000_pro_trial_free_cards.sql; stops and says so if one is missing. All or nothing
-- (one transaction), safe to run twice, and safe while older app code is live: functions keep their
-- signatures and every field they returned. No student's plan and no saved setting changes.
--
-- If the plans, study mode or trial file is ever run again, run this file again after it.

BEGIN;

DO $$
BEGIN
  IF to_regclass('public.user_plans') IS NULL OR to_regclass('public.pro_requests') IS NULL THEN
    RAISE EXCEPTION 'Run supabase/migrations/20261117090000_plans.sql first, then this file again. Nothing was changed.';
  END IF;
  IF to_regclass('public.tutor_settings') IS NULL THEN
    RAISE EXCEPTION 'Run supabase/migrations/20261222190000_tutor_settings.sql first, then this file again. Nothing was changed.';
  END IF;
  IF to_regclass('public.study_settings') IS NULL OR to_regclass('public.study_usage') IS NULL THEN
    RAISE EXCEPTION 'Run supabase/migrations/20261223120000_study_mode.sql first, then this file again. Nothing was changed.';
  END IF;
  IF to_regclass('public.pro_trial_settings') IS NULL
     OR to_regprocedure('public.plan_info(uuid)') IS NULL
     OR to_regprocedure('public.study_reserve(uuid, text)') IS NULL THEN
    RAISE EXCEPTION 'Run supabase/migrations/20261223150000_pro_trial_free_cards.sql first, then this file again. Nothing was changed.';
  END IF;
END;
$$;

-- ============================================================ 1. Who has Pro Plus
ALTER TABLE public.user_plans ADD COLUMN IF NOT EXISTS tier text
  CONSTRAINT user_plans_tier CHECK (tier = 'pro_plus');
COMMENT ON COLUMN public.user_plans.tier IS
  '''pro_plus'' on top of plan = ''pro'', else empty. Cleared when plan is not ''pro''.';

CREATE OR REPLACE FUNCTION public.clear_plan_tier()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.plan IS DISTINCT FROM 'pro' THEN
    NEW.tier := NULL;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.clear_plan_tier() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS user_plans_clear_tier ON public.user_plans;
CREATE TRIGGER user_plans_clear_tier
  BEFORE INSERT OR UPDATE ON public.user_plans
  FOR EACH ROW EXECUTE FUNCTION public.clear_plan_tier();

-- ============================================================ 2. What a student asks for
ALTER TABLE public.pro_requests ADD COLUMN IF NOT EXISTS plan text NOT NULL DEFAULT 'pro'
  CONSTRAINT pro_requests_plan CHECK (plan IN ('pro', 'pro_plus'));

-- Row level security already stops students from writing plans or changing requests; they don't
-- need the privileges either. Asking (INSERT, own and pending only) and reading stay.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.user_plans FROM PUBLIC, anon, authenticated;
REVOKE UPDATE, DELETE, TRUNCATE ON public.pro_requests FROM PUBLIC, anon, authenticated;

-- ============================================================ 3. A person's plan
-- As before, plus "tier".
CREATE OR REPLACE FUNCTION public.plan_info(_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_choice text;
  v_tier text;
  v_ends timestamptz;
BEGIN
  SELECT plan, CASE WHEN plan = 'pro' THEN COALESCE(tier, 'pro') ELSE 'free' END
    INTO v_choice, v_tier FROM public.user_plans WHERE user_id = _user_id;
  IF EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id AND role::text IN ('admin', 'super_admin')
  ) THEN
    RETURN jsonb_build_object('plan', 'pro', 'source', 'admin', 'trial_ends_at', NULL,
      'tier', CASE WHEN v_tier = 'pro_plus' THEN 'pro_plus' ELSE 'pro' END);
  END IF;
  IF v_choice IS NOT NULL THEN
    RETURN jsonb_build_object('plan', v_choice, 'source', 'choice', 'trial_ends_at', NULL,
      'tier', v_tier);
  END IF;
  SELECT u.created_at + interval '168 hours' INTO v_ends
    FROM auth.users u, public.pro_trial_settings t
    WHERE u.id = _user_id AND u.created_at >= t.starts_at;
  IF now() < v_ends THEN
    RETURN jsonb_build_object('plan', 'pro', 'source', 'trial', 'trial_ends_at', v_ends,
      'tier', 'pro');
  END IF;
  RETURN jsonb_build_object('plan', 'free', 'source', 'none', 'trial_ends_at', NULL,
    'tier', 'free');
END;
$$;
REVOKE ALL ON FUNCTION public.plan_info(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.plan_info(uuid) TO service_role;

-- As before, plus "tier" and "requested_plan" (the plan of the request that is waiting, or null).
CREATE OR REPLACE FUNCTION public.my_plan()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_plan jsonb;
  v_week date := date_trunc('week', (now() AT TIME ZONE 'utc'))::date;
  v_used int;
  v_requested text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not signed in' USING ERRCODE = '28000';
  END IF;
  v_plan := public.plan_info(v_uid);
  SELECT COALESCE(SUM(count), 0) INTO v_used FROM public.ai_usage
    WHERE user_id = v_uid AND feature = 'summary' AND day >= v_week;
  SELECT plan INTO v_requested FROM public.pro_requests
    WHERE user_id = v_uid AND status = 'pending';
  RETURN jsonb_build_object(
    'plan', v_plan->>'plan',
    'tier', v_plan->>'tier',
    'summaries_used_this_week', v_used,
    'free_summaries_per_week', 3,
    'pro_requested', v_requested IS NOT NULL,
    'requested_plan', v_requested,
    'trial_ends_at', v_plan->'trial_ends_at'
  );
END;
$$;
REVOKE ALL ON FUNCTION public.my_plan() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_plan() TO authenticated;

-- ============================================================ 4. Limits
ALTER TABLE public.study_settings ADD COLUMN IF NOT EXISTS daily_pro_plus integer NOT NULL DEFAULT 30
  CONSTRAINT study_settings_daily_pro_plus CHECK (daily_pro_plus BETWEEN 1 AND 100);
COMMENT ON COLUMN public.study_settings.daily_pro_plus IS
  'AI generations per Pro Plus student per day (UTC). Never less than daily_pro.';

ALTER TABLE public.tutor_settings ADD COLUMN IF NOT EXISTS daily_messages_pro_plus integer
  CONSTRAINT tutor_settings_msgs_pro_plus CHECK (daily_messages_pro_plus BETWEEN 1 AND 10000);
ALTER TABLE public.tutor_settings ADD COLUMN IF NOT EXISTS daily_tokens_pro_plus integer
  CONSTRAINT tutor_settings_tokens_pro_plus
  CHECK (daily_tokens_pro_plus BETWEEN 1000 AND 100000000);

-- As before, plus the Pro Plus limit and "tier". study_reserve() and study_charge() ask this
-- function, so they need no change.
CREATE OR REPLACE FUNCTION public.study_access(_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_day date := (now() AT TIME ZONE 'utc')::date;
  v_settings public.study_settings;
  v_usage public.study_usage;
  v_plan jsonb := public.plan_info(_user_id);
  v_admin boolean := v_plan->>'source' = 'admin';
  v_free boolean := v_plan->>'plan' = 'free';
  v_limit integer;
BEGIN
  SELECT * INTO v_settings FROM public.study_settings;
  SELECT * INTO v_usage FROM public.study_usage WHERE user_id = _user_id AND day = v_day;
  v_limit := CASE
    WHEN v_admin THEN COALESCE(v_settings.daily_pro, 10) * 5
    WHEN v_free THEN COALESCE(v_settings.daily_free, 3)
    ELSE COALESCE(v_settings.daily_pro, 10)
  END;
  IF v_plan->>'tier' = 'pro_plus' THEN
    v_limit := GREATEST(v_limit, COALESCE(v_settings.daily_pro_plus, 30));
  END IF;
  RETURN jsonb_build_object(
    'enabled', COALESCE(v_settings.enabled, false),
    'admin', v_admin,
    'daily_limit', v_limit,
    'unit', CASE WHEN v_free THEN 'cards' ELSE 'generations' END,
    'left', GREATEST(0, v_limit - COALESCE(CASE WHEN v_free THEN v_usage.cards ELSE v_usage.used END, 0)),
    'day', v_day,
    'tier', v_plan->>'tier'
  );
END;
$$;
REVOKE ALL ON FUNCTION public.study_access(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.study_access(uuid) TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;

-- ============================================================ Check (reads only): every row should say ok = true
SELECT 'Pro Plus is only ever on top of Pro' AS check, NOT EXISTS (
  SELECT 1 FROM public.user_plans WHERE tier IS NOT NULL AND plan <> 'pro') AS ok
UNION ALL SELECT 'every Pro Plus student is Pro for older app code', NOT EXISTS (
  SELECT 1 FROM public.user_plans
  WHERE tier = 'pro_plus' AND public.plan_info(user_id)->>'plan' IS DISTINCT FROM 'pro')
UNION ALL SELECT 'the trial gives Pro, not Pro Plus', NOT EXISTS (
  SELECT 1 FROM auth.users u CROSS JOIN LATERAL public.plan_info(u.id) AS i(info)
  WHERE u.created_at > now() - interval '168 hours'
    AND i.info->>'source' = 'trial' AND i.info->>'tier' <> 'pro')
UNION ALL SELECT 'plans use the new rules',
  pg_get_functiondef('public.plan_info(uuid)'::regprocedure) LIKE '%pro_plus%'
  AND pg_get_functiondef('public.my_plan()'::regprocedure) LIKE '%requested_plan%'
UNION ALL SELECT 'study mode uses the new rules',
  pg_get_functiondef('public.study_access(uuid)'::regprocedure) LIKE '%daily_pro_plus%'
UNION ALL SELECT 'moving a student to Free takes Pro Plus away', EXISTS (
  SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.user_plans'::regclass
    AND tgname = 'user_plans_clear_tier' AND tgenabled IN ('O', 'A'))
UNION ALL SELECT 'study mode has a Pro Plus limit of 1 to 100 a day',
  (SELECT count(*) = 1 AND bool_and(daily_pro_plus BETWEEN 1 AND 100) FROM public.study_settings)
UNION ALL SELECT 'the tutor has its Pro Plus limits', (SELECT count(*) = 2
  FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tutor_settings'
    AND column_name IN ('daily_messages_pro_plus', 'daily_tokens_pro_plus'))
UNION ALL SELECT 'students cannot write plans or change requests', NOT (
  has_table_privilege('authenticated', 'public.user_plans', 'INSERT, UPDATE, DELETE')
  OR has_table_privilege('authenticated', 'public.pro_requests', 'UPDATE, DELETE'))
UNION ALL SELECT 'students cannot reach the settings or the server-only functions', NOT (
  has_table_privilege('authenticated', 'public.study_settings', 'SELECT, INSERT, UPDATE, DELETE')
  OR has_table_privilege('authenticated', 'public.tutor_settings', 'SELECT, INSERT, UPDATE, DELETE')
  OR has_function_privilege('authenticated', 'public.plan_info(uuid)', 'EXECUTE')
  OR has_function_privilege('authenticated', 'public.study_access(uuid)', 'EXECUTE'));
