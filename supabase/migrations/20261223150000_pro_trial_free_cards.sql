-- Free card limit and Pro trial (REQ-2026-12-23-free-card-limit-pro-trial-and-plan-sheet).
--
-- 1. pro_trial_settings (one row): when the trial began. Accounts created on or after that moment
--    have Pro for their first 7 days (168 hours). Set when this file is first run; running it
--    again never moves it. Nothing is written per student and nothing has to run at the end.
-- 2. plan_info(): the ONE place that decides a person's plan. In this order: admin, an admin's
--    choice (a row in user_plans, free or pro), the trial, Free. my_plan() and study_access() now
--    ask it, and through them the summaries, the tutor and study mode.
-- 3. Free students: study_settings.daily_free now counts cards made with AI (it keeps its number,
--    and may be 0: AI cards are then Pro only), and practice tests are Pro only.
--    study_reserve() takes the cards before the AI is called; study_settle() gives back the ones
--    the AI didn't deliver, or a failed try (at most 3 a day, as before).
-- 4. running_trials(): the accounts on a trial now, for the admin page.
--
-- Needs 20261117090000_plans.sql and 20261223120000_study_mode.sql; stops and says so if one is
-- missing. All or nothing (one transaction), safe to run twice, and safe while older app code is
-- live: my_plan, consume_summary_quota, study_access, study_charge and study_refund keep their
-- signatures and every field they returned. No trigger on auth.users: sign-up is not touched.
--
-- If one of those two older files is ever run again, run this file again after it.

BEGIN;

DO $$
BEGIN
  IF to_regclass('public.user_plans') IS NULL OR to_regclass('public.pro_requests') IS NULL
     OR to_regprocedure('public.my_plan()') IS NULL
     OR to_regprocedure('public.consume_summary_quota()') IS NULL THEN
    RAISE EXCEPTION 'Run supabase/migrations/20261117090000_plans.sql first, then this file again. Nothing was changed.';
  END IF;
  IF to_regclass('public.study_settings') IS NULL OR to_regclass('public.study_usage') IS NULL
     OR to_regprocedure('public.study_refund(uuid, date)') IS NULL THEN
    RAISE EXCEPTION 'Run supabase/migrations/20261223120000_study_mode.sql first, then this file again. Nothing was changed.';
  END IF;
END;
$$;

