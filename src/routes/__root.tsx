import type { ErrorComponentProps } from "@tanstack/react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  HeadContent,
  Scripts,
  useRouter,
} from "@tanstack/react-router";
import { useEffect, useRef, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { Toaster } from "@/components/ui/sonner";
import { GuidedTour } from "@/components/GuidedTour";
import {
  CHECK_VERSION_MESSAGE,
  isLoadingInPlace,
  isNewVersionMessage,
  isStaleDeployError,
  reloadClearingMissingAssets,
  reloadForNewVersion,
  safeReloadTarget,
  shouldCheckForUpdate,
} from "@/lib/stale-deploy";
import { installClassMorph, installPointerPolish } from "@/lib/motion";
import { THEME_INIT_SCRIPT, useTheme, watchTheme } from "@/lib/theme";
import { SW_NAVIGATE_MESSAGE, registerServiceWorker } from "@/lib/push-client";

function NotFoundComponent() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

/**
 * A new version went live while this tab was open and a code file of the old one could not be
 * loaded. Shown while the tab reloads itself, and kept (with a Reload button) when it just
 * reloaded and the guard stops another automatic reload. Never shows the raw error.
 * (REQ-2026-12-04-open-tabs-keep-working-after-a-deploy)
 */
function UpdatedScreen({ error }: { error?: unknown }) {
  return (
    <div
      className="flex min-h-dvh items-center justify-center bg-background px-4"
      data-testid="app-updated"
    >
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          LectureLoop was updated
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          A new version is available. Reload to keep going — your saved notes are safe.
        </p>
        <div className="mt-6 flex justify-center">
          <button
            // Drops the files that failed from the offline cache first, so the reload asks the
            // server for them again (REQ-2026-12-06-retry-app-files-that-load-as-not-found).
            onClick={() => void reloadClearingMissingAssets(error)}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Reload
          </button>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error }: ErrorComponentProps) {
  console.error(error);
  const stale = isStaleDeployError(error);
  // Shown under "Error details" so a screenshot tells us what failed.
  const message = (error instanceof Error ? error.message : String(error ?? "")).slice(0, 300);

  // A new version went live while this tab was open: load it instead of showing an error.
  useEffect(() => {
    if (stale) reloadForNewVersion();
  }, [stale]);

  if (stale) return <UpdatedScreen error={error} />;

  return (
    <div className="flex min-h-dvh items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              // A full reload also picks up a newer version if one went live meanwhile.
              window.location.reload();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
        {message && (
          <details className="mt-6 text-left text-xs text-muted-foreground">
            <summary className="cursor-pointer text-center">Error details</summary>
            <p className="mt-2 break-words rounded-md bg-muted px-3 py-2 font-mono">{message}</p>
          </details>
        )}
      </div>
    </div>
  );
}

const SIGNED_IN_HINT =
  "try{if(Object.keys(localStorage).some(function(k){return /^sb-.+-auth-token$/.test(k)})){" +
  "var d=document.documentElement;d.setAttribute('data-signed-in','');" +
  "setTimeout(function(){d.removeAttribute('data-signed-in')},3000)}}catch(e){}";

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { title: "LectureLoop — Your class notes, summarized by AI" },
      {
        name: "description",
        content:
          "Take your own notes in class and get a comprehensive AI summary of what you wrote.",
      },
      { property: "og:title", content: "LectureLoop — Your class notes, summarized by AI" },
      {
        property: "og:description",
        content: "Personal class notes with comprehensive AI summaries.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      // Installable web app (needed for reminders on iPhone/iPad: Add to Home Screen).
      { name: "theme-color", content: "#ffffff", media: "(prefers-color-scheme: light)" },
      { name: "theme-color", content: "#0e0c18", media: "(prefers-color-scheme: dark)" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-title", content: "LectureLoop" },
      { name: "apple-mobile-web-app-status-bar-style", content: "default" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=DM+Sans:ital,opsz,wght@0,9..40,400..700;1,9..40,400..700&family=Lora:ital,wght@0,600..700;1,500..700&display=swap",
      },
      { rel: "icon", href: "/favicon.png", type: "image/png" },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/icons/apple-touch-icon.png", sizes: "180x180" },
    ],
  }),

  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Light / dark theme before the first paint, so the page never flashes the other one. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <HeadContent />
        {/* Signed in (saved session): hide the public home page until the app takes over, so
            students don't see it flash. Shown anyway after 3 s if the scripts never load. */}
        <script dangerouslySetInnerHTML={{ __html: SIGNED_IN_HINT }} />
        <style>{"html[data-signed-in] [data-public-home]{visibility:hidden}"}</style>
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const theme = useTheme();
  const router = useRouter();

  // Service worker for push reminders (browser only). A clicked reminder asks an open tab to
  // move to the class / home page instead of opening a second tab.
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    void registerServiceWorker();
    const onMessage = (e: MessageEvent) => {
      const data = e.data as { type?: unknown; url?: unknown } | null;
      if (data?.type !== SW_NAVIGATE_MESSAGE || typeof data.url !== "string") return;
      if (!data.url.startsWith("/") || data.url.startsWith("//")) return;
      router.history.push(data.url);
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, [router]);

  // A new version was deployed (the service worker says so once it has saved it): load it at
  // the next page change with a full page load, instead of failing on an old code file later.
  // Also ask the service worker to look for a new version when the tab opens or comes back.
  const newVersion = useRef(false);
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    let lastCheck = 0;
    const check = () => {
      const now = Date.now();
      if (!shouldCheckForUpdate(lastCheck, now)) return;
      lastCheck = now;
      navigator.serviceWorker.controller?.postMessage({ type: CHECK_VERSION_MESSAGE });
    };
    const onMessage = (e: MessageEvent) => {
      if (isNewVersionMessage(e.data)) newVersion.current = true;
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    const unsubscribe = router.subscribe("onBeforeNavigate", (e) => {
      if (!newVersion.current || !e.pathChanged) return;
      const target = safeReloadTarget(e.toLocation.href);
      if (!target) return;
      newVersion.current = false;
      window.location.assign(target);
    });
    navigator.serviceWorker.addEventListener("message", onMessage);
    document.addEventListener("visibilitychange", onVisible);
    void navigator.serviceWorker.ready.then(check).catch(() => {});
    return () => {
      unsubscribe();
      navigator.serviceWorker.removeEventListener("message", onMessage);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [router]);

  // Follow the device setting until the student picks a theme; sync choices from other tabs.
  useEffect(() => watchTheme(), []);

  // Vite reports a code file that failed to load (usually: a new version was deployed).
  useEffect(() => {
    const onPreloadError = (e: Event) => {
      // A part of the open page (LazyPart) handles this itself, keeping unsaved notes.
      if (isLoadingInPlace()) return;
      if (reloadForNewVersion()) e.preventDefault();
    };
    window.addEventListener("vite:preloadError", onPreloadError);
    return () => window.removeEventListener("vite:preloadError", onPreloadError);
  }, []);

  // Desktop hover polish: light follows the cursor on buttons, class cards tilt.
  useEffect(() => installPointerPolish(), []);
  useEffect(() => installClassMorph(), []);

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <Outlet />
      <Toaster theme={theme} />
      {/* Guided tour for new students; started from the home page, account menu or profile. */}
      <GuidedTour />
    </QueryClientProvider>
  );
}
