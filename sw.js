// Kernel service worker: makes the app open offline.
// Bump VERSION whenever app files change so phones pick up the update.
const VERSION = "kernel-v22";
const SHELL = [
  "./", "./index.html", "./app.css", "./app.js", "./manifest.webmanifest",
  "./library/investing.json", "./library/brain-habits.json", "./library/time-management.json", "./library/self-help.json",
  "./icons/icon-192.png", "./icons/doodles.svg", "./icons/doodles-light.svg", "./icons/icon-512.png", "./icons/apple-touch-icon.png"
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // Never cache calls to the Claude API.
  if (url.hostname === "api.anthropic.com") return;

  // App files: network first (so updates arrive), fall back to cache offline.
  if (url.origin === self.location.origin) {
    e.respondWith(
      fetch(req, { cache: "no-cache" })
        .then((res) => { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); return res; })
        .catch(() => caches.match(req).then((r) => r || caches.match("./index.html")))
    );
    return;
  }

  // Fonts and the SDK from CDNs: cache first.
  if (/fonts\.(googleapis|gstatic)\.com$|cdn\.jsdelivr\.net$/.test(url.hostname)) {
    e.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); return res;
      }))
    );
  }
});
