-- Admin security overhaul, part 1 of 2 (REQ-2026-12-08-admin-branding-and-security).
--
-- Safe to run while the current production code is still live: it adds columns, a table,
-- functions and triggers and tightens grants nobody uses. The server's existing service-role
-- writes to user_roles (setUserRole, handle_new_user) keep working and are now audited.
-- Part 2 (20261208120100_admin_client_policies.sql) removes the browser's admin read paths and
-- must only run after this release is live on lectureloop.org.
--
-- Idempotent: safe to run twice.

-- ============================================================ 1. Audit log: new columns
ALTER TABLE public.admin_audit_log
  ADD COLUMN IF NOT EXISTS ip_hash text,
  ADD COLUMN IF NOT EXISTS user_agent text,
  ADD COLUMN IF NOT EXISTS aal text;

CREATE INDEX IF NOT EXISTS admin_audit_log_action_idx
  ON public.admin_audit_log (action, created_at DESC);
CREATE INDEX IF NOT EXISTS admin_audit_log_actor_idx
  ON public.admin_audit_log (actor_email, created_at DESC);

-- The actor's id stays on the row when the account is deleted. (ON DELETE SET NULL would
-- UPDATE audit rows, which the append-only rule below refuses, and would block deletions.)
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.admin_audit_log'::regclass AND contype = 'f'
  LOOP
    EXECUTE format('ALTER TABLE public.admin_audit_log DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

-- ============================================================ 2. Audit log: append-only
CREATE OR REPLACE FUNCTION public.admin_audit_log_append_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  -- The only exception: purge_admin_audit_log() removing rows older than 2 years.
  IF TG_OP = 'DELETE' AND TG_LEVEL = 'ROW'
     AND current_setting('lectureloop.audit_purge', true) = 'on' THEN
    IF OLD.created_at < now() - interval '2 years' THEN
      RETURN OLD;
    END IF;
  END IF;
  RAISE EXCEPTION 'admin_audit_log is append-only: % is not allowed', TG_OP
    USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS admin_audit_log_no_update ON public.admin_audit_log;
CREATE TRIGGER admin_audit_log_no_update
  BEFORE UPDATE OR DELETE ON public.admin_audit_log
  FOR EACH ROW EXECUTE FUNCTION public.admin_audit_log_append_only();
DROP TRIGGER IF EXISTS admin_audit_log_no_truncate ON public.admin_audit_log;
CREATE TRIGGER admin_audit_log_no_truncate
  BEFORE TRUNCATE ON public.admin_audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION public.admin_audit_log_append_only();

-- Second layer: no role but the table owner can change or delete rows at all.
REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.admin_audit_log
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.admin_audit_log FROM anon;
GRANT SELECT, INSERT ON public.admin_audit_log TO service_role;

-- Retention: the only way to delete audit rows, and only those older than 2 years.
CREATE OR REPLACE FUNCTION public.purge_admin_audit_log()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_count integer;
BEGIN
  PERFORM pg_catalog.set_config('lectureloop.audit_purge', 'on', true);
  DELETE FROM public.admin_audit_log WHERE created_at < now() - interval '2 years';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  PERFORM pg_catalog.set_config('lectureloop.audit_purge', 'off', true);
  INSERT INTO public.admin_audit_log (actor_email, action, target, details)
  VALUES ('system', 'audit.purge', v_count || ' rows', jsonb_build_object('older_than', '2 years'));
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.purge_admin_audit_log() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_admin_audit_log() TO service_role;

-- ============================================================ 3. user_roles: no direct client writes
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.user_roles
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.user_roles FROM anon;
GRANT SELECT ON public.user_roles TO authenticated;
-- TRUNCATE skips row triggers (audit, last super admin), so nobody may truncate.
REVOKE TRUNCATE ON public.user_roles FROM service_role;

-- Drop any write policy for signed-in users (none exist today; belt and braces).
DO $$
DECLARE p record;
BEGIN
  FOR p IN
    SELECT policyname FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'user_roles'
      AND cmd IN ('INSERT', 'UPDATE', 'DELETE', 'ALL')
  LOOP
    EXECUTE format('DROP POLICY %I ON public.user_roles', p.policyname);
  END LOOP;
END $$;

-- ============================================================ 4. user_roles: last super admin
CREATE OR REPLACE FUNCTION public.user_roles_protect_last_super_admin()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_LEVEL = 'STATEMENT' THEN
    RAISE EXCEPTION 'user_roles can''t be truncated' USING ERRCODE = '42501';
  END IF;
  IF OLD.role::text <> 'super_admin' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.role::text = 'super_admin' AND NEW.user_id = OLD.user_id THEN
      RETURN NEW;
    END IF;
  END IF;
  -- Serialise concurrent removals so two sessions can't each remove "the other" one.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('lectureloop.super_admin'));
  IF NOT EXISTS (
    SELECT 1 FROM public.user_roles r
    WHERE r.role::text = 'super_admin' AND r.user_id <> OLD.user_id
  ) THEN
    RAISE EXCEPTION 'The last super admin can''t be removed or downgraded. Make another account super admin first.'
      USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;
REVOKE ALL ON FUNCTION public.user_roles_protect_last_super_admin() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS user_roles_last_super_admin ON public.user_roles;
CREATE TRIGGER user_roles_last_super_admin
  BEFORE UPDATE OR DELETE ON public.user_roles
  FOR EACH ROW EXECUTE FUNCTION public.user_roles_protect_last_super_admin();
DROP TRIGGER IF EXISTS user_roles_no_truncate ON public.user_roles;
CREATE TRIGGER user_roles_no_truncate
  BEFORE TRUNCATE ON public.user_roles
  FOR EACH STATEMENT EXECUTE FUNCTION public.user_roles_protect_last_super_admin();

-- ============================================================ 5. user_roles: every change audited
-- Fires for the app, the dashboard, the service role and sign-up (handle_new_user) alike.
-- The actor is auth.uid(), or 'system' when there is none (dashboard, service role, sign-up).
-- admin_set_role() passes the request's IP hash, user agent and aal in lectureloop.audit_context.
CREATE OR REPLACE FUNCTION public.user_roles_audit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_ctx jsonb := COALESCE(NULLIF(current_setting('lectureloop.audit_context', true), ''), '{}')::jsonb;
  v_user uuid;
  v_role text;
  v_action text;
  v_email text;
  v_actor_email text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_user := NEW.user_id; v_role := NEW.role::text; v_action := 'role.grant';
  ELSIF TG_OP = 'DELETE' THEN
    v_user := OLD.user_id; v_role := OLD.role::text; v_action := 'role.revoke';
  ELSE
    IF NEW.user_id = OLD.user_id AND NEW.role = OLD.role THEN
      RETURN NEW;
    END IF;
    v_user := NEW.user_id; v_role := OLD.role::text || ' -> ' || NEW.role::text; v_action := 'role.change';
  END IF;

  SELECT u.email INTO v_email FROM auth.users u WHERE u.id = v_user;
  IF v_actor IS NULL THEN
    v_actor_email := 'system';
  ELSE
    SELECT u.email INTO v_actor_email FROM auth.users u WHERE u.id = v_actor;
    v_actor_email := COALESCE(v_actor_email, v_actor::text);
  END IF;

  INSERT INTO public.admin_audit_log (actor_id, actor_email, action, target, details, ip_hash, user_agent, aal)
  VALUES (
    v_actor,
    v_actor_email,
    v_action,
    COALESCE(v_email, v_user::text),
    jsonb_build_object(
      'role', v_role,
      'user_id', v_user,
      'source', COALESCE(v_ctx->>'via', 'database'),
      'db_role', COALESCE(auth.role(), 'database')
    ),
    v_ctx->>'ip_hash',
    v_ctx->>'user_agent',
    COALESCE(v_ctx->>'aal', auth.jwt()->>'aal')
  );
  RETURN COALESCE(NEW, OLD);
END;
$$;
REVOKE ALL ON FUNCTION public.user_roles_audit() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS user_roles_audit ON public.user_roles;
CREATE TRIGGER user_roles_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.user_roles
  FOR EACH ROW EXECUTE FUNCTION public.user_roles_audit();

-- ============================================================ 6. Role changes through one function
-- Called by the admin portal's server with the admin's own token (so auth.uid() is the admin).
-- Enforces: signed in at aal2 with a TOTP code from the last 10 minutes; super admins manage
-- any role; other admins only the 'student' role of non-admin accounts in their university
-- (an admin without a university is unscoped, as in the app); nobody removes their own admin
-- role; the last super admin stays. The audit row is written by user_roles_audit in the same
-- transaction.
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
  IF COALESCE(v_claims->>'aal', '') <> 'aal2' THEN
    RAISE EXCEPTION 'Two-factor verification required' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM jsonb_array_elements(
      CASE WHEN jsonb_typeof(v_claims->'amr') = 'array' THEN v_claims->'amr' ELSE '[]'::jsonb END
    ) a
    WHERE a->>'method' = 'totp'
      AND (a->>'timestamp') ~ '^[0-9]+(\.[0-9]+)?$'
      AND (a->>'timestamp')::numeric >= extract(epoch FROM now()) - 600
  ) THEN
    RAISE EXCEPTION 'Enter a fresh 6-digit code to confirm this action.' USING ERRCODE = '42501';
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

