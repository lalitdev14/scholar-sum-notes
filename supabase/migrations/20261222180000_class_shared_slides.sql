-- Shared class slides (REQ-2026-12-22-shared-class-slides-with-duplicate-check).
--
-- A slide deck owned by a class rather than a student. Enrolled students and admins share decks
-- with every student of the class; a duplicate check (exact SHA-256 + text fingerprint) runs
-- before upload. Private decks (public.lecture_slides) are not touched.
--
-- * Rows are inserted and deleted only by server functions (service role). Browsers can read
--   the class's decks when enrolled (or as an admin in scope) and report them.
-- * Files live under `shared/<class_id>/…` in the `lecture-slides` bucket. Browsers never write
--   there (restrictive storage policies below); they read through short-lived signed URLs that
--   a server function issues after checking access.
--
-- Idempotent: safe to run twice.

-- ============================================================ 1. Who may see a class's shared decks
-- Enrolled students, plus admins in scope (super admin: every class; a university admin: their
-- university's classes and classes without a university; an admin without a university: all).
CREATE OR REPLACE FUNCTION public.can_view_class_shared_slides(_class_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS (
      SELECT 1 FROM public.enrollments e
      WHERE e.class_id = _class_id AND e.user_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1 FROM public.user_roles r
      WHERE r.user_id = auth.uid() AND r.role::text = 'super_admin'
    )
    OR (
      EXISTS (
        SELECT 1 FROM public.user_roles r
        WHERE r.user_id = auth.uid() AND r.role::text = 'admin'
      )
      AND EXISTS (
        SELECT 1
        FROM public.classes c
        LEFT JOIN public.profiles p ON p.id = auth.uid()
        WHERE c.id = _class_id
          AND (c.university_id IS NULL OR p.university_id IS NULL OR c.university_id = p.university_id)
      )
    )
  )
$$;
REVOKE ALL ON FUNCTION public.can_view_class_shared_slides(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_class_shared_slides(uuid) TO authenticated, service_role;

-- ============================================================ 2. class_shared_slides
CREATE TABLE IF NOT EXISTS public.class_shared_slides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id uuid NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  -- Kept when the uploader's account is deleted (the deck belongs to the class).
  uploaded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  uploader_is_admin boolean NOT NULL DEFAULT false,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  lecture_date date,
  file_path text NOT NULL UNIQUE,
  file_name text NOT NULL CHECK (char_length(file_name) BETWEEN 1 AND 255),
  content_type text NOT NULL CHECK (content_type IN (
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  )),
  size_bytes bigint NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 52428800),
  content_sha256 text NOT NULL CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  -- {"v":1,"minhash":[128 × uint32],"pages":[page text hashes],"words":n} (computed in the browser);
  -- null when the deck has too little text for the content check.
  text_fingerprint jsonb,
  word_count integer NOT NULL DEFAULT 0 CHECK (word_count >= 0),
  page_count integer CHECK (page_count IS NULL OR page_count >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT class_shared_slides_path_in_class CHECK (file_path LIKE 'shared/' || class_id::text || '/%'),
  CONSTRAINT class_shared_slides_class_hash_key UNIQUE (class_id, content_sha256)
);
CREATE INDEX IF NOT EXISTS class_shared_slides_class_idx
  ON public.class_shared_slides (class_id, created_at DESC);
CREATE INDEX IF NOT EXISTS class_shared_slides_uploader_idx
  ON public.class_shared_slides (uploaded_by, created_at DESC);

ALTER TABLE public.class_shared_slides ENABLE ROW LEVEL SECURITY;
-- Browsers read everything but who uploaded it (classmates stay anonymous) and the fingerprint.
REVOKE ALL ON public.class_shared_slides FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, class_id, uploader_is_admin, title, lecture_date, file_path, file_name,
  content_type, size_bytes, page_count, created_at)
  ON public.class_shared_slides TO authenticated;
GRANT ALL ON public.class_shared_slides TO service_role;

DROP POLICY IF EXISTS class_shared_slides_select ON public.class_shared_slides;
CREATE POLICY class_shared_slides_select ON public.class_shared_slides
  FOR SELECT TO authenticated USING (public.can_view_class_shared_slides(class_id));
-- No insert / update / delete policies: only the server (service role) writes.

-- ============================================================ 3. class_shared_slide_reports
CREATE TABLE IF NOT EXISTS public.class_shared_slide_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slide_id uuid NOT NULL REFERENCES public.class_shared_slides(id) ON DELETE CASCADE,
  class_id uuid NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  reported_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  reason text NOT NULL CHECK (reason IN ('wrong_class', 'inappropriate', 'copyright')),
  details text NOT NULL DEFAULT '' CHECK (char_length(details) <= 500),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'dismissed')),
  resolved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT class_shared_slide_reports_once UNIQUE (slide_id, reported_by)
);
CREATE INDEX IF NOT EXISTS class_shared_slide_reports_slide_idx
  ON public.class_shared_slide_reports (slide_id, status);

ALTER TABLE public.class_shared_slide_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.class_shared_slide_reports FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, slide_id, class_id, reason, details, status, created_at),
  INSERT (slide_id, class_id, reported_by, reason, details)
  ON public.class_shared_slide_reports TO authenticated;
GRANT ALL ON public.class_shared_slide_reports TO service_role;

DROP POLICY IF EXISTS class_shared_slide_reports_select_own ON public.class_shared_slide_reports;
CREATE POLICY class_shared_slide_reports_select_own ON public.class_shared_slide_reports
  FOR SELECT TO authenticated USING (reported_by = auth.uid());
-- Enrolled students report a deck of their own class (the class must be the deck's class).
DROP POLICY IF EXISTS class_shared_slide_reports_insert_enrolled ON public.class_shared_slide_reports;
CREATE POLICY class_shared_slide_reports_insert_enrolled ON public.class_shared_slide_reports
  FOR INSERT TO authenticated WITH CHECK (
    reported_by = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.class_shared_slides s
      JOIN public.enrollments e ON e.class_id = s.class_id AND e.user_id = auth.uid()
      WHERE s.id = class_shared_slide_reports.slide_id
        AND s.class_id = class_shared_slide_reports.class_id
    )
  );

-- ============================================================ 4. Storage: no browser writes under shared/
-- The existing lecture-slides policies already limit browsers to their own `<uid>/` folder;
-- these restrictive policies make sure no future permissive policy opens `shared/` to them.
DROP POLICY IF EXISTS lecture_slides_storage_no_client_shared_insert ON storage.objects;
CREATE POLICY lecture_slides_storage_no_client_shared_insert ON storage.objects
  AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (NOT (bucket_id = 'lecture-slides' AND (storage.foldername(name))[1] = 'shared'));
DROP POLICY IF EXISTS lecture_slides_storage_no_client_shared_update ON storage.objects;
CREATE POLICY lecture_slides_storage_no_client_shared_update ON storage.objects
  AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (NOT (bucket_id = 'lecture-slides' AND (storage.foldername(name))[1] = 'shared'));
DROP POLICY IF EXISTS lecture_slides_storage_no_client_shared_delete ON storage.objects;
CREATE POLICY lecture_slides_storage_no_client_shared_delete ON storage.objects
  AS RESTRICTIVE FOR DELETE TO authenticated
  USING (NOT (bucket_id = 'lecture-slides' AND (storage.foldername(name))[1] = 'shared'));
