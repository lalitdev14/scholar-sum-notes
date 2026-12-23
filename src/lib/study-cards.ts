/**
 * Browser side of the student's flashcards (REQ-2026-12-23-study-mode…): one cached read of all
 * their cards (kept for offline use), and the writes.
 *
 * The cache only ever holds what the server said. Ratings still waiting in the offline queue are
 * laid over it when read (`withPendingReviews`), so a refetch can't undo or double them.
 */
import { queryOptions, type QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { isMissingTableError } from "@/lib/missing-migration";
import type { CardText } from "@/lib/study-content";
import { STUDY_ACCESS_KEY } from "@/lib/study-access";
import { applyRating } from "@/lib/study-schedule";
import type { ReviewPayload } from "@/lib/offline/types";

const COLUMNS =
  "id, class_id, front, back, source, created_at, reps, lapses, ease, interval_days, due_on, last_reviewed_at";

export type StudyCard = Omit<Tables<"study_cards">, "user_id" | "deleted_at">;
export type CardSource = "notes" | "own" | "test";
/** `ready` is false until the study mode migration has run. */
export type StudyData = { ready: boolean; cards: StudyCard[] };

export const STUDY_CARDS_KEY = ["study-cards"] as const;

/** When this page was loaded: data kept on the device from before it is always checked again. */
const pageStart = Date.now();

export const studyCardsQueryOptions = () =>
  queryOptions({
    queryKey: STUDY_CARDS_KEY,
    staleTime: (query) => (query.state.dataUpdatedAt < pageStart ? 0 : 60_000),
    queryFn: async (): Promise<StudyData> => {
      const cards: StudyCard[] = [];
      const page = 1000;
      for (;;) {
        // RLS limits this to the student's own cards.
        const { data, error } = await supabase
          .from("study_cards")
          .select(COLUMNS)
          .is("deleted_at", null)
          .order("created_at")
          .order("id")
          .range(cards.length, cards.length + page - 1);
        if (isMissingTableError(error, "study_cards")) return { ready: false, cards: [] };
        if (error) throw error;
        cards.push(...data);
        if (data.length < page) return { ready: true, cards };
      }
    },
  });

/** The cards with ratings the server hasn't counted yet applied on top. */
export function withPendingReviews(cards: StudyCard[], pending: ReviewPayload[]): StudyCard[] {
  if (!pending.length) return cards;
  const byCard = new Map<string, ReviewPayload[]>();
  for (const r of pending) byCard.set(r.cardId, [...(byCard.get(r.cardId) ?? []), r]);
  return cards.map((card) => {
    const seen = card.last_reviewed_at ? Date.parse(card.last_reviewed_at) : -Infinity;
    return (byCard.get(card.id) ?? [])
      .filter((r) => Date.parse(r.reviewedAt) > seen)
      .sort((a, b) => Date.parse(a.reviewedAt) - Date.parse(b.reviewedAt))
      .reduce((c, r) => applyRating(c, r.rating, r.reviewDay), card);
  });
}

function setCards(client: QueryClient, change: (cards: StudyCard[]) => StudyCard[]) {
  client.setQueryData<StudyData>(STUDY_CARDS_KEY, (old) =>
    old ? { ...old, cards: change(old.cards) } : old,
  );
}

/** Stops a read already on its way from putting older data back over a change just made. */
const settle = (client: QueryClient) => client.cancelQueries({ queryKey: STUDY_CARDS_KEY });

/** Takes over a card's schedule from the server (null: the card no longer exists). */
export async function putServerCard(client: QueryClient, cardId: string, card: StudyCard | null) {
  await settle(client);
  setCards(client, (cards) =>
    card
      ? cards.map((c) => (c.id === cardId ? { ...c, ...card } : c))
      : cards.filter((c) => c.id !== cardId),
  );
}

/** Stores one rating; safe to send again. Returns the card's new schedule, or null if deleted. */
export async function sendReview(r: ReviewPayload): Promise<StudyCard | null> {
  const { data, error } = await supabase.rpc("record_study_review", {
    _id: r.reviewId,
    _card_id: r.cardId,
    _rating: r.rating,
    _reviewed_at: r.reviewedAt,
    _review_day: r.reviewDay,
  });
  if (error) throw error;
  const row = data[0];
  if (!row || row.deleted_at) return null;
  const { user_id: _user, deleted_at: _deleted, ...card } = row;
  return card;
}

/** Adds cards to a class. `ids` are chosen by the caller, so trying again never adds twice. */
export async function addCards(
  client: QueryClient,
  classId: string,
  cards: (CardText & { id: string })[],
  source: CardSource,
) {
  const { data: auth } = await supabase.auth.getSession();
  const userId = auth.session?.user.id;
  if (!userId) throw new Error("Sign in to save cards.");
  const { data, error } = await supabase
    .from("study_cards")
    .upsert(
      cards.map((c) => ({
        id: c.id,
        user_id: userId,
        class_id: classId,
        front: c.front.trim(),
        back: c.back.trim(),
        source,
      })),
      { onConflict: "id", ignoreDuplicates: true },
    )
    .select(COLUMNS);
  if (error) {
    // Not enrolled, or study mode was just turned off (then the page closes).
    if (error.code === "42501") {
      void client.invalidateQueries({ queryKey: STUDY_ACCESS_KEY });
      throw new Error("These cards can't be added. Check that you're enrolled in this class.");
    }
    throw error;
  }
  await settle(client);
  setCards(client, (old) => [...old.filter((c) => !data.some((d) => d.id === c.id)), ...data]);
  void client.invalidateQueries({ queryKey: STUDY_CARDS_KEY });
}

export async function editCard(client: QueryClient, id: string, text: CardText) {
  const change = { front: text.front.trim(), back: text.back.trim() };
  const { error } = await supabase.from("study_cards").update(change).eq("id", id);
  if (error) throw error;
  await settle(client);
  setCards(client, (cards) => cards.map((c) => (c.id === id ? { ...c, ...change } : c)));
}

/** Hides a card; `restoreCard` brings it back with its schedule (Undo). */
export async function deleteCard(client: QueryClient, id: string) {
  const { error } = await supabase
    .from("study_cards")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw error;
  await settle(client);
  setCards(client, (cards) => cards.filter((c) => c.id !== id));
}

export async function restoreCard(client: QueryClient, card: StudyCard) {
  const { error } = await supabase
    .from("study_cards")
    .update({ deleted_at: null })
    .eq("id", card.id);
  if (error) throw error;
  await settle(client);
  setCards(client, (cards) =>
    [...cards.filter((c) => c.id !== card.id), card].sort((a, b) =>
      a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0,
    ),
  );
  void client.invalidateQueries({ queryKey: STUDY_CARDS_KEY });
}

let purged = false;
/** Removes cards deleted more than a day ago for good (once per visit, best effort). */
export async function purgeDeletedCards() {
  if (purged) return;
  purged = true;
  const dayAgo = new Date(Date.now() - 86_400_000).toISOString();
  await supabase.from("study_cards").delete().lt("deleted_at", dayAgo);
}
