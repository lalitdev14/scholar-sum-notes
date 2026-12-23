-- Note version history (REQ-2026-12-23-note-version-history).
--
-- Whenever the text of a typed note changes, a trigger keeps the text it replaced, however the
-- note was saved (online, offline sync, another device). Rules:
--   * at most one version per note every 10 minutes, except that these are always kept:
--       - a large loss: the new text is under half the length of the old (old over 200 characters);
--       - the text replaced by a restore (the new text is one of the note's versions), so a
--         restore can always be undone;
--   * the newest 50 versions per note stay, older ones are deleted;
--   * lengths and word counts are of the visible text, without the editor's HTML tags.
--
-- The trigger can never block or change a save: it runs after the row is written, waits at most
-- one second for a lock, and any failure is logged as a warning and ignored.
--
-- Students can only read their own versions. Nobody writes them except the trigger, and the
-- service role (used by the admin portal) has no access. Deleted with the note.
--
-- Safe while older code is live, and safe to run twice.

-- ============================================================ 1. Table
CREATE TABLE IF NOT EXISTS public.note_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  note_id uuid NOT NULL REFERENCES public.notes (id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  content text NOT NULL,
  words integer NOT NULL DEFAULT 0,
  -- When this text was last saved as the note.
  saved_at timestamptz NOT NULL,
  -- When it was replaced and kept here (spacing, order and pruning).
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS note_versions_note_idx
  ON public.note_versions (note_id, created_at DESC);

-- ============================================================ 2. Read your own, write nothing
ALTER TABLE public.note_versions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.note_versions FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.note_versions TO authenticated;

DROP POLICY IF EXISTS note_versions_select_own ON public.note_versions;
CREATE POLICY note_versions_select_own ON public.note_versions
  FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);

-- ============================================================ 3. Visible text of a note
-- Same rules as visibleNoteText() in src/lib/note-versions.ts: change them together.
CREATE OR REPLACE FUNCTION public.note_visible_text(_content text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT btrim(regexp_replace(replace(replace(
    CASE WHEN _content ~* '^\s*<(p|h[1-6]|ul|ol|blockquote|pre|hr|div)[\s>/]' THEN
      regexp_replace(
        regexp_replace(
          _content,
          '</?(p|h[1-6]|ul|ol|li|blockquote|pre|hr|br|div|table|thead|tbody|tr|th|td)(\s[^>]*)?/?>',
          ' ', 'gi'),
        '<[^>]+>', '', 'g')
    ELSE _content END,
    '&nbsp;', ' '), U&'\00A0', ' '), '\s+', ' ', 'g'));
$$;

-- ============================================================ 4. Keep the replaced text
CREATE OR REPLACE FUNCTION public.keep_note_version()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
SET lock_timeout = '1s'
AS $$
DECLARE
  _old text;
  _keep boolean;
BEGIN
  BEGIN
    _old := public.note_visible_text(OLD.content);
    -- Nothing to get back from an empty note.
    IF _old <> '' THEN
      _keep := NOT EXISTS (
        SELECT 1 FROM public.note_versions v
        WHERE v.note_id = OLD.id AND v.created_at > clock_timestamp() - interval '10 minutes'
      );
      IF NOT _keep AND char_length(_old) > 200 THEN
        _keep := char_length(public.note_visible_text(NEW.content)) * 2 < char_length(_old);
      END IF;
      IF NOT _keep THEN
        _keep := EXISTS (
          SELECT 1 FROM public.note_versions v
          WHERE v.note_id = OLD.id AND v.content = NEW.content
        );
      END IF;
      IF _keep THEN
        INSERT INTO public.note_versions (note_id, user_id, content, words, saved_at)
        VALUES (
          OLD.id, OLD.user_id, OLD.content,
          cardinality(string_to_array(_old, ' ')), OLD.updated_at
        );
        DELETE FROM public.note_versions
        WHERE id IN (
          SELECT v.id FROM public.note_versions v
          WHERE v.note_id = OLD.id
          ORDER BY v.created_at DESC, v.id DESC
          OFFSET 50
        );
      END IF;
    END IF;
  EXCEPTION WHEN query_canceled OR OTHERS THEN
    -- Saving the note matters more than its history. No note text in the log.
    RAISE WARNING 'keep_note_version: version not kept (SQLSTATE %)', SQLSTATE;
  END;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.note_visible_text(text)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.keep_note_version()
  FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS notes_keep_version ON public.notes;
CREATE TRIGGER notes_keep_version
  AFTER UPDATE ON public.notes
  FOR EACH ROW
  WHEN (OLD.content IS DISTINCT FROM NEW.content)
  EXECUTE FUNCTION public.keep_note_version();

NOTIFY pgrst, 'reload schema';
