/* SafeLink service worker
   - Makes the app installable + opens offline (app shell cache)
   - Shows alert notifications even when the tab is in the background
   Bump VERSION whenever you change index.html / icons so users get the update. */
const VERSION = "safelink-sw-2";
const SHELL_CACHE = "safelink-shell-" + VERSION;

const SHELL = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/maskable-192.png",
  "./icons/maskable-512.png",
  "./icons/apple-touch-icon.png",
  "./icons/favicon-32.png",
  "./icons/favicon-48.png",
  "./icons/badge-96.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(SHELL_CACHE)
      // addAll is atomic; use individual puts so one missing file can't block install
      .then((cache) => Promise.all(SHELL.map((u) => cache.add(u).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("safelink-shell-") && k !== SHELL_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

/* Fetch strategy
   - Only same-origin GET requests are handled. MQTT brokers, ntfy, maps, CDNs etc. go straight
     to the network untouched (live alarm traffic must never be cached).
   - Page navigations: network first (always the newest app), fall back to cached shell offline.
   - Static files (icons, manifest): cache first, refreshed in the background. */
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith("/sw.js")) return;

  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(SHELL_CACHE).then((c) => c.put("./index.html", copy)).catch(() => {});
          return res;
        })
        .catch(() => caches.match("./index.html").then((r) => r || caches.match("./")))
    );
    return;
  }

  e.respondWith(
    caches.match(req).then((cached) => {
      const refresh = fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(SHELL_CACHE).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => cached);
      return cached || refresh;
    })
  );
});

/* Tapping a notification brings SafeLink to the front (or opens it). */
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || "./";
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) { if ("focus" in c) return c.focus(); }
      return self.clients.openWindow(url);
    })
  );
});

/* Ready for real Web Push later (Firebase etc.): shows whatever payload arrives, loudly. */
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data ? e.data.text() : "" }; }
  e.waitUntil(
    self.registration.showNotification(d.title || "🆘 SafeLink alert", {
      body: d.body || "Someone needs help — open SafeLink.",
      tag: d.tag || "safelink-sos",
      renotify: true,
      requireInteraction: true,
      vibrate: [500, 200, 500, 200, 900],
      icon: "./icons/icon-192.png",
      badge: "./icons/badge-96.png",
      data: { url: d.url || "./" },
    })
  );
});
