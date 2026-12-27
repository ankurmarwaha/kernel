// Kernel service worker: makes the app open offline.
// Bump VERSION whenever app files change so phones pick up the update.
const VERSION = "kernel-v25";
const NUDGE = "kernel-nudge"; // what the app leaves for the daily nudge to say (see saveNudgeNote in app.js)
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
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== NUDGE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// ---------- daily nudge ----------
// The server only says "nudge". The words come from a note the app saved on this device.
async function nudgeText() {
  let n = null;
  try { n = await (await (await caches.open(NUDGE)).match("./nudge-note"))?.json(); } catch (e) {}
  const d = new Date(), pad = (x) => String(x).padStart(2, "0");
  const day = (x) => `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
  const today = day(d), y = new Date(d); y.setDate(y.getDate() - 1);
  if (!n || !Array.isArray(n.ideas) || !n.ideas.length) return { title: "Your 30-second read is ready", body: "Swap a minute of scrolling for one good idea.", id: "" };
  const away = Math.max(0, Math.round((Date.parse(today) - Date.parse(n.day)) / 864e5));
  const idea = n.ideas[away % n.ideas.length];
  if (n.day === today && n.goalMet) return { title: "Goal met today", body: `One more if you have 30 seconds: ${idea.title}`, id: idea.id };
  if (n.streak > 1 && n.lastDay === day(y)) return { title: `Keep your ${n.streak}-day streak going`, body: idea.title, id: idea.id };
  return { title: "Your 30-second read is ready", body: idea.title, id: idea.id };
}
self.addEventListener("push", (e) => {
  let kind = "nudge";
  try { kind = e.data.json().t; } catch (err) {}
  e.waitUntil((async () => {
    const t = kind === "hello" ? { title: "Daily nudge is on", body: "One a day, at the time you chose. Turn it off any time in Settings.", id: "" } : await nudgeText();
    await self.registration.showNotification(t.title, { body: t.body, icon: "./icons/icon-192.png", tag: "kernel-nudge", data: { id: t.id, kind } });
  })());
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const { id, kind } = e.notification.data || {};
  const hash = kind === "hello" ? "#feed" : "#read-" + (id || "next");
  e.waitUntil((async () => {
    const open = (await self.clients.matchAll({ type: "window", includeUncontrolled: true })).find((c) => !/welcome|privacy|\/[is]\//.test(new URL(c.url).pathname));
    if (!open) return self.clients.openWindow("./" + hash);
    await open.focus();
    if (kind !== "hello") open.postMessage({ kernelRead: id || "next" });
  })());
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
