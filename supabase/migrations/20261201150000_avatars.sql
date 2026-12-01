-- Profile pictures (REQ-2026-12-01-profile-picture-upload). Additive only.
-- Private bucket; each student can only read, add, replace and delete files in their own folder:
--   avatars/<user id>/avatar-<timestamp>.webp   (or .jpg)
-- The app resizes photos to 512x512 in the browser, so 1 MB is plenty.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('avatars', 'avatars', false, 1048576, ARRAY['image/webp', 'image/jpeg'])
ON CONFLICT (id) DO UPDATE
  SET public = false,
      file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS avatars_objects_select_own ON storage.objects;
CREATE POLICY avatars_objects_select_own ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS avatars_objects_insert_own ON storage.objects;
CREATE POLICY avatars_objects_insert_own ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS avatars_objects_update_own ON storage.objects;
CREATE POLICY avatars_objects_update_own ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text)
  WITH CHECK (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS avatars_objects_delete_own ON storage.objects;
CREATE POLICY avatars_objects_delete_own ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);

-- The profile row stores only the object path (never a URL); the app signs a short-lived URL.
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS avatar_path text;
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_avatar_path_check;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_avatar_path_check
  CHECK (avatar_path IS NULL OR (char_length(avatar_path) <= 300 AND avatar_path LIKE id::text || '/%'));

-- Students could only update full_name (security hardening M1); allow their own avatar path too.
GRANT UPDATE (avatar_path) ON public.profiles TO authenticated;
