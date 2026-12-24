import { Link, useNavigate } from "@tanstack/react-router";
import { BrandMark } from "@/components/BrandMark";
import { useHeaderTag } from "@/components/PlanTag";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import {
  Bell,
  Compass,
  GraduationCap,
  Info,
  MessageSquare,
  LogOut,
  Menu,
  Shield,
  University,
  UserRound,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ReactNode, useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { useUniversityTheme } from "@/hooks/useUniversityTheme";
import { ThemeToggle } from "@/components/ThemeToggle";
import { removeDeviceBeforeSignOut } from "@/lib/push-client";
import { AvatarCircle } from "@/components/AvatarUploader";
import { SearchButton } from "@/components/SearchButton";
import { OfflineIndicator } from "@/components/OfflineStatus";
import { prepareSignOut, startOffline, useOnline } from "@/lib/offline/engine";
import { isOffline } from "@/lib/offline/session";
import { startTour } from "@/components/GuidedTour";
import { useRoles } from "@/hooks/useRoles";
import { useStudyAccess } from "@/hooks/useStudyAccess";

type AuthenticatedHeaderProps = {
  trailing?: ReactNode;
};

/** A link or button in the phone menu; the links on the bar start from it too. */
const menuRow =
  "inline-flex h-9 max-lg:h-11 items-center whitespace-nowrap rounded-lg px-3.5 text-sm font-medium text-home-text transition-colors hover:bg-home-icon-bg hover:text-home-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--home-accent)]";

export function AuthenticatedHeader({ trailing }: AuthenticatedHeaderProps) {
  const navigate = useNavigate();
  // Admin accounts get a way into the separate admin portal (/admin); students never see it.
  const { showAdminLink } = useRoles();
  const study = useStudyAccess();
  const { tag, logoLabel } = useHeaderTag();
  useUniversityTheme(); // sets --uni-primary, which --home-accent follows
  const [menuOpen, setMenuOpen] = useState(false);
  const queryClient = useQueryClient();
  const online = useOnline();
  // Offline saving and syncing runs on every signed-in page (the home page too).
  useEffect(() => {
    void startOffline(queryClient);
  }, [queryClient]);

  const { data: me } = useQuery({
    queryKey: ["my-profile"],
    queryFn: async () => {
      const { data: userData } = await supabase.auth.getUser();
      const userId = userData.user?.id;
      if (!userId) return null;
      const { data, error } = await supabase
        .from("profiles")
        .select("full_name, avatar_path, university_id, universities(id, name)")
        .eq("id", userId)
        .single();
      if (error) throw error;
      return data;
    },
  });

  async function signOut() {
    // Warns about changes not synced yet, then deletes this student's offline data here.
    if (!(await prepareSignOut())) return;
    // This device stops getting this student's reminders (other devices keep theirs).
    await removeDeviceBeforeSignOut();
    // Offline, the server can't be told: forget the session on this device only.
    await supabase.auth.signOut(isOffline() ? { scope: "local" } : undefined);
    navigate({ to: "/auth" });
  }

  const universityName =
    me && Array.isArray(me.universities) && me.universities.length > 0
      ? me.universities[0].name
      : ((me?.universities as { name?: string } | null)?.name ?? "");
  const isNyu = universityName === "New York University";

  const navItems: { to: string; label: string; exact?: boolean; unseen?: boolean }[] = [
    { to: "/", label: "Home", exact: true },
    { to: "/notes", label: "My notes" },
    ...(study.open || study.likely ? [{ to: "/study", label: "Study", unseen: study.likely }] : []),
    { to: "/plans", label: "Plans" },
  ];
  const navLinks = (
    <>
      {navItems.map((item) => (
        <Link
          key={item.to}
          to={item.to}
          onClick={() => setMenuOpen(false)}
          activeOptions={{ exact: !!item.exact }}
          className={cn(
            menuRow,
            // On the bar, a line along its bottom edge marks the page you are on.
            "lg:relative lg:px-3.5 lg:font-semibold lg:after:absolute lg:after:inset-x-3.5 lg:after:-bottom-5 lg:after:h-[3px] lg:after:rounded-full lg:hover:bg-transparent",
            item.unseen && "invisible",
          )}
          activeProps={{
            className:
              "text-[var(--home-accent)]! max-lg:bg-home-icon-bg lg:after:bg-[var(--home-accent)]",
          }}
        >
          {item.label}
        </Link>
      ))}
    </>
  );
  const names = (me?.full_name ?? "").trim().split(/\s+/).filter(Boolean);
  const initial =
    [names[0], names.length > 1 ? names[names.length - 1] : ""]
      .map((n) => (n ?? "").charAt(0).toUpperCase())
      .join("") || "?";

  return (
    <header
      className="border-b border-home-line bg-white text-home-ink dark:bg-home-page pt-[env(safe-area-inset-top)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]"
      // Its own View Transition layer: the bar stays put while the page under it changes.
      style={{ viewTransitionName: "site-header" }}
    >
      {/* Same container as every page (max-w-[100rem] px-4 sm:px-6) so the logo lines up with page content. */}
      <div className="mx-auto grid max-w-[100rem] grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 sm:px-6 sm:py-5 md:flex md:justify-between lg:px-10 xl:px-16">
        <div className="flex min-w-0 items-center gap-4 md:gap-6">
          <Link
            to="/dashboard"
            className="flex min-w-0 items-center gap-2 max-sm:min-h-10"
            aria-label={logoLabel}
          >
            <BrandMark className="h-5 w-7 shrink-0 text-[var(--home-accent)] max-[22rem]:hidden sm:h-6 sm:w-8" />
            <span className="truncate text-lg font-bold tracking-tight sm:text-xl">
              LectureLoop
            </span>
            {tag}
          </Link>

          <nav className="hidden items-center gap-1 lg:flex lg:max-xl:gap-0 lg:max-xl:[&_a]:px-2.5">
            {navLinks}
          </nav>
        </div>

        <div className="flex items-center justify-end gap-1" data-tour="account">
          {/* Beside the links and a class code there is only room for its icon. */}
          <OfflineIndicator
            className={cn("mr-1", trailing && "lg:max-[87.5rem]:[&_[data-offline-word]]:sr-only")}
          />
          {/* Page-specific item (e.g. the class code) sits just before the university chip. Phones
              leave it out so the logo keeps its room; the page shows it itself there. */}
          {trailing && (
            <span className="mr-1 hidden shrink-0 items-center sm:flex">{trailing}</span>
          )}
          {/* Offline, the "Offline" pill takes the university chip's place. */}
          {universityName && online && (
            // Only where it fits next to the links (the account menu names the university too).
            <span
              className={cn(
                "mr-2 hidden items-center gap-2 border-r border-home-line py-1 pr-4 text-sm font-semibold text-home-ink",
                trailing ? "2xl:inline-flex" : "lg:inline-flex",
              )}
            >
              {isNyu ? (
                <GraduationCap
                  className="h-4 w-4 shrink-0 text-[var(--home-accent)]"
                  aria-hidden="true"
                />
              ) : (
                <University
                  className="h-4 w-4 shrink-0 text-[var(--home-accent)]"
                  aria-hidden="true"
                />
              )}
              <span className="max-w-[12rem] truncate">{universityName}</span>
            </span>
          )}
          <SearchButton />
          <ThemeToggle className="text-home-text hover:bg-home-icon-bg hover:text-home-ink focus-visible:outline-[var(--home-accent)] md:ml-1" />
          {/* Always shown: signing out on desktop happens from this menu. */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="ml-2 hidden rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--home-accent)] lg:inline-flex"
                aria-label="Account menu"
                title={me?.full_name || "Account"}
              >
                <AvatarCircle
                  path={me?.avatar_path}
                  initials={initial}
                  className="h-9 w-9 bg-[var(--home-accent)] text-xs font-bold text-white dark:text-home-page"
                  testId="header-avatar"
                />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel className="font-normal">
                <span className="block truncate font-semibold">
                  {me?.full_name || "Your account"}
                </span>
                {universityName && (
                  <span className="block truncate text-xs text-muted-foreground">
                    {universityName}
                  </span>
                )}
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <Link to="/profile" data-testid="menu-profile">
                  <UserRound className="mr-2 h-4 w-4" /> Profile
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link to="/" hash="reminders" data-testid="menu-reminders">
                  <Bell className="mr-2 h-4 w-4" /> Reminders
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link to="/about">
                  <Info className="mr-2 h-4 w-4" /> About
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link to="/feedback">
                  <MessageSquare className="mr-2 h-4 w-4" /> Feedback
                </Link>
              </DropdownMenuItem>
              {showAdminLink && (
                <DropdownMenuItem asChild>
                  <Link to="/admin" data-testid="menu-admin-portal">
                    <Shield className="mr-2 h-4 w-4" /> Admin portal
                  </Link>
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onSelect={() => startTour()} data-testid="menu-tour">
                <Compass className="mr-2 h-4 w-4" /> Take the tour
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void signOut()}>
                <LogOut className="mr-2 h-4 w-4" /> Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
            <SheetTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Open menu"
                className={cn(
                  "text-home-ink hover:bg-home-icon-bg lg:hidden",
                  // Without a picture, the icon itself lines up with the page's right edge.
                  me?.avatar_path ? "w-auto gap-1.5 rounded-full px-1.5" : "-mr-2 max-sm:-mr-2.5",
                )}
              >
                <Menu className="h-5 w-5" />
                {me?.avatar_path && (
                  <AvatarCircle
                    path={me.avatar_path}
                    initials={initial}
                    className="h-7 w-7 bg-[var(--home-accent)] text-xs font-bold text-white dark:text-home-page"
                    testId="header-avatar-mobile"
                  />
                )}
              </Button>
            </SheetTrigger>
            <SheetContent
              side="right"
              className="w-[85vw] max-w-xs overflow-y-auto bg-white p-0 text-home-ink dark:bg-home-page"
            >
              <div className="border-b border-home-line px-5 py-5 pt-[max(1.25rem,env(safe-area-inset-top))]">
                <p className="flex items-center gap-2 text-lg font-bold tracking-tight">
                  <BrandMark className="h-5 w-7 shrink-0 text-[var(--home-accent)]" />
                  LectureLoop
                  {tag}
                </p>
                {me?.full_name && (
                  <p className="mt-2 flex min-w-0 items-center gap-2 text-sm text-home-text">
                    <AvatarCircle
                      path={me.avatar_path}
                      initials={initial}
                      className="h-8 w-8 bg-[var(--home-accent)] text-xs font-bold text-white dark:text-home-page"
                      testId="sheet-avatar"
                    />
                    <span className="truncate">{me.full_name}</span>
                  </p>
                )}
                {universityName && (
                  <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-home-muted">
                    {universityName}
                  </p>
                )}
              </div>
              <div className="flex flex-col items-stretch gap-1 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] [&_a]:justify-start [&_button]:justify-start">
                {navLinks}
                <Link
                  to="/profile"
                  onClick={() => setMenuOpen(false)}
                  className={menuRow}
                  activeProps={{ className: "bg-home-icon-bg text-[var(--home-accent)]!" }}
                  data-testid="mobile-menu-profile"
                >
                  <UserRound className="mr-2 h-4 w-4" /> Profile
                </Link>
                <Link
                  to="/"
                  hash="reminders"
                  onClick={() => setMenuOpen(false)}
                  className={menuRow}
                  data-testid="mobile-menu-reminders"
                >
                  <Bell className="mr-2 h-4 w-4" /> Reminders
                </Link>
                <Link to="/about" onClick={() => setMenuOpen(false)} className={menuRow}>
                  <Info className="mr-2 h-4 w-4" /> About
                </Link>
                <Link to="/feedback" onClick={() => setMenuOpen(false)} className={menuRow}>
                  <MessageSquare className="mr-2 h-4 w-4" /> Feedback
                </Link>
                {showAdminLink && (
                  <Link
                    to="/admin"
                    onClick={() => setMenuOpen(false)}
                    className={menuRow}
                    data-testid="mobile-menu-admin-portal"
                  >
                    <Shield className="mr-2 h-4 w-4" /> Admin portal
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    startTour();
                  }}
                  className={menuRow}
                  data-testid="mobile-menu-tour"
                >
                  <Compass className="mr-2 h-4 w-4" /> Take the tour
                </button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setMenuOpen(false);
                    signOut();
                  }}
                  className="justify-start gap-0 px-3.5 text-sm font-medium text-home-text hover:bg-home-icon-bg hover:text-home-ink max-lg:h-11"
                >
                  <LogOut className="mr-2 h-4 w-4" /> Sign out
                </Button>
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  );
}
