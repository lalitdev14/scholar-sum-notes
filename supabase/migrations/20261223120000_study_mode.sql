-- Study mode (REQ-2026-12-23-study-mode-with-flashcards-and-practice-).
--
-- 1. study_cards:   a student's own flashcards for a class, with the current review schedule.
-- 2. study_reviews: one row per rating (Again / Hard / Good / Easy). The id is chosen on the
--    device, so a rating sent twice (offline retry) is stored once.
-- 3. The schedule on a card is always worked out by the database from ALL of that card's
--    reviews in the order they were made (reviewed_at, id), never sent by the browser. Reviews
--    that arrive late or from two devices therefore end in the same state whatever the order
--    they arrive in. The rules are the same as src/lib/study-schedule.ts (keep the two in sync).
-- 4. record_study_review(): stores one rating and returns the card's new schedule.
-- 5. study_settings (one row, changed in Admin -> Study mode) and study_open(): study mode starts
--    OFF for students; admins can try it.
-- 6. study_usage, study_usage_days, study_charge(), study_refund(): the daily limits for making
--    cards and tests with AI, per student and for the whole site. Server (service role) only.
--    consume_ai_quota() and every other AI limit are not touched.
--
-- Additive only (safe while the current production code is live). Idempotent: safe to run twice,
-- and running it again keeps the saved settings and the counts.

-- ============================================================ 0. Settings and the off switch
-- RLS on, no policies and no grants for anon / authenticated: browsers can't read or write it.
-- The bounds match src/lib/study-settings.ts.
CREATE TABLE IF NOT EXISTS public.study_settings (
  id boolean PRIMARY KEY DEFAULT true CONSTRAINT study_settings_single_row CHECK (id),
  -- On for students. Admins can always use study mode, to try it first.
  enabled boolean NOT NULL DEFAULT false,
  -- AI generations (a set of cards or a practice test) per student per day (UTC).
  daily_free integer NOT NULL DEFAULT 3
    CONSTRAINT study_settings_daily_free CHECK (daily_free BETWEEN 1 AND 100),
  daily_pro integer NOT NULL DEFAULT 10
    CONSTRAINT study_settings_daily_pro CHECK (daily_pro BETWEEN 1 AND 100),
  -- AI generations per day for everyone together, admins included.
  site_daily integer NOT NULL DEFAULT 200
    CONSTRAINT study_settings_site_daily CHECK (site_daily BETWEEN 1 AND 10000),
  -- Only true when a super admin explicitly chose "no limit".
  site_unlimited boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users (id) ON DELETE SET NULL
);
INSERT INTO public.study_settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.study_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.study_settings FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.study_settings TO service_role;

-- Whether the signed-in person may use study mode now: on for students, or an admin.
-- Used by the rules below, so writing cards and ratings is refused while study mode is off.
CREATE OR REPLACE FUNCTION public.study_open()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS (SELECT 1 FROM public.study_settings WHERE enabled)
    OR EXISTS (
      SELECT 1 FROM public.user_roles
      WHERE user_id = auth.uid() AND role::text IN ('admin', 'super_admin')
    )
  );
$$;
REVOKE ALL ON FUNCTION public.study_open() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.study_open() TO authenticated, service_role;

-- ============================================================ 1. Cards
CREATE TABLE IF NOT EXISTS public.study_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  class_id uuid NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  front text NOT NULL CONSTRAINT study_cards_front_len
    CHECK (char_length(btrim(front)) >= 1 AND char_length(front) <= 500),
  back text NOT NULL CONSTRAINT study_cards_back_len
    CHECK (char_length(btrim(back)) >= 1 AND char_length(back) <= 2000),
  -- 'notes' = made from the student's notes, 'own' = written by hand, 'test' = a missed question.
  source text NOT NULL DEFAULT 'own' CHECK (source IN ('notes', 'own', 'test')),
  created_at timestamptz NOT NULL DEFAULT now(),
  -- Set by "Delete" so Undo can bring the card back; the app removes such rows after a day.
  deleted_at timestamptz,
  -- Schedule, written only by apply_study_review(). ease is in thousandths (2500 = 2.5).
  reps integer NOT NULL DEFAULT 0,
  lapses integer NOT NULL DEFAULT 0,
  ease integer NOT NULL DEFAULT 2500 CHECK (ease BETWEEN 1300 AND 3000),
  interval_days integer NOT NULL DEFAULT 0 CHECK (interval_days BETWEEN 0 AND 180),
  -- The student's local date the card is next due; NULL = never reviewed (due now).
  due_on date,
  last_reviewed_at timestamptz
);
CREATE INDEX IF NOT EXISTS study_cards_user_class_idx ON public.study_cards (user_id, class_id);
CREATE INDEX IF NOT EXISTS study_cards_class_idx ON public.study_cards (class_id);

