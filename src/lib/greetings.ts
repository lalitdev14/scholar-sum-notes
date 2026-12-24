/**
 * The welcome line on the signed-in home page, shown as "<greeting>, <first name>." It goes with
 * the campus picture: the night picture (Dark theme) always says "Good evening"; by day it
 * follows New York's clock, like the picture.
 */
export function homeGreeting(dark: boolean, hour: number): string {
  if (dark || hour >= 17) return "Good evening";
  return hour < 12 ? "Good morning" : "Good afternoon";
}