-- ============================================================ 1. When the trial began
CREATE TABLE IF NOT EXISTS public.pro_trial_settings (
  id boolean PRIMARY KEY DEFAULT true CONSTRAINT pro_trial_settings_single_row CHECK (id),
  starts_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.pro_trial_settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.pro_trial_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pro_trial_settings FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.pro_trial_settings TO service_role;

-- ============================================================ 2. A person's plan
-- {"plan": "free" | "pro", "source": "admin" | "choice" | "trial" | "none", "trial_ends_at"}.
-- trial_ends_at is only set while the person is on the trial. 168 hours, not '7 days': a day can
-- have 23 or 25 hours. The length is also TRIAL_DAYS in src/lib/plan-usage.ts.
CREATE OR REPLACE FUNCTION public.plan_info(_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_choice text;
  v_ends timestamptz;
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id AND role::text IN ('admin', 'super_admin')
  ) THEN
    RETURN jsonb_build_object('plan', 'pro', 'source', 'admin', 'trial_ends_at', NULL);
  END IF;
  SELECT plan INTO v_choice FROM public.user_plans WHERE user_id = _user_id;
  IF FOUND THEN
    RETURN jsonb_build_object('plan', v_choice, 'source', 'choice', 'trial_ends_at', NULL);
  END IF;
  SELECT u.created_at + interval '168 hours' INTO v_ends
    FROM auth.users u, public.pro_trial_settings t
    WHERE u.id = _user_id AND u.created_at >= t.starts_at;
  IF now() < v_ends THEN
    RETURN jsonb_build_object('plan', 'pro', 'source', 'trial', 'trial_ends_at', v_ends);
  END IF;
  RETURN jsonb_build_object('plan', 'free', 'source', 'none', 'trial_ends_at', NULL);
END;
$$;
REVOKE ALL ON FUNCTION public.plan_info(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.plan_info(uuid) TO service_role;

-- As before, plus trial_ends_at. consume_summary_quota() asks this function, so it needs no change.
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
  v_pending boolean;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not signed in' USING ERRCODE = '28000';
  END IF;
  v_plan := public.plan_info(v_uid);
  SELECT COALESCE(SUM(count), 0) INTO v_used FROM public.ai_usage
    WHERE user_id = v_uid AND feature = 'summary' AND day >= v_week;
  SELECT EXISTS (SELECT 1 FROM public.pro_requests WHERE user_id = v_uid AND status = 'pending')
    INTO v_pending;
  RETURN jsonb_build_object(
    'plan', v_plan->>'plan',
    'summaries_used_this_week', v_used,
    'free_summaries_per_week', 3,
    'pro_requested', v_pending,
    'trial_ends_at', v_plan->'trial_ends_at'
  );
END;
$$;
REVOKE ALL ON FUNCTION public.my_plan() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_plan() TO authenticated;

-- [{"user_id", "ends_at"}], ending soonest first. The WHERE only narrows the search; plan_info()
-- decides.
CREATE OR REPLACE FUNCTION public.running_trials()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    jsonb_agg(jsonb_build_object('user_id', p.id, 'ends_at', p.info->'trial_ends_at')
      ORDER BY p.created_at, p.id),
    '[]'::jsonb)
  FROM (
    SELECT u.id, u.created_at, public.plan_info(u.id) AS info
    FROM auth.users u
    WHERE u.created_at >= (SELECT starts_at FROM public.pro_trial_settings)
      AND u.created_at > now() - interval '168 hours'
  ) p
  WHERE p.info->>'source' = 'trial';
$$;
REVOKE ALL ON FUNCTION public.running_trials() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.running_trials() TO service_role;

-- ============================================================ 3. Study mode limits
ALTER TABLE public.study_settings DROP CONSTRAINT IF EXISTS study_settings_daily_free;
ALTER TABLE public.study_settings ADD CONSTRAINT study_settings_daily_free
  CHECK (daily_free BETWEEN 0 AND 100);
COMMENT ON COLUMN public.study_settings.daily_free IS
  'Cards a Free student can make with AI per day (UTC). 0 = AI cards are Pro only.';
COMMENT ON COLUMN public.study_settings.daily_pro IS
  'AI generations (a set of cards or a practice test) per Pro student per day (UTC).';

-- Cards made with AI on the Free plan. Kept apart from "used" (generations), so changing plan in
-- the middle of a day never mixes the two.
ALTER TABLE public.study_usage ADD COLUMN IF NOT EXISTS cards integer NOT NULL DEFAULT 0
  CONSTRAINT study_usage_cards CHECK (cards >= 0);

-- As before, plus: "unit" ('cards' for Free, else 'generations': what daily_limit counts), "left"
-- (of today's limit) and "day" (the UTC date both are for).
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
  RETURN jsonb_build_object(
    'enabled', COALESCE(v_settings.enabled, false),
    'admin', v_admin,
    'daily_limit', v_limit,
    'unit', CASE WHEN v_free THEN 'cards' ELSE 'generations' END,
    'left', GREATEST(0, v_limit - COALESCE(CASE WHEN v_free THEN v_usage.cards ELSE v_usage.used END, 0)),
    'day', v_day
  );
END;
$$;
REVOKE ALL ON FUNCTION public.study_access(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.study_access(uuid) TO service_role;

-- Counts one AI call before it is made. _kind: 'cards' or 'test'. Returns {"result", "day",
-- "unit", "cards"}: result is 'ok', 'off', 'pro_only', 'user_limit' or 'site_limit', and only 'ok'
-- counts anything; cards is the most cards the AI may be asked for (20, or what a Free student has
-- left). The lock on the day's row makes parallel requests take turns, so no limit can be passed.
-- study_charge() stays as it is for older app code.
CREATE OR REPLACE FUNCTION public.study_reserve(_user_id uuid, _kind text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_day date := (now() AT TIME ZONE 'utc')::date;
  v_access jsonb;
  v_calls integer;
  v_site integer;
  v_free boolean;
  v_cards integer := 20;
BEGIN
  IF _kind IS NULL OR _kind NOT IN ('cards', 'test') THEN
    RAISE EXCEPTION 'Unknown kind' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.study_usage_days (day) VALUES (v_day) ON CONFLICT (day) DO NOTHING;
  SELECT calls INTO v_calls FROM public.study_usage_days WHERE day = v_day FOR UPDATE;

  v_access := public.study_access(_user_id);
  IF NOT ((v_access->>'enabled')::boolean OR (v_access->>'admin')::boolean) THEN
    RETURN jsonb_build_object('result', 'off');
  END IF;
  v_free := v_access->>'unit' = 'cards';
  IF v_free AND (_kind = 'test' OR (v_access->>'daily_limit')::integer = 0) THEN
    RETURN jsonb_build_object('result', 'pro_only');
  END IF;
  IF COALESCE((v_access->>'left')::integer, 0) <= 0 THEN
    RETURN jsonb_build_object('result', 'user_limit', 'unit', v_access->>'unit');
  END IF;
  -- NULL (no limit) only when that was chosen; a missing settings row means 200.
  SELECT CASE WHEN site_unlimited THEN NULL ELSE site_daily END INTO v_site
    FROM public.study_settings;
  IF NOT FOUND THEN
    v_site := 200;
  END IF;
  IF v_calls >= v_site THEN
    RETURN jsonb_build_object('result', 'site_limit');
  END IF;

  UPDATE public.study_usage_days SET calls = calls + 1 WHERE day = v_day;
  IF v_free THEN
    v_cards := LEAST(v_cards, (v_access->>'left')::integer);
    INSERT INTO public.study_usage AS u (user_id, day, cards) VALUES (_user_id, v_day, v_cards)
    ON CONFLICT (user_id, day) DO UPDATE SET cards = u.cards + EXCLUDED.cards;
  ELSE
    INSERT INTO public.study_usage AS u (user_id, day, used) VALUES (_user_id, v_day, 1)
    ON CONFLICT (user_id, day) DO UPDATE SET used = u.used + 1;
  END IF;
  RETURN jsonb_build_object('result', 'ok', 'day', v_day, 'unit', v_access->>'unit',
    'cards', v_cards);
END;
$$;

-- After the AI call; _day, _unit and _reserved are what study_reserve() returned. _delivered is
-- the number of usable cards (or questions), 0 when the call failed. Cards a Free student didn't
-- get are given back: each such call used up at least one card, so this can't be repeated without
-- end. A failed call is given back at most 3 times a day; later failures stay counted.
CREATE OR REPLACE FUNCTION public.study_settle(
  _user_id uuid, _day date, _unit text, _reserved integer, _delivered integer
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF _unit IS NULL OR _unit NOT IN ('cards', 'generations') OR _delivered IS NULL
     OR _delivered < 0 OR _reserved IS NULL OR _reserved NOT BETWEEN 1 AND 20 THEN
    RAISE EXCEPTION 'Bad settlement' USING ERRCODE = '22023';
  END IF;
  IF _delivered > 0 THEN
    IF _unit = 'cards' AND _delivered < _reserved THEN
      UPDATE public.study_usage SET cards = GREATEST(0, cards - (_reserved - _delivered))
      WHERE user_id = _user_id AND day = _day;
    END IF;
    RETURN true;
  END IF;
  IF _unit = 'generations' THEN
    RETURN public.study_refund(_user_id, _day);
  END IF;
  UPDATE public.study_usage_days SET failed = failed + 1 WHERE day = _day AND failed < calls;
  UPDATE public.study_usage SET cards = cards - _reserved, refunded = refunded + 1
  WHERE user_id = _user_id AND day = _day AND cards >= _reserved AND refunded < 3;
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.study_reserve(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.study_settle(uuid, date, text, integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.study_reserve(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.study_settle(uuid, date, text, integer, integer) TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;

-- ============================================================ Check (reads only): every row should say ok = true
SELECT 'the trial has a start date, and it is not in the future' AS check,
  (SELECT count(*) = 1 AND bool_and(starts_at <= now()) FROM public.pro_trial_settings) AS ok
UNION ALL SELECT 'no account from before that date is on a trial', NOT EXISTS (
  SELECT 1 FROM auth.users u, public.pro_trial_settings t
  WHERE u.created_at < t.starts_at AND public.plan_info(u.id)->>'source' = 'trial')
UNION ALL SELECT 'plans use the new rules',
  pg_get_functiondef('public.my_plan()'::regprocedure) LIKE '%plan_info%'
UNION ALL SELECT 'study mode uses the new rules',
  pg_get_functiondef('public.study_access(uuid)'::regprocedure) LIKE '%plan_info%'
UNION ALL SELECT 'Free students have a card limit of 0 to 100 a day',
  (SELECT count(*) = 1 AND bool_and(daily_free BETWEEN 0 AND 100) FROM public.study_settings)
UNION ALL SELECT 'students cannot call the server-only functions', NOT (
  has_function_privilege('authenticated', 'public.plan_info(uuid)', 'EXECUTE')
  OR has_function_privilege('authenticated', 'public.running_trials()', 'EXECUTE')
  OR has_function_privilege('authenticated', 'public.study_access(uuid)', 'EXECUTE')
  OR has_function_privilege('authenticated', 'public.study_reserve(uuid, text)', 'EXECUTE')
  OR has_function_privilege('authenticated',
    'public.study_settle(uuid, date, text, integer, integer)', 'EXECUTE'))
UNION ALL SELECT 'students cannot read the trial setting',
  NOT has_table_privilege('authenticated', 'public.pro_trial_settings', 'SELECT');
