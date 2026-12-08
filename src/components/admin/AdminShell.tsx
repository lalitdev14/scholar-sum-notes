import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { LogOut, Menu } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { ThemeToggle } from "@/components/ThemeToggle";
import { AdminWordmark } from "@/components/admin/AdminSignIn";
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
 * The admin portal's own layout: "LectureLoop Admin" header (name, role, theme, sign out) and a
 * section nav (sidebar from 1024 px, a menu on phones). No student header or footer.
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
            "flex min-h-10 items-center rounded-lg px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
            s.id === section && "bg-primary/10 font-semibold text-primary hover:bg-primary/15",
          )}
        >
          {s.label}
        </Link>
      ))}
    </nav>
  );

  const identity = (
    <span className="flex min-w-0 flex-col leading-tight" data-testid="admin-identity">
      <span className="truncate text-sm font-semibold">{name}</span>
      <span>
        <Badge variant="secondary" className="mt-0.5 px-1.5 py-0 text-[10px] uppercase">
          {role}
        </Badge>
      </span>
    </span>
  );

  return (
    <div
      className="flex min-h-screen flex-col bg-muted/40 text-foreground"
      data-testid="admin-shell"
    >
      <header className="sticky top-0 z-30 border-b border-border bg-background pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex w-full max-w-[100rem] items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-10 xl:px-16">
          <div className="flex min-w-0 items-center gap-2">
            <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
              <SheetTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="-ml-2 shrink-0 lg:hidden"
                  aria-label="Open admin menu"
                  data-testid="admin-menu-button"
                >
                  <Menu className="h-5 w-5" />
                </Button>
              </SheetTrigger>
              <SheetContent side="left" className="w-[85vw] max-w-xs overflow-y-auto p-4">
                <SheetTitle className="sr-only">Admin sections</SheetTitle>
                <div className="mb-4 mt-1 border-b border-border pb-4 pr-8">{identity}</div>
                {nav(() => setMenuOpen(false))}
              </SheetContent>
            </Sheet>
            <AdminWordmark />
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <div className="hidden max-w-[14rem] sm:block">{identity}</div>
            <ThemeToggle className="text-muted-foreground hover:bg-muted hover:text-foreground" />
            <Button
              variant="outline"
              size="sm"
              onClick={onSignOut}
              aria-label="Sign out"
              data-testid="admin-sign-out"
              className="max-sm:h-10 max-sm:w-10 max-sm:px-0"
            >
              <LogOut className="h-4 w-4 sm:mr-1.5" />
              <span className="hidden sm:inline">Sign out</span>
            </Button>
          </div>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-[100rem] flex-1 gap-8 px-4 py-6 sm:px-6 lg:px-10 lg:py-10 xl:px-16">
        <aside className="hidden w-56 shrink-0 lg:block">
          <div className="sticky top-24">{nav()}</div>
        </aside>
        <main className="min-w-0 flex-1" data-testid={`admin-section-${section}`}>
          <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
            {adminSectionLabel(section)}
          </h1>
          {/* The admin components keep their own top margin from the old one-page layout. */}
          <div className="mt-6 [&>section:first-child]:mt-0">{children}</div>
        </main>
      </div>
    </div>
  );
}
