import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { AuthenticatedHeader } from "@/components/AuthenticatedHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { WelcomeHome } from "@/components/WelcomeHome";
import { LandingHeader, LandingMain } from "@/components/LandingBold";
import { isOffline, readLocalSession } from "@/lib/offline/session";

export const Route = createFileRoute("/")({
  staticData: { sitemap: true },
  head: () => ({
    meta: [
      { title: "LectureLoop — Your NYU class notes, next to the slides, summarized by AI" },
      {
        name: "description",
        content:
          "Personal class notes for NYU students: type or handwrite with Apple Pencil next to your lecture slides, record and transcribe lectures, and get AI summaries of your own notes. Free to start.",
      },
      {
        property: "og:title",
        content: "LectureLoop — Your NYU class notes, summarized by AI",
      },
      {
        property: "og:description",
        content:
          "Your own notes for every NYU class, next to the slides: handwriting, transcripts, class reminders and AI summaries. Works offline, private to you.",
      },
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: "LectureLoop" },
      { name: "twitter:card", content: "summary" },
      {
        name: "twitter:title",
        content: "LectureLoop — Your NYU class notes, summarized by AI",
      },
      {
        name: "twitter:description",
        content:
          "Notes next to the slides, lecture transcripts and AI summaries of your own notes, for NYU students.",
      },
    ],
  }),
  component: Landing,
});

function Landing() {
  // The server always renders the public page (search engines, and no blank page if the
  // scripts fail to load). Signed-in students switch to the welcome note before the first
  // paint: the saved session is checked synchronously in a layout effect.
  const [signedIn, setSignedIn] = useState(false);

  useLayoutEffect(() => {
    try {
      if (Object.keys(localStorage).some((k) => /^sb-.+-auth-token$/.test(k))) setSignedIn(true);
    } catch {
      /* storage unavailable */
    }
  }, []);

  useEffect(() => {
    let active = true;
    // Offline, the app also opens with the session saved on this device (an expired token
    // can't be refreshed until the connection is back).
    const savedOffline = () => isOffline() && readLocalSession() !== null;
    if (savedOffline()) {
      setSignedIn(true);
      document.documentElement.removeAttribute("data-signed-in");
    }
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSignedIn(!!data.session || savedOffline());
      // The app has taken over: stop hiding the public page (see the root layout).
      document.documentElement.removeAttribute("data-signed-in");
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => {
      setSignedIn(!!session || savedOffline());
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  return (
    <div className="flex min-h-screen flex-col">
      {signedIn ? <AuthenticatedHeader /> : <LandingHeader />}
      {signedIn ? <WelcomeHome /> : <LandingMain />}

      <SiteFooter />
    </div>
  );
}
