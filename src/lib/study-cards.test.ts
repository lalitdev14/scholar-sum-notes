import { describe, expect, test } from "bun:test";
import type { ReviewPayload } from "./offline/types";
import { withPendingReviews, type StudyCard } from "./study-cards";
import { NEW_SCHEDULE } from "./study-schedule";

const card: StudyCard = {
  ...NEW_SCHEDULE,
  id: "c1",
  class_id: "k",
  front: "Q",
  back: "A",
  source: "own",
  created_at: "2026-12-01T00:00:00Z",
  last_reviewed_at: null,
};
const rating = (n: number, reviewedAt: string, r: 1 | 2 | 3 | 4 = 3): ReviewPayload => ({
  reviewId: `r${n}`,
  cardId: "c1",
  rating: r,
  reviewedAt,
  reviewDay: reviewedAt.slice(0, 10),
});

describe("ratings waiting to sync", () => {
  test("show on the card at once", () => {
    const [c] = withPendingReviews([card], [rating(1, "2026-12-23T10:00:00.000Z")]);
    expect(c).toMatchObject({ reps: 1, due_on: "2026-12-25" });
  });

  test("are not applied again once the server has counted them", () => {
    const at = "2026-12-23T10:00:00.123Z";
    const synced = {
      ...card,
      reps: 0,
      lapses: 1,
      due_on: "2026-12-23",
      last_reviewed_at: "2026-12-23T10:00:00.123+00:00",
    };
    expect(withPendingReviews([synced], [rating(1, at, 1)])).toEqual([synced]);
  });

  test("are applied in the order they were made and only to their card", () => {
    const other = { ...card, id: "c2" };
    const [c, o] = withPendingReviews(
      [card, other],
      [rating(2, "2026-12-23T10:05:00.000Z", 3), rating(1, "2026-12-23T10:00:00.000Z", 1)],
    );
    expect(c?.due_on).toBe("2026-12-25");
    expect(o).toEqual(other);
  });
});