COMMENT ON TABLE public.study_cards IS
  'Private flashcards of one student for one class. Schedule columns are written only by the database from study_reviews.';

-- ============================================================ 2. Reviews
CREATE TABLE IF NOT EXISTS public.study_reviews (
  id uuid PRIMARY KEY,
  card_id uuid NOT NULL REFERENCES public.study_cards(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 4), -- 1 again, 2 hard, 3 good, 4 easy
  reviewed_at timestamptz NOT NULL,
  -- The student's local date when they rated the card.
  review_day date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS study_reviews_card_order_idx
  ON public.study_reviews (card_id, reviewed_at, id);
CREATE INDEX IF NOT EXISTS study_reviews_user_idx ON public.study_reviews (user_id);

COMMENT ON TABLE public.study_reviews IS
  'One row per flashcard rating. The id comes from the device, so a retried rating is stored once.';

-- ============================================================ 3. Access
-- Students choose the text and the class; the schedule columns are not theirs to write.
-- While study mode is off, nothing can be added or changed. Reading and deleting one's own cards
-- always works: removing a class "with my data" must delete them too.
REVOKE ALL ON public.study_cards, public.study_reviews FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.study_cards TO authenticated;
GRANT INSERT (id, user_id, class_id, front, back, source) ON public.study_cards TO authenticated;
GRANT UPDATE (front, back, deleted_at) ON public.study_cards TO authenticated;
GRANT SELECT ON public.study_reviews TO authenticated;
GRANT INSERT (id, card_id, user_id, rating, reviewed_at, review_day)
  ON public.study_reviews TO authenticated;
GRANT ALL ON public.study_cards, public.study_reviews TO service_role;

ALTER TABLE public.study_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_reviews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS study_cards_select_own ON public.study_cards;
CREATE POLICY study_cards_select_own ON public.study_cards
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS study_cards_delete_own ON public.study_cards;
CREATE POLICY study_cards_delete_own ON public.study_cards
  FOR DELETE TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS study_cards_insert_enrolled ON public.study_cards;
CREATE POLICY study_cards_insert_enrolled ON public.study_cards
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND (SELECT public.study_open())
    AND EXISTS (
      SELECT 1 FROM public.enrollments e
      WHERE e.class_id = study_cards.class_id AND e.user_id = auth.uid()
    )
  );
DROP POLICY IF EXISTS study_cards_update_own ON public.study_cards;
CREATE POLICY study_cards_update_own ON public.study_cards
  FOR UPDATE TO authenticated USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id AND (SELECT public.study_open()));

DROP POLICY IF EXISTS study_reviews_select_own ON public.study_reviews;
CREATE POLICY study_reviews_select_own ON public.study_reviews
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
-- Reviews are never changed; they go away with their card.
DROP POLICY IF EXISTS study_reviews_insert_own ON public.study_reviews;
CREATE POLICY study_reviews_insert_own ON public.study_reviews
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND (SELECT public.study_open())
    AND EXISTS (
      SELECT 1 FROM public.study_cards c
      WHERE c.id = study_reviews.card_id AND c.user_id = auth.uid()
    )
  );

-- ============================================================ 4. Schedule
-- A device with a wrong clock must not hide a card for months: a time in the future becomes
-- now, and the local date must be within a day of the UTC date (every real time zone is).
CREATE OR REPLACE FUNCTION public.clamp_study_review()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_utc date;
BEGIN
  IF NEW.reviewed_at > now() + interval '5 minutes' THEN
    NEW.reviewed_at := now();
  END IF;
  v_utc := (NEW.reviewed_at AT TIME ZONE 'utc')::date;
  NEW.review_day := GREATEST(v_utc - 1, LEAST(v_utc + 1, NEW.review_day));
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.clamp_study_review() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS study_reviews_clamp ON public.study_reviews;
CREATE TRIGGER study_reviews_clamp
  BEFORE INSERT ON public.study_reviews
  FOR EACH ROW EXECUTE FUNCTION public.clamp_study_review();

