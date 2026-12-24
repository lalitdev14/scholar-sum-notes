import { NYU_TIME_ZONE } from "@/lib/next-lecture";

/**
 * What the campus picture shows right now, from New York's date and time. The theme picks the
 * artwork (Light: day, Dark: night), so there is one mood for each; CSS uses the matching one.
 */
export type CampusScene = {
  /** Hour in New York, 0 to 23. */
  hour: number;
  day: "sunrise" | "morning" | "afternoon" | "sunset";
  night: "evening" | "midnight";
  season: "spring" | "summer" | "autumn" | "winter";
  event: "christmas" | "graduation" | null;
};

export function campusScene(now: Date): CampusScene {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: NYU_TIME_ZONE,
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    hourCycle: "h23",
  }).formatToParts(now);
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const month = part("month");
  const date = part("day");
  const hour = part("hour");
  return {
    hour,
    day: hour < 8 ? "sunrise" : hour < 12 ? "morning" : hour < 16 ? "afternoon" : "sunset",
    night: hour >= 23 || hour < 5 ? "midnight" : "evening",
    season:
      month === 12 || month < 3 ? "winter" : month < 6 ? "spring" : month < 9 ? "summer" : "autumn",
    event:
      month === 12 || (month === 1 && date === 1)
        ? "christmas"
        : // NYU's commencement is in the middle of May.
          month === 5 && date >= 10 && date <= 24
          ? "graduation"
          : null,
  };
}
