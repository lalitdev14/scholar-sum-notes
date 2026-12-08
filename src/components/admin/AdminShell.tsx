import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { LogOut, Menu } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { AdminHeaderBar } from "@/components/admin/AdminBrand";
import { ADMIN_SECTIONS, adminSectionLabel, type AdminSectionId } from "@/lib/admin-sections";
import { cn } from "@/lib/utils";

type AdminShellProps = {
  section: AdminSectionId;
  name: string;
  role: string;
  onSignOut: () => void;
  children: React.ReactNode;
};

/**
 * The admin portal's own layout: the LectureLoop header bar (mark, wordmark, Beta tag, Admin
 * pill; name, role, theme, sign out) and a section nav (sidebar from 1024 px, a menu on
 * phones). No student header or footer. Colours come from the bold palette (src/theme.css).
 */
export function AdminShell({ section, name, role, onSignOut, children }: AdminShellProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  const nav = (onPick?: () => void) => (
    <nav aria-label="Admin sections" className="flex flex-col gap-0.5">
      {ADMIN_SECTIONS.map((s) => (
        <Link
          key={s.id}
          to="/admin"
          search={s.id === "overview" ? {} : { section: s.id }}
          onClick={onPick}
          aria-current={s.id === section ? "page" : undefined}
          data-testid={`admin-nav-${s.id}`}
          className={cn(
            "flex min-h-10 items-center rounded-full px-3.5 text-sm font-medium text-bold-text transition-colors hover:bg-bold-hover hover:text-bold-ink",
            s.id === section &&
              "bg-bold-violet font-semibold text-white hover:bg-bold-violet hover:text-white",
          )}
        >
          {s.label}
        </Link>
      ))}
    </nav>
  );

  const identity = (tone: "onDark" | "default") => (
    <span className="flex min-w-0 flex-col leading-tight" data-testid="admin-identity">
      <span className={cn("truncate text-sm font-semibold", tone === "onDark" && "text-white")}>
        {name}
      </span>
      <span>
        <Badge
          variant="secondary"
          className={cn(
            "mt-0.5 rounded-full px-1.5 py-0 text-[10px] uppercase",
            tone === "onDark" && "border-white/40 bg-white/15 text-white hover:bg-white/15",
          )}
        >
          {role}
        </Badge>
      </span>
    </span>
  );

  return (
    <div
      className="flex min-h-screen flex-col bg-bold-page text-bold-ink"
      data-testid="admin-shell"
    >
      <AdminHeaderBar
        leading={
          <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
            <SheetTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="-ml-2 shrink-0 text-white hover:bg-white/10 hover:text-white lg:hidden"
                aria-label="Open admin menu"
                data-testid="admin-menu-button"
              >
                <Menu className="h-5 w-5" />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-[85vw] max-w-xs overflow-y-auto p-4">
              <SheetTitle className="sr-only">Admin sections</SheetTitle>
              <div className="mb-4 mt-1 border-b border-border pb-4 pr-8">
                {identity("default")}
              </div>
              {nav(() => setMenuOpen(false))}
            </SheetContent>
          </Sheet>
        }
        trailing={
          <>
            <div className="hidden max-w-[14rem] md:block">{identity("onDark")}</div>
            <Button
              variant="ghost"
              size="sm"
              onClick={onSignOut}
              aria-label="Sign out"
              data-testid="admin-sign-out"
              className="rounded-full border border-white/30 text-white hover:bg-white/10 hover:text-white max-sm:h-10 max-sm:w-10 max-sm:px-0"
            >
              <LogOut className="h-4 w-4 sm:mr-1.5" />
              <span className="hidden sm:inline">Sign out</span>
            </Button>
          </>
        }
      />

      <div className="mx-auto flex w-full max-w-[100rem] flex-1 gap-8 px-4 py-6 sm:px-6 lg:px-10 lg:py-10 xl:px-16">
        <aside className="hidden w-56 shrink-0 lg:block">
          <div className="sticky top-24">{nav()}</div>
        </aside>
        <main className="min-w-0 flex-1" data-testid={`admin-section-${section}`}>
          <h1 className="text-3xl font-bold sm:text-4xl">{adminSectionLabel(section)}</h1>
          {/* The admin components keep their own top margin from the old one-page layout. */}
          <div className="admin-sections mt-6 [&>section:first-child]:mt-0">{children}</div>
        </main>
      </div>
    </div>
  );
}