-- Replays every review of the card, oldest first. Same rules as src/lib/study-schedule.ts.
CREATE OR REPLACE FUNCTION public.apply_study_review()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r record;
  v_reps integer := 0;
  v_lapses integer := 0;
  v_ease integer := 2500;
  v_interval integer := 0;
  v_due date := NULL;
  v_last timestamptz := NULL;
  v_hard integer;
  v_good integer;
  v_easy integer;
BEGIN
  -- One replay at a time per card: a parallel review waits here, then sees this one.
  -- (NO KEY: a plain FOR UPDATE would deadlock with the foreign key check of that review.)
  PERFORM 1 FROM public.study_cards WHERE id = NEW.card_id FOR NO KEY UPDATE;
  FOR r IN
    SELECT rating, reviewed_at, review_day FROM public.study_reviews
    WHERE card_id = NEW.card_id
    ORDER BY reviewed_at, id
  LOOP
    v_last := r.reviewed_at;
    IF r.rating = 1 THEN
      IF v_reps > 0 THEN
        v_lapses := v_lapses + 1;
        v_ease := GREATEST(1300, v_ease - 200);
      END IF;
      v_reps := 0;
      v_interval := 0;
      v_due := r.review_day;
    ELSIF v_due IS NOT NULL AND r.review_day < v_due THEN
      NULL; -- not due yet (e.g. already rated on another device): the schedule stays
    ELSE
      IF v_reps = 0 THEN
        v_interval := CASE r.rating WHEN 2 THEN 1 WHEN 3 THEN 2 ELSE 4 END;
      ELSE
        v_hard := GREATEST(v_interval + 1, (v_interval * 12 + 5) / 10);
        v_good := GREATEST(v_hard + 1, (v_interval * v_ease + 500) / 1000);
        v_easy := GREATEST(v_good + 1, (v_interval * v_ease * 13 + 5000) / 10000);
        v_interval := LEAST(180, CASE r.rating WHEN 2 THEN v_hard WHEN 3 THEN v_good ELSE v_easy END);
      END IF;
      v_ease := LEAST(3000, GREATEST(1300,
        v_ease + CASE r.rating WHEN 2 THEN -150 WHEN 4 THEN 150 ELSE 0 END));
      v_reps := v_reps + 1;
      v_due := r.review_day + v_interval;
    END IF;
  END LOOP;
  UPDATE public.study_cards
  SET reps = v_reps, lapses = v_lapses, ease = v_ease, interval_days = v_interval,
      due_on = v_due, last_reviewed_at = v_last
  WHERE id = NEW.card_id;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.apply_study_review() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS study_reviews_apply ON public.study_reviews;
CREATE TRIGGER study_reviews_apply
  AFTER INSERT ON public.study_reviews
  FOR EACH ROW EXECUTE FUNCTION public.apply_study_review();

-- Stores one rating (once, however often it is sent) and returns the card with its new
-- schedule. No row back means the card no longer exists. Runs as the student: RLS applies.
-- While study mode is off it refuses with the text the app knows (STUDY_OFF in
-- src/lib/study-settings.ts); the device then keeps the rating and sends it again later.
CREATE OR REPLACE FUNCTION public.record_study_review(
  _id uuid, _card_id uuid, _rating integer, _reviewed_at timestamptz, _review_day date
)
RETURNS SETOF public.study_cards
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not signed in' USING ERRCODE = '28000';
  END IF;
  IF NOT public.study_open() THEN
    RAISE EXCEPTION 'Study mode isn''t available right now.' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.study_cards c WHERE c.id = _card_id AND c.user_id = auth.uid()
  ) THEN
    RETURN;
  END IF;
  INSERT INTO public.study_reviews (id, card_id, user_id, rating, reviewed_at, review_day)
  VALUES (_id, _card_id, auth.uid(), _rating::smallint, _reviewed_at, _review_day)
  ON CONFLICT (id) DO NOTHING;
  RETURN QUERY SELECT c.* FROM public.study_cards c
    WHERE c.id = _card_id AND c.user_id = auth.uid();
END;
$$;
REVOKE ALL ON FUNCTION public.record_study_review(uuid, uuid, integer, timestamptz, date)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_study_review(uuid, uuid, integer, timestamptz, date)
  TO authenticated;

