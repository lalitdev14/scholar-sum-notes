-- Google Calendar two-way sync (REQ-2026-11-30-google-calendar-two-way-sync).
-- Additive only (safe for the live code): three new tables and one read-only function.
--
-- * google_calendar_connections: one row per student who connected Google Calendar. Holds the
--   Google refresh token ENCRYPTED (AES-GCM, key in the server env var TOKEN_ENCRYPTION_KEY).
--   RLS is on with NO policies, and authenticated/anon have no grants: only the service role
--   (server code) can read or write it. Students read their safe status fields through
--   public.my_google_calendar_status().
-- * calendar_events: the student's primary-calendar events for the next 14 days, copied from
--   Google by the server. Students can read their own rows; only the server writes them.
--   Also read by the push reminders (REQ-2026-11-30-class-and-meeting-push-reminders).
-- * class_calendar_events: which Google event (in the "LectureLoop classes" calendar) belongs
--   to which class. Server only.
-- * class_calendar_pending: classes whose last Google write failed; retried by the automatic
--   refresh (page load and the scheduler) until it succeeds. Server only.

CREATE TABLE IF NOT EXISTS public.google_calendar_connections (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  google_email text NOT NULL DEFAULT '' CHECK (char_length(google_email) <= 320),
  -- "v1.<iv>.<ciphertext>" (base64url), never the plain token.
  encrypted_refresh_token text NOT NULL,
  -- Short-lived access token, also encrypted, cached to avoid a refresh on every call.
  encrypted_access_token text,
  access_token_expires_at timestamptz,
  scopes text NOT NULL DEFAULT '',
  -- Id of the "LectureLoop classes" calendar in the student's Google account.
  lc_calendar_id text,
  -- 'connected' | 'needs_reconnect' (token revoked/expired or missing permission) | 'error'.
  status text NOT NULL DEFAULT 'connected'
    CHECK (status IN ('connected', 'needs_reconnect', 'error')),
  last_error text CHECK (last_error IS NULL OR char_length(last_error) <= 500),
  -- When the student's Google events were last copied into calendar_events.
  last_synced_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

REVOKE ALL ON public.google_calendar_connections FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.google_calendar_connections TO service_role;
ALTER TABLE public.google_calendar_connections ENABLE ROW LEVEL SECURITY;
-- Deliberately no policies: the service role bypasses RLS, everyone else sees nothing.

DROP TRIGGER IF EXISTS google_calendar_connections_set_updated_at
  ON public.google_calendar_connections;
CREATE TRIGGER google_calendar_connections_set_updated_at
  BEFORE UPDATE ON public.google_calendar_connections
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX IF NOT EXISTS google_calendar_connections_synced_idx
  ON public.google_calendar_connections (status, last_synced_at);

CREATE TABLE IF NOT EXISTS public.calendar_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  google_event_id text NOT NULL CHECK (char_length(google_event_id) BETWEEN 1 AND 1024),
  title text NOT NULL DEFAULT '' CHECK (char_length(title) <= 1000),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz,
  -- All-day events: starts_at/ends_at are midnight New York time of the first/next day.
  all_day boolean NOT NULL DEFAULT false,
  location text CHECK (location IS NULL OR char_length(location) <= 1000),
  html_link text CHECK (html_link IS NULL OR char_length(html_link) <= 2000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT calendar_events_user_event_key UNIQUE (user_id, google_event_id)
);

REVOKE ALL ON public.calendar_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.calendar_events TO authenticated;
GRANT ALL ON public.calendar_events TO service_role;
ALTER TABLE public.calendar_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS calendar_events_select_own ON public.calendar_events;
CREATE POLICY calendar_events_select_own ON public.calendar_events
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS calendar_events_user_start_idx
  ON public.calendar_events (user_id, starts_at);
-- For the reminders scheduler: events starting soon across all students.
CREATE INDEX IF NOT EXISTS calendar_events_start_idx ON public.calendar_events (starts_at);

CREATE TABLE IF NOT EXISTS public.class_calendar_events (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  class_id uuid NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  -- Classes meeting at different times on different days get one event per time slot,
  -- e.g. '840-915' (start-end minutes, New York time).
  slot text NOT NULL DEFAULT '' CHECK (char_length(slot) <= 40),
  google_event_id text NOT NULL CHECK (char_length(google_event_id) BETWEEN 1 AND 1024),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, class_id, slot)
);

REVOKE ALL ON public.class_calendar_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.class_calendar_events TO service_role;
ALTER TABLE public.class_calendar_events ENABLE ROW LEVEL SECURITY;
-- No policies: server only.

CREATE TABLE IF NOT EXISTS public.class_calendar_pending (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  class_id uuid NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  attempts integer NOT NULL DEFAULT 1,
  last_error text CHECK (last_error IS NULL OR char_length(last_error) <= 500),
  failed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, class_id)
);

REVOKE ALL ON public.class_calendar_pending FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.class_calendar_pending TO service_role;
ALTER TABLE public.class_calendar_pending ENABLE ROW LEVEL SECURITY;
-- No policies: server only.

-- The signed-in student's connection status, without any token. NULL row when not connected.
CREATE OR REPLACE FUNCTION public.my_google_calendar_status()
  RETURNS TABLE (google_email text, status text, last_synced_at timestamptz, connected_at timestamptz)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT c.google_email, c.status, c.last_synced_at, c.created_at
    FROM public.google_calendar_connections c
   WHERE c.user_id = auth.uid();
$$;
REVOKE ALL ON FUNCTION public.my_google_calendar_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_google_calendar_status() TO authenticated;
