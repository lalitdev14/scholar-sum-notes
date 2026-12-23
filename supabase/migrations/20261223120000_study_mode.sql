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
-- 5. consume_ai_quota(): one new feature, 'study' (10 a day). Every other limit is unchanged.
--
-- Additive only (safe while the current production code is live). Idempotent: safe to run twice.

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
    AND EXISTS (
      SELECT 1 FROM public.enrollments e
      WHERE e.class_id = study_cards.class_id AND e.user_id = auth.uid()
    )
  );
DROP POLICY IF EXISTS study_cards_update_own ON public.study_cards;
CREATE POLICY study_cards_update_own ON public.study_cards
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS study_reviews_select_own ON public.study_reviews;
CREATE POLICY study_reviews_select_own ON public.study_reviews
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
-- Reviews are never changed; they go away with their card.
DROP POLICY IF EXISTS study_reviews_insert_own ON public.study_reviews;
CREATE POLICY study_reviews_insert_own ON public.study_reviews
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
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

-- ============================================================ 5. AI limit
-- Copied from 20261115120000_security_hardening.sql (the newest definition); only the 'study'
-- line is new.
CREATE OR REPLACE FUNCTION public.consume_ai_quota(_feature text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_limit integer;
  v_count integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not signed in' USING ERRCODE = '28000';
  END IF;
  v_limit := CASE _feature
    WHEN 'summary' THEN 20          -- note summaries
    WHEN 'handwriting' THEN 80      -- handwriting pages converted
    WHEN 'slide_overview' THEN 150  -- slide overviews
    WHEN 'audio' THEN 1500          -- ~10-20 s audio chunks (about 5+ hours)
    WHEN 'study' THEN 10            -- flashcards or a practice test made from notes
    ELSE 0
  END;
  -- Admins get 5x for testing and support.
  IF EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = v_uid AND role::text IN ('admin', 'super_admin')) THEN
    v_limit := v_limit * 5;
  END IF;

  INSERT INTO public.ai_usage AS u (user_id, feature, day, count)
  VALUES (v_uid, _feature, (now() AT TIME ZONE 'utc')::date, 1)
  ON CONFLICT (user_id, feature, day)
  DO UPDATE SET count = u.count + 1
  WHERE u.count < v_limit
  RETURNING u.count INTO v_count;

  RETURN v_count IS NOT NULL AND v_count <= v_limit;
END;
$$;
REVOKE ALL ON FUNCTION public.consume_ai_quota(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.consume_ai_quota(text) TO authenticated;

NOTIFY pgrst, 'reload schema';
