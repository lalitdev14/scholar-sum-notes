-- Class and meeting push reminders (REQ-2026-11-30-class-and-meeting-push-reminders).
-- Additive only (safe for the live code): three new tables.
--
-- * push_subscriptions: one row per device (browser) on which a student turned reminders on.
--   Students can read, add and delete only their own rows (RLS); the server (service role)
--   reads them to send pushes and deletes the ones the push service reports as gone.
-- * reminder_settings: per student, whether class and/or meeting reminders are sent
--   (no row = both on).
-- * reminder_log: one row per reminder sent. The unique key makes each reminder go out once,
--   even when the scheduler runs twice or concurrently (the row is inserted before sending).
--   Server only.

CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint text NOT NULL CHECK (char_length(endpoint) BETWEEN 1 AND 2000),
  p256dh text NOT NULL CHECK (char_length(p256dh) BETWEEN 1 AND 200),
  auth text NOT NULL CHECK (char_length(auth) BETWEEN 1 AND 100),
  user_agent text NOT NULL DEFAULT '' CHECK (char_length(user_agent) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  CONSTRAINT push_subscriptions_endpoint_key UNIQUE (endpoint)
);

REVOKE ALL ON public.push_subscriptions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.push_subscriptions TO authenticated;
GRANT ALL ON public.push_subscriptions TO service_role;
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS push_subscriptions_select_own ON public.push_subscriptions;
CREATE POLICY push_subscriptions_select_own ON public.push_subscriptions
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS push_subscriptions_insert_own ON public.push_subscriptions;
CREATE POLICY push_subscriptions_insert_own ON public.push_subscriptions
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS push_subscriptions_delete_own ON public.push_subscriptions;
CREATE POLICY push_subscriptions_delete_own ON public.push_subscriptions
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx ON public.push_subscriptions (user_id);

CREATE TABLE IF NOT EXISTS public.reminder_settings (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  classes boolean NOT NULL DEFAULT true,
  meetings boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

REVOKE ALL ON public.reminder_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.reminder_settings TO authenticated;
GRANT ALL ON public.reminder_settings TO service_role;
ALTER TABLE public.reminder_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS reminder_settings_select_own ON public.reminder_settings;
CREATE POLICY reminder_settings_select_own ON public.reminder_settings
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS reminder_settings_insert_own ON public.reminder_settings;
CREATE POLICY reminder_settings_insert_own ON public.reminder_settings
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS reminder_settings_update_own ON public.reminder_settings;
CREATE POLICY reminder_settings_update_own ON public.reminder_settings
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP TRIGGER IF EXISTS reminder_settings_set_updated_at ON public.reminder_settings;
CREATE TRIGGER reminder_settings_set_updated_at BEFORE UPDATE ON public.reminder_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.reminder_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('class', 'meeting')),
  -- Class id (classes) or Google event id (meetings).
  ref_id text NOT NULL CHECK (char_length(ref_id) BETWEEN 1 AND 1024),
  starts_at timestamptz NOT NULL,
  offset_min smallint NOT NULL CHECK (offset_min IN (5, 15)),
  sent_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT reminder_log_once_key UNIQUE (user_id, kind, ref_id, starts_at, offset_min)
);

REVOKE ALL ON public.reminder_log FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.reminder_log TO service_role;
ALTER TABLE public.reminder_log ENABLE ROW LEVEL SECURITY;
-- No policies: server only.

-- For trimming old rows (the tick deletes rows older than 30 days).
CREATE INDEX IF NOT EXISTS reminder_log_sent_idx ON public.reminder_log (sent_at);