-- ============================================================ 7. Admin sign-in attempts
CREATE TABLE IF NOT EXISTS public.admin_sign_in_attempts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  email_hash text NOT NULL,
  success boolean NOT NULL,
  reason text NOT NULL,
  ip_hash text,
  user_agent text,
  CONSTRAINT admin_sign_in_attempts_reason_len CHECK (char_length(reason) <= 40),
  CONSTRAINT admin_sign_in_attempts_ua_len CHECK (user_agent IS NULL OR char_length(user_agent) <= 400)
);
CREATE INDEX IF NOT EXISTS admin_sign_in_attempts_throttle_idx
  ON public.admin_sign_in_attempts (email_hash, created_at DESC);
CREATE INDEX IF NOT EXISTS admin_sign_in_attempts_created_idx
  ON public.admin_sign_in_attempts (created_at DESC);
ALTER TABLE public.admin_sign_in_attempts ENABLE ROW LEVEL SECURITY;
-- No policies and no grants for browsers: only the server (service role) reads and writes it,
-- and the portal shows it to super admins only.
REVOKE ALL ON public.admin_sign_in_attempts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.admin_sign_in_attempts TO service_role;

-- ============================================================ 8. Role helpers: caller-scoped, pinned
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT (_user_id = auth.uid() OR auth.role() = 'service_role')
     AND EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = _user_id AND r.role = _role)
$$;

CREATE OR REPLACE FUNCTION public.is_reviewer(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT (_user_id = auth.uid() OR auth.role() = 'service_role')
     AND EXISTS (
       SELECT 1 FROM public.user_roles r
       WHERE r.user_id = _user_id AND r.role::text IN ('admin', 'super_admin')
     )
$$;

-- ============================================================ 9. Search path + EXECUTE grants
-- Every SECURITY DEFINER function in public gets an explicit search_path (all have one today;
-- this keeps it true for any added by hand).
DO $$
DECLARE f record;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prosecdef
      AND NOT EXISTS (
        SELECT 1 FROM unnest(COALESCE(p.proconfig, '{}')) c WHERE c LIKE 'search_path=%'
      )
  LOOP
    EXECUTE format('ALTER FUNCTION %s SET search_path = public', f.sig);
  END LOOP;
END $$;

-- Admin functions: never callable by anon or PUBLIC.
REVOKE ALL ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.is_reviewer(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_reviewer(uuid) TO authenticated, service_role;
-- Trigger-only functions: nobody calls them directly.
REVOKE ALL ON FUNCTION public.log_admin_change() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_audit_log_append_only() FROM PUBLIC, anon, authenticated;
