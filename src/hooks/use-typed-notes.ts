import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { getNoteSaver } from "@/lib/typed-notes-client";

type NoteRow = { id: string; content: string; updated_at: string };

/**
 * The typed notes of a class: what the editor shows and how it is saved (see `NoteSaver`).
 * Works the same whether changing class remounts the page or only changes `classId`.
 */
export function useTypedNotes(
  classId: string,
  serverNote: NoteRow | null | undefined,
  queuedText: string | null,
  offline: boolean,
) {
  const client = useQueryClient();
  const saver = useMemo(() => getNoteSaver(client, classId), [client, classId]);
  const state = useSyncExternalStore(saver.subscribe, saver.getSnapshot, saver.getSnapshot);

  const queued = queuedText !== null;
  useEffect(() => {
    if (queuedText !== null) saver.adoptQueued(queuedText);
    else if (serverNote)
      saver.receive({
        id: serverNote.id,
        content: serverNote.content,
        updatedAt: serverNote.updated_at,
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saver, serverNote, queued]);

  useEffect(() => saver.poke(), [saver, offline, queued]);

  // Leaving the page or opening another class: save now.
  useEffect(() => () => void saver.leave(), [saver]);

  return { ...state, saver };
}
