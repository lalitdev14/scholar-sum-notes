-- Admin security overhaul, part 2 of 2 (REQ-2026-12-08-admin-branding-and-security).
--
-- RUN ONLY AFTER the release with the new admin portal is live on lectureloop.org.
-- The admin portal now reads and changes the audit log, announcements and contact messages
-- through server functions (service role, behind role + two-factor checks), so the browser no
-- longer needs any admin read path. The previous production code still reads them from the
-- browser: running this earlier would empty those admin sections on the live site.
--
-- Kept on purpose (used by the student app, not the portal):
--   * feedback_select_own_or_admin / feedback_update_admin: the Feedback page's admin inbox.
--   * profiles_select_scoped (is_reviewer): author names on that Feedback inbox.
--   * announcements_select for active updates: the "What's new" popup.
--   * contact_messages_insert: the public contact form.
--
-- Idempotent: safe to run twice.

-- ------------------------------------------------------------ admin_audit_log
DROP POLICY IF EXISTS admin_audit_log_select_admin ON public.admin_audit_log;
REVOKE SELECT ON public.admin_audit_log FROM authenticated;

-- ------------------------------------------------------------ announcements
DROP POLICY IF EXISTS announcements_insert_admin ON public.announcements;
DROP POLICY IF EXISTS announcements_update_admin ON public.announcements;
DROP POLICY IF EXISTS announcements_delete_admin ON public.announcements;
DROP POLICY IF EXISTS announcements_select ON public.announcements;
CREATE POLICY announcements_select ON public.announcements
  FOR SELECT TO authenticated USING (active);
REVOKE INSERT, UPDATE, DELETE ON public.announcements FROM authenticated;

-- ------------------------------------------------------------ contact_messages
DROP POLICY IF EXISTS contact_messages_admin_select ON public.contact_messages;
DROP POLICY IF EXISTS contact_messages_admin_update ON public.contact_messages;
DROP POLICY IF EXISTS contact_messages_admin_delete ON public.contact_messages;
REVOKE SELECT, UPDATE, DELETE ON public.contact_messages FROM authenticated;
GRANT INSERT ON public.contact_messages TO anon, authenticated;

-- ------------------------------------------------------------ user_roles: own roles only
DROP POLICY IF EXISTS user_roles_select_self_or_admin ON public.user_roles;
DROP POLICY IF EXISTS user_roles_select_own ON public.user_roles;
CREATE POLICY user_roles_select_own ON public.user_roles
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

-- ------------------------------------------------------------ enrollments: own only
DROP POLICY IF EXISTS enrollments_select_own ON public.enrollments;
CREATE POLICY enrollments_select_own ON public.enrollments
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

-- ------------------------------------------------------------ classes / universities / faculty requests
-- Admin edits go through the server (service role); no browser code uses these.
DROP POLICY IF EXISTS classes_update_admin ON public.classes;
DROP POLICY IF EXISTS classes_delete_admin ON public.classes;
DROP POLICY IF EXISTS universities_insert_admin ON public.universities;
DROP POLICY IF EXISTS universities_update_admin ON public.universities;
DROP POLICY IF EXISTS universities_delete_admin ON public.universities;
DROP POLICY IF EXISTS faculty_requests_update_admin ON public.faculty_requests;
DROP POLICY IF EXISTS faculty_requests_select_own_or_admin ON public.faculty_requests;
DROP POLICY IF EXISTS faculty_requests_select_own ON public.faculty_requests;
CREATE POLICY faculty_requests_select_own ON public.faculty_requests
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
