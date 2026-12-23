import { useEffect, useMemo, useState } from "react";
import { useQuery, type QueryClient } from "@tanstack/react-query";
import { queueReview, useOfflineState } from "@/lib/offline/engine";
import {
  putServerCard,
  sendReview,
  studyCardsQueryOptions,
  withPendingReviews,
} from "@/lib/study-cards";
import { localDay, type Rating } from "@/lib/study-schedule";

/** The student's local date, kept right when the page stays open past midnight. */
export function useToday(): string {
  const [today, setToday] = useState(() => localDay());
  useEffect(() => {
    const check = () => setToday(localDay());
    const timer = setInterval(check, 30_000);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);
  return today;
}

/** All of the student's cards, with ratings not synced yet already counted. */
export function useStudyCards() {
  const query = useQuery(studyCardsQueryOptions());
  const { ops } = useOfflineState();
  const stored = query.data?.cards;
  const cards = useMemo(
    () =>
      withPendingReviews(
        stored ?? [],
        ops.flatMap((o) => (o.review ? [o.review] : [])),
      ),
    [stored, ops],
  );
  return { ...query, cards, ready: query.data?.ready };
}

/** Saves a rating on the device first, then sends it (at once, or when back online). */
export async function rateCard(client: QueryClient, cardId: string, rating: Rating, now: Date) {
  const review = {
    reviewId: crypto.randomUUID(),
    cardId,
    rating,
    reviewedAt: now.toISOString(),
    reviewDay: localDay(now),
  };
  try {
    await queueReview(review);
  } catch {
    // No device storage (e.g. a private window): send it straight away instead.
    await putServerCard(client, cardId, await sendReview(review));
  }
}
