-- University academic calendar (REQ-2026-12-22-university-academic-calendar).
--
-- 1. university_calendar_events: term dates, last day of classes, final exams, holidays,
--    no-class days, reading days and substitution days ("classes meet according to a Monday
--    schedule") per university. Public calendar information: any signed-in user may read it;
--    nobody writes from the browser (admins change it through server functions with the
--    service role, step-up confirmed and audit-logged).
-- 2. class_completion: a student's own "my final for this class is done" date per class.
--    Private: each student reads and writes only their own rows.
--
-- Additive only (safe while the current production code is live). Idempotent: safe to run twice.
-- The NYU seed is in 20261222120100_seed_nyu_academic_calendar.sql.

-- ============================================================ 1. Calendar events
CREATE TABLE IF NOT EXISTS public.university_calendar_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  university_id uuid NOT NULL REFERENCES public.universities(id) ON DELETE CASCADE,
  -- e.g. 'Fall 2026'.
  term text NOT NULL CHECK (char_length(btrim(term)) BETWEEN 1 AND 40),
  kind text NOT NULL CHECK (kind IN (
    'term_start', 'classes_end', 'finals_start', 'finals_end', 'term_end',
    'holiday', 'no_classes', 'reading_day', 'classes_follow'
  )),
  start_date date NOT NULL,
  -- Last day of a range (a break); null for a single day.
  end_date date,
  -- For classes_follow only: the weekday whose classes meet that day, 0 = Monday … 6 = Sunday
  -- (same numbering as class_sections.meetings[].day).
  follows_weekday smallint CHECK (follows_weekday BETWEEN 0 AND 6),
  label text NOT NULL DEFAULT '' CHECK (char_length(label) <= 200),
  source_url text CHECK (source_url IS NULL OR char_length(source_url) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT university_calendar_events_range CHECK (end_date IS NULL OR end_date >= start_date),
  CONSTRAINT university_calendar_events_range_len
    CHECK (end_date IS NULL OR end_date - start_date <= 120),
  CONSTRAINT university_calendar_events_follows
    CHECK ((kind = 'classes_follow') = (follows_weekday IS NOT NULL)),
  CONSTRAINT university_calendar_events_key UNIQUE (university_id, term, kind, start_date)
);

COMMENT ON TABLE public.university_calendar_events IS
  'Academic calendar per university (term dates, holidays, substitution days). Read: signed-in users. Write: service role only (admin portal).';
COMMENT ON COLUMN public.university_calendar_events.follows_weekday IS
  'classes_follow only: 0 = Monday … 6 = Sunday (classes of that weekday meet on start_date).';

CREATE INDEX IF NOT EXISTS university_calendar_events_uni_date_idx
  ON public.university_calendar_events (university_id, start_date);

REVOKE ALL ON public.university_calendar_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.university_calendar_events TO authenticated;
GRANT ALL ON public.university_calendar_events TO service_role;

ALTER TABLE public.university_calendar_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS university_calendar_events_select ON public.university_calendar_events;
CREATE POLICY university_calendar_events_select ON public.university_calendar_events
  FOR SELECT TO authenticated USING (true);

DROP TRIGGER IF EXISTS university_calendar_events_set_updated_at ON public.university_calendar_events;
CREATE TRIGGER university_calendar_events_set_updated_at
  BEFORE UPDATE ON public.university_calendar_events
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================ 2. Class completion
CREATE TABLE IF NOT EXISTS public.class_completion (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  class_id uuid NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  -- The student's final / last class for this class: no lectures or reminders from this day on.
  completed_on date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT class_completion_pkey PRIMARY KEY (user_id, class_id)
);

REVOKE ALL ON public.class_completion FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.class_completion TO authenticated;
GRANT ALL ON public.class_completion TO service_role;

ALTER TABLE public.class_completion ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS class_completion_select_own ON public.class_completion;
CREATE POLICY class_completion_select_own ON public.class_completion
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS class_completion_insert_own ON public.class_completion;
CREATE POLICY class_completion_insert_own ON public.class_completion
  FOR INSERT TO authenticated WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.enrollments e
       WHERE e.user_id = auth.uid() AND e.class_id = class_completion.class_id
    )
  );
DROP POLICY IF EXISTS class_completion_update_own ON public.class_completion;
CREATE POLICY class_completion_update_own ON public.class_completion
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS class_completion_delete_own ON public.class_completion;
CREATE POLICY class_completion_delete_own ON public.class_completion
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS class_completion_class_idx ON public.class_completion (class_id);

DROP TRIGGER IF EXISTS class_completion_set_updated_at ON public.class_completion;
CREATE TRIGGER class_completion_set_updated_at BEFORE UPDATE ON public.class_completion
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Removing a class from "Your classes" (deleting the enrollment) also forgets its done date.
CREATE OR REPLACE FUNCTION public.delete_class_completion_on_unenroll() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  DELETE FROM public.class_completion
   WHERE user_id = OLD.user_id AND class_id = OLD.class_id;
  RETURN OLD;
END;
$$;
REVOKE ALL ON FUNCTION public.delete_class_completion_on_unenroll() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS enrollments_delete_class_completion ON public.enrollments;
CREATE TRIGGER enrollments_delete_class_completion AFTER DELETE ON public.enrollments
  FOR EACH ROW EXECUTE FUNCTION public.delete_class_completion_on_unenroll();
