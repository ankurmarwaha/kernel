// Visit totals for the website and app: how many browsers did each thing on a day. No visitor id, IP address
// or device details are stored. The page itself remembers what it already counted today.
//
//   POST /v1/hit { e, from }   (sent as text/plain by sendBeacon, so there's no preflight)

export const EVENTS = [
  "visit",  // opened the home page
  "swipe",  // moved to a second idea there
  "end",    // reached the last card there
  "start",  // opened the app's reader for the first time
  "read",   // read at least one idea in the app
  "open",   // opened the app
  "back",   // opened the app after reading on an earlier day
  "nudge"   // opened the app from a daily nudge
];
// Where people came from, taken from links like https://kernelreads.com/welcome?from=reddit
export const SOURCES = ["reddit", "whatsapp", "instagram", "tiktok", "youtube", "facebook", "linkedin", "x", "email", "friends", "producthunt", "ad"];

export async function handleHit(req, env, { fail, json }) {
  const allowed = (env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim());
  if (!allowed.includes(req.headers.get("Origin") || "")) return fail(req, env, 403, "origin", "Not allowed.");
  let body;
  try { body = JSON.parse((await req.text()).slice(0, 200)); } catch { return fail(req, env, 400, "bad_request", "Send JSON."); }
  if (!EVENTS.includes(body?.e)) return fail(req, env, 400, "bad_request", "Unknown event.");
  const src = !body.from ? "direct" : SOURCES.includes(body.from) ? body.from : "other";
  await env.DB.prepare("INSERT INTO hits (day, event, src, n) VALUES (?, ?, ?, 1) ON CONFLICT (day, event, src) DO UPDATE SET n = n + 1")
    .bind(new Date().toISOString().slice(0, 10), body.e, src).run();
  return json(req, env, 200, { ok: true });
}
