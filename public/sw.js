/* LectureLoop service worker: shows class and meeting reminders (Web Push) and opens the right
 * page when one is clicked. No caching: pages and files always come from the network, so a new
 * deploy is picked up as usual. (REQ-2026-11-30-class-and-meeting-push-reminders) */

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: event.data ? event.data.text() : "" };
  }
  const title = data.title || "LectureLoop reminder";
  const options = {
    body: data.body || "",
    icon: "/icons/icon-192.png",
    badge: "/icons/badge-96.png",
    tag: data.tag || undefined,
    renotify: !!data.tag,
    data: { url: typeof data.url === "string" ? data.url : "/" },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const raw = (event.notification.data && event.notification.data.url) || "/";
  // Only ever open pages of this site.
  const target = new URL(raw, self.location.origin);
  const url = target.origin === self.location.origin ? target.href : self.location.origin + "/";
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const mine = windows.filter((c) => new URL(c.url).origin === self.location.origin);
      // Prefer a focused or visible tab.
      const tab =
        mine.find((c) => c.focused) || mine.find((c) => c.visibilityState === "visible") || mine[0];
      if (tab) {
        await tab.focus();
        // The app moves to the page itself (keeps the tab's state); see __root.tsx.
        tab.postMessage({
          type: "lectureloop:navigate",
          url: target.pathname + target.search + target.hash,
        });
        return;
      }
      await self.clients.openWindow(url);
    })(),
  );
});
