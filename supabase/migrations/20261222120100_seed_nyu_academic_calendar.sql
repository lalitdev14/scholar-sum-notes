-- NYU academic calendar seed: Fall 2026 and Spring 2027
-- (REQ-2026-12-22-university-academic-calendar).
--
-- Source: NYU Bulletin "2026-2027 Academic Calendar" (https://bulletins.nyu.edu/nyu/academic-calendar/,
-- fetched 2026-12-22), the University-wide calendar that links to the Office of the Registrar's
-- academic calendar. Every row carries its source_url. Dates the source doesn't state are not
-- seeded (see the requirement's build summary): term_end, reading days, January term, Summer.
--
-- Idempotent: makes sure NYU exists in universities (by its email domain), then upserts each
-- event on (university_id, term, kind, start_date). Admins maintain it afterwards in the admin
-- portal ("Academic calendar").

INSERT INTO public.universities (name, email_domain)
VALUES ('New York University', 'nyu.edu')
ON CONFLICT DO NOTHING;

DO $$
DECLARE
  v_nyu uuid;
  v_src constant text := 'https://bulletins.nyu.edu/nyu/academic-calendar/';
BEGIN
  SELECT id INTO v_nyu FROM public.universities WHERE email_domain = 'nyu.edu' LIMIT 1;
  IF v_nyu IS NULL THEN
    SELECT id INTO v_nyu FROM public.universities WHERE name = 'New York University' LIMIT 1;
  END IF;
  IF v_nyu IS NULL THEN
    RAISE NOTICE 'NYU not found in universities; calendar seed skipped';
    RETURN;
  END IF;

  INSERT INTO public.university_calendar_events
    (university_id, term, kind, start_date, end_date, follows_weekday, label, source_url)
  SELECT v_nyu, e.term, e.kind, e.start_date::date, e.end_date::date, e.follows_weekday, e.label, v_src
  FROM (VALUES
    -- Fall 2026
    ('Fall 2026',   'term_start',     '2026-09-02', NULL,         NULL::smallint, 'Fall semester classes begin'),
    ('Fall 2026',   'holiday',        '2026-09-07', NULL,         NULL,           'Labor Day - No classes scheduled'),
    ('Fall 2026',   'no_classes',     '2026-10-12', NULL,         NULL,           'Fall Break - No classes scheduled'),
    ('Fall 2026',   'classes_follow', '2026-10-14', NULL,         0,              'Legislative Day - Classes meet according to a Monday schedule'),
    ('Fall 2026',   'holiday',        '2026-11-26', '2026-11-27', NULL,           'Thanksgiving Recess - No classes scheduled'),
    ('Fall 2026',   'classes_end',    '2026-12-14', NULL,         NULL,           'Fall semester classes end'),
    ('Fall 2026',   'finals_start',   '2026-12-16', NULL,         NULL,           'Final exam period begins (December 16-22, 2026)'),
    ('Fall 2026',   'finals_end',     '2026-12-22', NULL,         NULL,           'Final exam period ends (December 16-22, 2026)'),
    -- Spring 2027
    ('Spring 2027', 'term_start',     '2027-01-19', NULL,         NULL,           'Spring semester classes begin'),
    ('Spring 2027', 'holiday',        '2027-02-15', NULL,         NULL,           'Presidents Day - No classes scheduled'),
    ('Spring 2027', 'classes_follow', '2027-02-16', NULL,         0,              'Legislative Day - Classes meet according to a Monday schedule'),
    ('Spring 2027', 'no_classes',     '2027-03-15', '2027-03-19', NULL,           'Spring Break - No classes scheduled'),
    ('Spring 2027', 'classes_end',    '2027-05-04', NULL,         NULL,           'Spring semester classes end'),
    ('Spring 2027', 'finals_start',   '2027-05-06', NULL,         NULL,           'Final exam period begins (May 6-12, 2027)'),
    ('Spring 2027', 'finals_end',     '2027-05-12', NULL,         NULL,           'Final exam period ends (May 6-12, 2027)')
  ) AS e(term, kind, start_date, end_date, follows_weekday, label)
  ON CONFLICT (university_id, term, kind, start_date) DO UPDATE
    SET end_date = EXCLUDED.end_date,
        follows_weekday = EXCLUDED.follows_weekday,
        label = EXCLUDED.label,
        source_url = EXCLUDED.source_url;
END
$$;
