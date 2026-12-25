-- Sign-ins and daily activity for the admin portal (REQ-2026-12-24-admin-sign-ins-and-active-users).
--
-- Students stay signed in for weeks, and Supabase only keeps each account's latest sign-in, so
-- neither says who used LectureLoop on a day. The app calls record_activity() while it is in use
-- (at most every 5 minutes) and one row per person per day is kept.
--
--   * Days are New York days.
--   * Only times are kept: no pages, no IP address, no device.
--   * A person's rows older than 30 days go the next time they use the app, so the latest one
--     always stays ("last active"). Deleted with the account.
--   * Nobody can read or write the table from the browser: people can only record themselves, and
--     the admin portal reads it on the server.
--
-- Safe while older code is live, and safe to run twice.

CREATE TABLE IF NOT EXISTS public.user_activity_days (
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  day date NOT NULL,
  first_seen timestamptz NOT NULL DEFAULT now(),
  last_seen timestamptz NOT NULL DEFAULT now(),
  -- The latest sign-in on that day; null when the person was still signed in from before.
  signed_in_at timestamptz,
  PRIMARY KEY (user_id, day)
);

ALTER TABLE public.user_activity_days ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.user_activity_days FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.user_activity_days TO service_role;

CREATE OR REPLACE FUNCTION public.record_activity()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  _uid uuid := auth.uid();
  _today date := (now() AT TIME ZONE 'America/New_York')::date;
  _signed_in timestamptz;
BEGIN
  IF _uid IS NULL THEN
    RETURN;
  END IF;
  SELECT u.last_sign_in_at INTO _signed_in FROM auth.users u WHERE u.id = _uid;
  -- The account was deleted while this browser was still signed in.
  IF NOT FOUND THEN
    RETURN;
  END IF;
  IF (_signed_in AT TIME ZONE 'America/New_York')::date IS DISTINCT FROM _today THEN
    _signed_in := NULL;
  END IF;

  INSERT INTO public.user_activity_days AS d (user_id, day, signed_in_at)
  VALUES (_uid, _today, _signed_in)
  ON CONFLICT (user_id, day) DO UPDATE
    SET last_seen = now(), signed_in_at = COALESCE(EXCLUDED.signed_in_at, d.signed_in_at)
    -- Calls closer together than a minute change nothing.
    WHERE d.last_seen < now() - interval '1 minute'
      OR EXCLUDED.signed_in_at > COALESCE(d.signed_in_at, '-infinity');

  DELETE FROM public.user_activity_days WHERE user_id = _uid AND day < _today - 30;
END;
$$;

REVOKE ALL ON FUNCTION public.record_activity() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_activity() TO authenticated;

NOTIFY pgrst, 'reload schema';

-- Check (read only): every row should say true.
SELECT 'activity table exists' AS check, to_regclass('public.user_activity_days') IS NOT NULL AS ok
UNION ALL
SELECT 'row level security is on', (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.user_activity_days'::regclass)
UNION ALL
SELECT 'students cannot read it', NOT has_table_privilege('authenticated', 'public.user_activity_days', 'SELECT')
UNION ALL
SELECT 'the admin server can read it', has_table_privilege('service_role', 'public.user_activity_days', 'SELECT')
UNION ALL
SELECT 'the app can record activity', has_function_privilege('authenticated', 'public.record_activity()', 'EXECUTE')
UNION ALL
SELECT 'signed-out visitors cannot', NOT has_function_privilege('anon', 'public.record_activity()', 'EXECUTE');
