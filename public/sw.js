// Dogwise Academy app: makes it installable and shows phone notifications.
// It deliberately does NOT touch page loading at all (no fetch handler), so it can never slow the app down.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    if (self.registration.navigationPreload) await self.registration.navigationPreload.disable().catch(() => {});
    for (const k of await caches.keys()) await caches.delete(k); // clear anything an older version stored
    await self.clients.claim();
  })());
});
// The number on the home-screen icon (iPhone, iPad, installed desktop apps): how many things are waiting for this person.
// It stays there after the notification is swiped away, and the app clears it once they've dealt with them. Android has
// no such number: its dot comes and goes with the notification itself.
async function iconBadge() {
  try {
    if (!self.navigator || !self.navigator.setAppBadge) return;
    let n = null;
    try { const r = await fetch("/api/badge", { credentials: "same-origin", cache: "no-store" }); if (r.ok) n = (await r.json()).n; } catch { /* offline: a plain dot */ }
    if (typeof n === "number" && n > 0) await self.navigator.setAppBadge(n);
    else if (n === 0) await self.navigator.clearAppBadge();
    else await self.navigator.setAppBadge();
  } catch { /* never in the way of the notification */ }
}
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  e.waitUntil(Promise.all([self.registration.showNotification(d.title || "Dogwise Academy", {
    body: d.body || "", icon: "/icons/icon-192.png", badge: "/icons/icon-64.png", tag: d.tag, renotify: !!d.tag, data: { url: d.url || "/" }
  }), iconBadge()]));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const to = new URL((e.notification.data && e.notification.data.url) || "/", self.location.origin);
  if (to.origin === self.location.origin) to.searchParams.set("n", "1"); // "a notification brought them in" (Pulse → App use)
  const url = to.href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    for (const c of list) if ("focus" in c) { c.navigate(url).catch(() => {}); return c.focus(); }
    return self.clients.openWindow(url);
  }));
});
 
