import { Link, useNavigate } from "@tanstack/react-router";
import { BetaTag, BETA_LOGO_LABEL } from "@/components/BetaTag";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import {
  Bell,
  ChevronDown,
  Compass,
  GraduationCap,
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

export function AuthenticatedHeader({ trailing }: AuthenticatedHeaderProps) {
  const navigate = useNavigate();
  // Admin accounts get a way into the separate admin portal (/admin); students never see it.
  const { showAdminLink } = useRoles();
  const study = useStudyAccess();
  const uniTheme = useUniversityTheme();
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
    { to: "/about", label: "About" },
    { to: "/feedback", label: "Feedback" },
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
            "inline-flex h-9 max-lg:h-11 items-center whitespace-nowrap rounded-lg px-3.5 text-[0.9rem] font-medium text-white/85 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white",
            item.unseen && "invisible",
          )}
          activeProps={{ className: "bg-white/15 font-semibold text-white" }}
        >
          {item.label}
        </Link>
      ))}
    </>
  );
  const initial = (me?.full_name ?? "").trim().charAt(0).toUpperCase() || "?";

  return (
    <header
      className="border-b border-black/10 pt-[env(safe-area-inset-top)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]"
      // Its own View Transition layer: the bar stays put while the page under it changes.
      style={{
        backgroundColor: uniTheme.primary,
        color: "#fff",
        viewTransitionName: "site-header",
      }}
    >
      {/* Same container as every page (max-w-[100rem] px-4 sm:px-6) so the logo lines up with page content. */}
      <div className="mx-auto grid max-w-[100rem] grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 sm:px-6 sm:py-5 md:flex md:justify-between lg:px-10 xl:px-16">
        <div className="flex min-w-0 items-center gap-4 md:gap-6">
          <Link
            to="/dashboard"
            className="flex min-w-0 items-center gap-2 max-sm:min-h-10"
            style={{ color: "#fff" }}
            aria-label={BETA_LOGO_LABEL}
          >
            <GraduationCap className="h-5 w-5 shrink-0" style={{ color: "#fff" }} />
            <span className="truncate font-display text-lg font-bold sm:text-xl">LectureLoop</span>
            <BetaTag tone="onDark" />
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
                "hidden items-center gap-1.5 rounded-lg bg-white/15 px-3 py-1.5 text-sm font-semibold text-white",
                !trailing
                  ? "min-[1400px]:inline-flex"
                  : // With the class code and Study there is no room for it.
                    !(study.open || study.likely) && "2xl:inline-flex",
              )}
            >
              {isNyu ? (
                <img
                  src="/nyu-torch-white.png"
                  alt="NYU torch"
                  width={18}
                  height={18}
                  className="-my-0.5 h-[18px] w-[18px] shrink-0"
                />
              ) : (
                <University className="h-3.5 w-3.5 shrink-0" />
              )}
              <span className="max-w-[12rem] truncate">{universityName}</span>
            </span>
          )}
          <SearchButton />
          <ThemeToggle className="text-white/85 hover:bg-white/10 hover:text-white focus-visible:outline-white md:ml-1" />
          {/* Always shown: signing out on desktop happens from this menu. */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="ml-2 hidden items-center gap-2 rounded-full border border-white/25 py-1 pl-1 pr-3 text-sm font-medium text-white transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white lg:inline-flex"
                aria-label="Account menu"
              >
                <AvatarCircle
                  path={me?.avatar_path}
                  initials={initial}
                  className="h-7 w-7 bg-white text-xs font-bold"
                  style={{ color: uniTheme.primary }}
                  testId="header-avatar"
                />
                <span
                  className={cn(
                    "max-w-[10rem] truncate max-[1151px]:hidden",
                    trailing ? "lg:max-xl:max-w-[4rem]" : "lg:max-xl:max-w-[7rem]",
                    trailing && !online && "max-[87.5rem]:max-w-[4rem]",
                  )}
                >
                  {me?.full_name || "Account"}
                </span>
                <ChevronDown className="h-4 w-4 opacity-80" />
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
                  "text-white hover:bg-white/10 lg:hidden",
                  // Without a picture, the icon itself lines up with the page's right edge.
                  me?.avatar_path ? "w-auto gap-1.5 rounded-full px-1.5" : "-mr-2 max-sm:-mr-2.5",
                )}
              >
                <Menu className="h-5 w-5" />
                {me?.avatar_path && (
                  <AvatarCircle
                    path={me.avatar_path}
                    initials={initial}
                    className="h-7 w-7 bg-white text-xs font-bold"
                    style={{ color: uniTheme.primary }}
                    testId="header-avatar-mobile"
                  />
                )}
              </Button>
            </SheetTrigger>
            <SheetContent
              side="right"
              className="w-[85vw] max-w-xs p-0 [&>button]:text-white [&>button]:opacity-80 [&>button]:hover:opacity-100"
            >
              <div
                className="px-5 py-5 pt-[max(1.25rem,env(safe-area-inset-top))] text-white"
                style={{ backgroundColor: uniTheme.primary }}
              >
                <p className="flex items-center gap-2 font-display text-lg font-bold">
                  LectureLoop
                  <BetaTag tone="onDark" />
                </p>
                {me?.full_name && (
                  <p className="mt-2 flex min-w-0 items-center gap-2 text-sm text-white/90">
                    <AvatarCircle
                      path={me.avatar_path}
                      initials={initial}
                      className="h-8 w-8 bg-white text-xs font-bold"
                      style={{ color: uniTheme.primary }}
                      testId="sheet-avatar"
                    />
                    <span className="truncate">{me.full_name}</span>
                  </p>
                )}
                {universityName && (
                  <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-white/75">
                    {isNyu && (
                      <img
                        src="/nyu-torch-white.png"
                        alt=""
                        width={14}
                        height={14}
                        className="h-3.5 w-3.5"
                      />
                    )}
                    {universityName}
                  </p>
                )}
              </div>
              <div
                className="flex flex-col items-stretch gap-1 p-3 [&_a]:justify-start [&_button]:justify-start"
                style={{ backgroundColor: uniTheme.primary }}
              >
                {navLinks}
                <Link
                  to="/profile"
                  onClick={() => setMenuOpen(false)}
                  className="inline-flex h-9 max-lg:h-11 items-center rounded-lg px-3.5 text-[0.9rem] font-medium text-white/85 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  activeProps={{ className: "bg-white/15 font-semibold text-white" }}
                  data-testid="mobile-menu-profile"
                >
                  <UserRound className="mr-2 h-4 w-4" /> Profile
                </Link>
                <Link
                  to="/"
                  hash="reminders"
                  onClick={() => setMenuOpen(false)}
                  className="inline-flex h-9 max-lg:h-11 items-center rounded-lg px-3.5 text-[0.9rem] font-medium text-white/85 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  data-testid="mobile-menu-reminders"
                >
                  <Bell className="mr-2 h-4 w-4" /> Reminders
                </Link>
                {showAdminLink && (
                  <Link
                    to="/admin"
                    onClick={() => setMenuOpen(false)}
                    className="inline-flex h-9 max-lg:h-11 items-center rounded-lg px-3.5 text-[0.9rem] font-medium text-white/85 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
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
                  className="inline-flex h-9 items-center rounded-lg px-3.5 text-[0.9rem] font-medium text-white/85 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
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
                  className="justify-start px-3.5 text-[0.9rem] text-white hover:bg-white/10 max-lg:h-11"
                >
                  <LogOut className="mr-2 h-4 w-4" /> Sign out
                </Button>
              </div>
              <div
                className="h-full pb-[env(safe-area-inset-bottom)]"
                style={{ backgroundColor: uniTheme.primary }}
              />
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  );
}