-- ============================================================ 5. AI limits
-- Per student and day. used: tries that count against the student. refunded: tries given back
-- because the AI failed (at most 3 a day), so a student can cause at most limit + 3 AI calls.
CREATE TABLE IF NOT EXISTS public.study_usage (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  day date NOT NULL,
  used integer NOT NULL DEFAULT 0 CHECK (used >= 0),
  refunded integer NOT NULL DEFAULT 0 CHECK (refunded BETWEEN 0 AND 3),
  PRIMARY KEY (user_id, day)
);
-- Whole site per day. calls: every AI generation started, failed ones too (they can cost money),
-- never lowered, not even when an account is deleted. failed: how many of them failed.
CREATE TABLE IF NOT EXISTS public.study_usage_days (
  day date PRIMARY KEY,
  calls integer NOT NULL DEFAULT 0 CHECK (calls >= 0),
  failed integer NOT NULL DEFAULT 0 CHECK (failed >= 0)
);
ALTER TABLE public.study_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_usage_days ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.study_usage, public.study_usage_days FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.study_usage, public.study_usage_days TO service_role;

-- What one person may do: {"enabled", "admin", "daily_limit"}. Admins count as Pro and get 5x,
-- like every other AI limit.
CREATE OR REPLACE FUNCTION public.study_access(_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_settings public.study_settings;
  v_admin boolean;
  v_pro boolean;
BEGIN
  SELECT * INTO v_settings FROM public.study_settings;
  v_admin := EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id AND role::text IN ('admin', 'super_admin')
  );
  v_pro := EXISTS (SELECT 1 FROM public.user_plans WHERE user_id = _user_id AND plan = 'pro');
  RETURN jsonb_build_object(
    'enabled', COALESCE(v_settings.enabled, false),
    'admin', v_admin,
    'daily_limit', CASE
      WHEN v_admin THEN COALESCE(v_settings.daily_pro, 10) * 5
      WHEN v_pro THEN COALESCE(v_settings.daily_pro, 10)
      ELSE COALESCE(v_settings.daily_free, 3)
    END
  );
END;
$$;

-- Counts one AI generation before the AI is called. Returns {"result", "day"}: 'ok', 'off',
-- 'user_limit' or 'site_limit'; only 'ok' counts anything. The lock on the day's row makes
-- parallel requests take turns, so neither limit can be passed.
CREATE OR REPLACE FUNCTION public.study_charge(_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_day date := (now() AT TIME ZONE 'utc')::date;
  v_access jsonb;
  v_calls integer;
  v_used integer;
  v_site integer;
BEGIN
  INSERT INTO public.study_usage_days (day) VALUES (v_day) ON CONFLICT (day) DO NOTHING;
  SELECT calls INTO v_calls FROM public.study_usage_days WHERE day = v_day FOR UPDATE;

  v_access := public.study_access(_user_id);
  IF NOT ((v_access->>'enabled')::boolean OR (v_access->>'admin')::boolean) THEN
    RETURN jsonb_build_object('result', 'off');
  END IF;
  SELECT used INTO v_used FROM public.study_usage WHERE user_id = _user_id AND day = v_day;
  IF COALESCE(v_used, 0) >= (v_access->>'daily_limit')::integer THEN
    RETURN jsonb_build_object('result', 'user_limit');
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
  INSERT INTO public.study_usage AS u (user_id, day, used) VALUES (_user_id, v_day, 1)
  ON CONFLICT (user_id, day) DO UPDATE SET used = u.used + 1;
  RETURN jsonb_build_object('result', 'ok', 'day', v_day);
END;
$$;

-- Gives a failed try back to the student, at most 3 a day; later failures stay counted. The
-- site-wide count is never given back. _day is the day study_charge() returned.
CREATE OR REPLACE FUNCTION public.study_refund(_user_id uuid, _day date)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.study_usage_days SET failed = failed + 1 WHERE day = _day AND failed < calls;
  UPDATE public.study_usage SET used = used - 1, refunded = refunded + 1
  WHERE user_id = _user_id AND day = _day AND used > 0 AND refunded < 3;
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.study_access(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.study_charge(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.study_refund(uuid, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.study_access(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.study_charge(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.study_refund(uuid, date) TO service_role;

NOTIFY pgrst, 'reload schema';
