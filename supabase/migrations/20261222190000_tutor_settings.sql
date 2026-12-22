-- Concept tutor settings in the admin panel (REQ-2026-12-22-tutor-settings-in-admin-panel).
--
-- tutor_settings: one row of site-wide settings (on/off, global instructions, blocked topics,
--   integrity strictness, output caps per level, daily limits). A NULL number means "use the
--   server env value or the built-in default" (precedence: setting > env > default).
-- tutor_class_settings: per class on/off, subject context and extra rules.
--
-- Both tables have RLS on with no policies and no grants for anon / authenticated: browsers
-- can't read or write them. The server reads and writes them with the service role only.
-- The CHECK constraints match the bounds in src/lib/tutor-settings.ts.
--
-- Safe while older code is live (nothing reads these tables yet), and without this migration
-- the app keeps working on env values and defaults. Idempotent: safe to run twice.

-- ============================================================ 1. Blocked topics check
CREATE OR REPLACE FUNCTION public.tutor_blocked_topics_ok(_topics text[])
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT coalesce(cardinality(_topics), 0) <= 30
    AND NOT EXISTS (
      SELECT 1 FROM unnest(coalesce(_topics, '{}'::text[])) AS t(topic)
      WHERE topic IS NULL OR char_length(btrim(topic)) = 0 OR char_length(topic) > 80
    );
$$;

-- ============================================================ 2. Global settings (one row)
CREATE TABLE IF NOT EXISTS public.tutor_settings (
  id boolean PRIMARY KEY DEFAULT true CONSTRAINT tutor_settings_single_row CHECK (id),
  enabled boolean NOT NULL DEFAULT true,
  global_instructions text NOT NULL DEFAULT ''
    CONSTRAINT tutor_settings_instructions_len CHECK (char_length(global_instructions) <= 2000),
  blocked_topics text[] NOT NULL DEFAULT '{}'
    CONSTRAINT tutor_settings_blocked_topics_ok CHECK (public.tutor_blocked_topics_ok(blocked_topics)),
  strictness text NOT NULL DEFAULT 'guided'
    CONSTRAINT tutor_settings_strictness CHECK (strictness IN ('hints', 'guided', 'worked')),
  max_output_tokens_simple integer
    CONSTRAINT tutor_settings_out_simple CHECK (max_output_tokens_simple BETWEEN 100 AND 4000),
  max_output_tokens_standard integer
    CONSTRAINT tutor_settings_out_standard CHECK (max_output_tokens_standard BETWEEN 100 AND 4000),
  max_output_tokens_deep integer
    CONSTRAINT tutor_settings_out_deep CHECK (max_output_tokens_deep BETWEEN 100 AND 4000),
  daily_messages_free integer
    CONSTRAINT tutor_settings_msgs_free CHECK (daily_messages_free BETWEEN 1 AND 10000),
  daily_messages_pro integer
    CONSTRAINT tutor_settings_msgs_pro CHECK (daily_messages_pro BETWEEN 1 AND 10000),
  daily_tokens_free integer
    CONSTRAINT tutor_settings_tokens_free CHECK (daily_tokens_free BETWEEN 1000 AND 100000000),
  daily_tokens_pro integer
    CONSTRAINT tutor_settings_tokens_pro CHECK (daily_tokens_pro BETWEEN 1000 AND 100000000),
  global_daily_tokens bigint
    CONSTRAINT tutor_settings_global_tokens CHECK (global_daily_tokens BETWEEN 1000 AND 10000000000),
  per_minute integer
    CONSTRAINT tutor_settings_per_minute CHECK (per_minute BETWEEN 1 AND 120),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users (id) ON DELETE SET NULL
);

INSERT INTO public.tutor_settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING;

-- ============================================================ 3. Per-class settings
CREATE TABLE IF NOT EXISTS public.tutor_class_settings (
  class_id uuid PRIMARY KEY REFERENCES public.classes (id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT true,
  subject_context text NOT NULL DEFAULT ''
    CONSTRAINT tutor_class_settings_context_len CHECK (char_length(subject_context) <= 4000),
  extra_rules text NOT NULL DEFAULT ''
    CONSTRAINT tutor_class_settings_rules_len CHECK (char_length(extra_rules) <= 1000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users (id) ON DELETE SET NULL
);

-- ============================================================ 4. No client access
ALTER TABLE public.tutor_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tutor_class_settings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.tutor_settings FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.tutor_class_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.tutor_settings TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.tutor_class_settings TO service_role;

REVOKE ALL ON FUNCTION public.tutor_blocked_topics_ok(text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tutor_blocked_topics_ok(text[]) TO service_role;

-- Settings are read again by the server within 60 s; tell PostgREST about the new tables now.
NOTIFY pgrst, 'reload schema';
