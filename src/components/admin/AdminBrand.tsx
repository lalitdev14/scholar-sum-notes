import { useEffect } from "react";
import { Link } from "@tanstack/react-router";
import { GraduationCap } from "lucide-react";
import { BetaTag, BETA_LOGO_LABEL } from "@/components/BetaTag";
import { ThemeToggle } from "@/components/ThemeToggle";
import { cn } from "@/lib/utils";

/**
 * Puts the portal's bold-palette theme scope (`.admin-portal` in src/theme.css) on <html> while
 * the portal is open, so dialogs and toasts (rendered on <body>) match too.
 */
export function useAdminPortalTheme() {
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("admin-portal");
    return () => root.classList.remove("admin-portal");
  }, []);
}

/** LectureLoop mark + wordmark + Beta tag, as in every LectureLoop header, plus an "Admin" pill. */
export function AdminWordmark({ className }: { className?: string }) {
  return (
    <Link
      to="/admin"
      search={{}}
      aria-label={`Admin, ${BETA_LOGO_LABEL}`}
      className={cn(
        "flex min-w-0 items-center gap-2 text-white max-sm:min-h-10 sm:gap-2.5",
        className,
      )}
      data-testid="admin-wordmark"
    >
      <GraduationCap
        className="h-5 w-5 shrink-0 text-white max-[380px]:hidden"
        aria-hidden="true"
      />
      <span className="shrink-0 font-display text-lg font-bold tracking-tight text-white max-[23rem]:text-base sm:text-xl">
        LectureLoop
      </span>
      <BetaTag tone="onDark" className="max-[420px]:hidden" />
      <span
        className="inline-flex shrink-0 items-center rounded-full bg-bold-violet px-2 py-0.5 font-sans text-[10px] font-semibold uppercase leading-none tracking-wider text-white"
        data-testid="admin-pill"
      >
        Admin
      </span>
    </Link>
  );
}

/** The dark LectureLoop header bar (same as the sign-in page), with the admin wordmark. */
export function AdminHeaderBar({
  leading,
  trailing,
}: {
  leading?: React.ReactNode;
  trailing?: React.ReactNode;
}) {
  return (
    <header className="sticky top-0 z-30 bg-bold-panel pt-[env(safe-area-inset-top)] text-white">
      <div className="mx-auto flex w-full max-w-[100rem] items-center justify-between gap-3 px-4 py-3 sm:px-6 sm:py-4 lg:px-10 xl:px-16">
        <div className="flex min-w-0 items-center gap-2">
          {leading}
          <AdminWordmark />
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {trailing}
          <ThemeToggle className="text-white/85 hover:bg-white/10 hover:text-white focus-visible:outline-white" />
        </div>
      </div>
    </header>
  );
}

/** Admin portal frame for screens without the admin shell (sign-in, codes, no access). */
export function AdminBareFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-bold-page text-bold-ink">
      <AdminHeaderBar />
      <main className="flex flex-1 items-center justify-center px-4 py-12 sm:px-6">
        <div className="motion-rise w-full max-w-md">{children}</div>
      </main>
    </div>
  );
}

/** The rounded white block used for the portal's sign-in steps (as on /auth). */
export function AdminCard({ children, className, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "rounded-[1.5rem] bg-bold-block p-7 text-bold-ink shadow-[0_30px_80px_-45px_rgba(13,13,18,0.45)] sm:p-9",
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  );
}
