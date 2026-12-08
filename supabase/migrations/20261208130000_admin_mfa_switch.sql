-- Admin two-factor on/off switch (REQ-2026-12-08-admin-two-factor-off-switch).
--
-- Adds one database setting, public.admin_security_settings.require_mfa (default false), that
-- the admin portal's server, its sign-in flow and admin_set_role all read:
--   * require_mfa = false: admins sign in with email + password (aal1 accepted); sensitive
--     actions need the password re-entered within the last 10 minutes.
--   * require_mfa = true: exactly the TOTP two-factor rules of 20261208120000 (aal2 + a TOTP
--     code within the last 10 minutes).
-- Turn it on or off with one statement (SQL editor or service role):
--   insert into public.admin_security_settings (id, require_mfa) values (true, true)
--     on conflict (id) do update set require_mfa = excluded.require_mfa;
-- Every change is written to admin_audit_log.
--
-- Needs 20261208120000_admin_security.sql. Works whether or not 20261208120100 has run (it
-- touches nothing that part 2 changes). Safe for the code live on main (it only adds a table
-- and relaxes admin_set_role's second factor while the switch is off).
--
-- Idempotent: safe to run twice.

-- ============================================================ 1. The setting (one row)
CREATE TABLE IF NOT EXISTS public.admin_security_settings (
  id boolean PRIMARY KEY DEFAULT true,
  require_mfa boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT admin_security_settings_single_row CHECK (id)
);

-- The row the switch lives in. A missing row also means require_mfa = false.
INSERT INTO public.admin_security_settings (id, require_mfa)
VALUES (true, false)
ON CONFLICT (id) DO NOTHING;

-- RLS on, no policies, no grants for browsers: only the SQL editor (table owner) and the
-- server (service role) read or change it.
ALTER TABLE public.admin_security_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_security_settings FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.admin_security_settings FROM service_role;
GRANT SELECT, INSERT, UPDATE ON public.admin_security_settings TO service_role;

-- ============================================================ 2. Every change audited
CREATE OR REPLACE FUNCTION public.admin_security_settings_audit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_actor_email text;
  v_old boolean;
  v_new boolean;
BEGIN
  IF TG_LEVEL = 'STATEMENT' THEN
    -- TRUNCATE would skip the row audit below.
    RAISE EXCEPTION 'admin_security_settings can''t be truncated' USING ERRCODE = '42501';
  END IF;
  IF TG_OP IN ('UPDATE', 'DELETE') THEN v_old := OLD.require_mfa; END IF;
  IF TG_OP IN ('UPDATE', 'INSERT') THEN v_new := NEW.require_mfa; END IF;

  IF v_actor IS NULL THEN
    v_actor_email := 'system';
  ELSE
    SELECT u.email INTO v_actor_email FROM auth.users u WHERE u.id = v_actor;
    v_actor_email := COALESCE(v_actor_email, v_actor::text);
  END IF;

  INSERT INTO public.admin_audit_log (actor_id, actor_email, action, target, details, aal)
  VALUES (
    v_actor,
    v_actor_email,
    'security.require_mfa',
    'admin_security_settings',
    jsonb_build_object(
      'op', TG_OP,
      'old', v_old,
      'new', v_new,
      -- What the portal now enforces (a missing row means false).
      'require_mfa', COALESCE(v_new, false),
      'db_role', COALESCE(auth.role(), 'database')
    ),
    auth.jwt()->>'aal'
  );
  RETURN COALESCE(NEW, OLD);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_security_settings_audit() FROM PUBLIC, anon, authenticated;

-- AFTER, so an INSERT ... ON CONFLICT DO NOTHING that changes nothing writes nothing.
DROP TRIGGER IF EXISTS admin_security_settings_audit ON public.admin_security_settings;
CREATE TRIGGER admin_security_settings_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.admin_security_settings
  FOR EACH ROW EXECUTE FUNCTION public.admin_security_settings_audit();
DROP TRIGGER IF EXISTS admin_security_settings_no_truncate ON public.admin_security_settings;
CREATE TRIGGER admin_security_settings_no_truncate
  BEFORE TRUNCATE ON public.admin_security_settings
  FOR EACH STATEMENT EXECUTE FUNCTION public.admin_security_settings_audit();

CREATE OR REPLACE FUNCTION public.admin_security_settings_touch()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_security_settings_touch() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS admin_security_settings_touch ON public.admin_security_settings;
CREATE TRIGGER admin_security_settings_touch
  BEFORE UPDATE ON public.admin_security_settings
  FOR EACH ROW EXECUTE FUNCTION public.admin_security_settings_touch();

-- ============================================================ 3. admin_set_role reads the switch
-- Same as 20261208120000 except the second-factor check:
--   * require_mfa = true: aal2 and a TOTP code from the last 10 minutes (unchanged).
--   * require_mfa = false: aal1 or aal2, and a password authentication from the last 10 minutes.
-- The super-admin, university, own-role and last-super-admin rules are unchanged, and the
-- user_roles trigger still writes the audit row in the same transaction. If the setting can't
-- be read (table missing, no privilege) the function fails with an error: closed, not open.
CREATE OR REPLACE FUNCTION public.admin_set_role(
  _target uuid,
  _role public.app_role,
  _grant boolean,
  _ip_hash text DEFAULT NULL,
  _user_agent text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_claims jsonb := COALESCE(auth.jwt(), '{}'::jsonb);
  v_require_mfa boolean;
  v_fresh_method text;
  v_is_super boolean;
  v_is_admin boolean;
  v_target_roles text[];
  v_caller_uni uuid;
  v_target_uni uuid;
  v_changed integer;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'Not signed in' USING ERRCODE = '28000';
  END IF;

  -- A missing row means false.
  SELECT COALESCE((SELECT s.require_mfa FROM public.admin_security_settings s WHERE s.id), false)
    INTO v_require_mfa;

  IF v_require_mfa THEN
    IF COALESCE(v_claims->>'aal', '') <> 'aal2' THEN
      RAISE EXCEPTION 'Two-factor verification required' USING ERRCODE = '42501';
    END IF;
    v_fresh_method := 'totp';
  ELSE
    IF COALESCE(v_claims->>'aal', '') NOT IN ('aal1', 'aal2') THEN
      RAISE EXCEPTION 'Not signed in' USING ERRCODE = '28000';
    END IF;
    v_fresh_method := 'password';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM jsonb_array_elements(
      CASE WHEN jsonb_typeof(v_claims->'amr') = 'array' THEN v_claims->'amr' ELSE '[]'::jsonb END
    ) a
    WHERE a->>'method' = v_fresh_method
      AND (a->>'timestamp') ~ '^[0-9]+(\.[0-9]+)?$'
      AND (a->>'timestamp')::numeric >= extract(epoch FROM now()) - 600
  ) THEN
    IF v_require_mfa THEN
      RAISE EXCEPTION 'Enter a fresh 6-digit code to confirm this action.' USING ERRCODE = '42501';
    END IF;
    RAISE EXCEPTION 'Confirm your password to continue.' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(bool_or(r.role::text = 'super_admin'), false),
         COALESCE(bool_or(r.role::text IN ('admin', 'super_admin')), false)
    INTO v_is_super, v_is_admin
    FROM public.user_roles r WHERE r.user_id = v_caller;
  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'Forbidden: admin access required.' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = _target) THEN
    RAISE EXCEPTION 'Account not found.' USING ERRCODE = 'P0002';
  END IF;
  SELECT COALESCE(array_agg(r.role::text), '{}') INTO v_target_roles
    FROM public.user_roles r WHERE r.user_id = _target;

  IF NOT v_is_super THEN
    IF _role::text <> 'student' THEN
      RAISE EXCEPTION 'Only the super admin can change admin roles.' USING ERRCODE = '42501';
    END IF;
    IF v_target_roles && ARRAY['admin', 'super_admin'] THEN
      RAISE EXCEPTION 'Only the super admin can manage other admin accounts.' USING ERRCODE = '42501';
    END IF;
    SELECT p.university_id INTO v_caller_uni FROM public.profiles p WHERE p.id = v_caller;
    SELECT p.university_id INTO v_target_uni FROM public.profiles p WHERE p.id = _target;
    IF v_caller_uni IS NOT NULL AND v_target_uni IS DISTINCT FROM v_caller_uni THEN
      RAISE EXCEPTION 'This account belongs to another university.' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF _target = v_caller AND NOT _grant AND _role::text = 'admin' THEN
    RAISE EXCEPTION 'You cannot remove your own admin role.' USING ERRCODE = '42501';
  END IF;
  IF _target = v_caller AND NOT _grant AND _role::text = 'super_admin' AND NOT EXISTS (
    SELECT 1 FROM public.user_roles r WHERE r.role::text = 'super_admin' AND r.user_id <> v_caller
  ) THEN
    RAISE EXCEPTION 'You are the last super admin. Make another account super admin first.'
      USING ERRCODE = '42501';
  END IF;

  PERFORM pg_catalog.set_config(
    'lectureloop.audit_context',
    jsonb_build_object(
      'via', 'admin_set_role',
      'ip_hash', _ip_hash,
      'user_agent', left(_user_agent, 400),
      'aal', v_claims->>'aal'
    )::text,
    true
  );
  IF _grant THEN
    INSERT INTO public.user_roles (user_id, role) VALUES (_target, _role)
    ON CONFLICT (user_id, role) DO NOTHING;
  ELSE
    DELETE FROM public.user_roles WHERE user_id = _target AND role = _role;
  END IF;
  GET DIAGNOSTICS v_changed = ROW_COUNT;
  PERFORM pg_catalog.set_config('lectureloop.audit_context', '', true);
  RETURN v_changed > 0;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_set_role(uuid, public.app_role, boolean, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_role(uuid, public.app_role, boolean, text, text)
  TO authenticated, service_role;
