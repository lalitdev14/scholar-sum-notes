import { Link } from "@tanstack/react-router";
import { useUniversityTheme } from "@/hooks/useUniversityTheme";

export const CONTACT_EMAIL = "lalit.dev.jakher@nyu.edu";

// LectureLoop is NYU-only, so signed-out pages use NYU violet too.
const NYU_VIOLET = "#57068c";

/**
 * Slim one-line footer in the university's colour (the same as the header): ©, the
 * not-affiliated notice (LectureLoop uses NYU's name and colours) and links.
 * Uses the shared page container so it lines up with the header logo.
 */
export function SiteFooter() {
  const theme = useUniversityTheme();
  const color = theme.name ? theme.primary : NYU_VIOLET;

  return (
    <footer
      className="mt-auto pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] text-white"
      style={{ backgroundColor: color }}
    >
      <div className="mx-auto flex max-w-[100rem] flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-xs sm:px-6 lg:px-10 xl:px-16">
        <span className="opacity-80">
          © {new Date().getFullYear()} LectureLoop · Independent student project, not affiliated
          with NYU
        </span>
        <nav aria-label="Footer" className="flex items-center gap-3 sm:gap-4">
          <Link
            to="/privacy"
            className="inline-flex min-h-10 min-w-10 items-center justify-center opacity-80 transition-opacity hover:opacity-100 sm:min-h-0 sm:min-w-0"
          >
            Privacy
          </Link>
          <Link
            to="/terms"
            className="inline-flex min-h-10 min-w-10 items-center justify-center opacity-80 transition-opacity hover:opacity-100 sm:min-h-0 sm:min-w-0"
          >
            Terms
          </Link>
          <Link
            to="/contact"
            className="inline-flex min-h-10 min-w-10 items-center justify-center opacity-80 transition-opacity hover:opacity-100 sm:min-h-0 sm:min-w-0"
          >
            Contact
          </Link>
        </nav>
      </div>
    </footer>
  );
}
