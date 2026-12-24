import campusDay from "@/assets/campus-day.webp";
import campusNight from "@/assets/campus-night.webp";
import { cn } from "@/lib/utils";

/**
 * A student taking notes by the Washington Square arch: by day in the Light theme, by night in
 * Dark. CSS picks the picture from the `dark` class on <html>, so it is right from the first
 * paint and changes with the theme button or the device setting. The hidden one is lazy, so it
 * isn't downloaded until it's needed. Both have a see-through background.
 */
export function CampusPicture({ className }: { className?: string }) {
  const picture =
    "h-auto w-full motion-safe:animate-in motion-safe:fade-in motion-safe:duration-500";
  const shared = { alt: "", width: 562, height: 386, loading: "lazy", draggable: false } as const;
  return (
    <div className={cn("pointer-events-none select-none", className)} data-testid="campus-picture">
      <img {...shared} src={campusDay} className={cn(picture, "dark:hidden")} />
      <img {...shared} src={campusNight} className={cn(picture, "hidden dark:block")} />
    </div>
  );
}
