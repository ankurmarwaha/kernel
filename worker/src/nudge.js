// Daily nudge: one phone or browser notification a day, at the reader's own time (Web Push).
//
//   GET  /v1/nudge/key                          -> the public key browsers subscribe with
//   POST /v1/nudge { sub, time, tz }            -> turn on, or change the time
//   POST /v1/nudge/off { endpoint }             -> turn off (the row is deleted)
//
// The message only says "nudge". The words shown (streak, idea title) are chosen on the device by sw.js,
// so this server never learns what anyone reads.
// The signing key is the secret VAPID_PRIVATE; its public half is the var VAPID_PUBLIC.

const te = new TextEncoder();
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s) => Uint8Array.from(atob(String(s).replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
const join = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };

// Only real push services: this server must never be talked into calling other addresses.
const PUSH_HOSTS = /^(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/;
const SUBJECT = "https://kernelreads.com";
const MAX_SUBS = 5000;
// Cloudflare's free plan allows 50 outgoing requests per run. Anyone left over is picked up by the next two runs.
const PER_RUN = 40;

const jwk = (pub, d) => { const p = unb64u(pub); return { kty: "EC", crv: "P-256", x: b64u(p.slice(1, 33)), y: b64u(p.slice(33, 65)), ...(d ? { d } : {}), ext: true }; };

// RFC 8292: proves to the push service that the message comes from us.
async function vapidHeader(env, endpoint) {
  const key = await crypto.subtle.importKey("jwk", jwk(env.VAPID_PUBLIC, env.VAPID_PRIVATE), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const head = b64u(te.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64u(te.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: SUBJECT })));
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, te.encode(`${head}.${claims}`));
  return `vapid t=${head}.${claims}.${b64u(sig)}, k=${env.VAPID_PUBLIC}`;
}

async function hkdf(salt, ikm, info, length) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8));
}

// RFC 8291 (aes128gcm). `fixed` is only for the test, which checks the example in the RFC.
export async function encrypt(text, p256dh, auth, fixed) {
  const ua = unb64u(p256dh);
  const pair = fixed ? {
    publicKey: await crypto.subtle.importKey("jwk", jwk(fixed.pub), { name: "ECDH", namedCurve: "P-256" }, true, []),
    privateKey: await crypto.subtle.importKey("jwk", jwk(fixed.pub, fixed.priv), { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"])
  } : await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const salt = fixed ? unb64u(fixed.salt) : crypto.getRandomValues(new Uint8Array(16));
  const as = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", ua, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, pair.privateKey, 256));
  const ikm = await hkdf(unb64u(auth), shared, join(te.encode("WebPush: info\0"), ua, as), 32);
  const cek = await hkdf(salt, ikm, te.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, te.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, join(te.encode(text), new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, as.length]), as, body);
}

// Returns the push service's status, or 0 if it couldn't be reached.
async function send(env, sub, message) {
  try {
    const res = await fetch(sub.endpoint, {
      method: "POST", redirect: "manual", signal: AbortSignal.timeout(8000),
      headers: { Authorization: await vapidHeader(env, sub.endpoint), "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "14400", Urgency: "normal" },
      body: await encrypt(JSON.stringify(message), sub.p256dh, sub.auth)
    });
    if (!res.ok) await refused(env, sub, res.status, (await res.text().catch(() => "")).replace(/<[^>]*>|\s+/g, " ").trim().slice(0, 120));
    else await res.body?.cancel();
    return res.status;
  } catch (e) { await refused(env, sub, 0, String(e?.message || e).slice(0, 120)); return 0; }
}
async function refused(env, sub, status, reason) {
  const service = new URL(sub.endpoint).hostname;
  console.error("push refused", service, status, reason);
  await env.DB.prepare("INSERT INTO push_refusals (day, service, status, reason, n) VALUES (?, ?, ?, ?, 1) ON CONFLICT (day, service, status, reason) DO UPDATE SET n = n + 1")
    .bind(new Date().toISOString().slice(0, 10), service, status, reason).run().catch(() => {});
}

// The local day and half-hour slot in a time zone. Throws for an unknown zone.
export function localSlot(ms, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(ms).map(x => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, at: `${p.hour}:${Number(p.minute) < 30 ? "00" : "30"}` };
}
const hourBefore = (at) => { const m = Math.max(0, Number(at.slice(0, 2)) * 60 + Number(at.slice(3)) - 60); return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };

const idOf = async (endpoint) => b64u((await crypto.subtle.digest("SHA-256", te.encode(endpoint))).slice(0, 18));

export async function handleNudge(req, env, url, { fail, json }) {
  if (req.method === "GET" && url.pathname === "/v1/nudge/key") return json(req, env, 200, { key: env.VAPID_PUBLIC });
  if (req.method !== "POST") return fail(req, env, 405, "method", "Not allowed.");
  let body;
  try { body = JSON.parse((await req.text()).slice(0, 4000)); } catch { return fail(req, env, 400, "bad_request", "Send JSON."); }

  if (url.pathname === "/v1/nudge/off") {
    if (typeof body?.endpoint === "string") await env.DB.prepare("DELETE FROM nudges WHERE id = ?").bind(await idOf(body.endpoint)).run();
    return json(req, env, 200, { ok: true });
  }
  if (url.pathname !== "/v1/nudge") return fail(req, env, 404, "not_found", "Not found.");

  const sub = { endpoint: String(body?.sub?.endpoint || ""), p256dh: String(body?.sub?.keys?.p256dh || ""), auth: String(body?.sub?.keys?.auth || "") };
  const at = String(body?.time || ""), tz = String(body?.tz || "").slice(0, 60);
  let host = ""; try { const u = new URL(sub.endpoint); if (u.protocol === "https:" && !u.port && !u.username) host = u.hostname; } catch {}
  let now; try { now = localSlot(Date.now(), tz || "?"); } catch {}
  let keysOk = false; try { keysOk = unb64u(sub.p256dh).length === 65 && unb64u(sub.auth).length === 16; } catch {}
  if (!PUSH_HOSTS.test(host) || sub.endpoint.length > 1500 || !keysOk || !now || !/^([01]\d|2[0-3]):(00|30)$/.test(at)) return fail(req, env, 400, "bad_request", "Couldn't turn on the nudge on this device.");

  const id = await idOf(sub.endpoint);
  const sent = at <= now.at ? now.day : null; // that time has passed today, so start tomorrow
  const known = await env.DB.prepare("SELECT id FROM nudges WHERE id = ?").bind(id).first();
  if (!known) {
    const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM nudges").first();
    if (n >= MAX_SUBS) return fail(req, env, 503, "full", "Daily nudges are full for now. Please try again later.");
    // A welcome notification first: only addresses that really work are saved.
    const status = await send(env, sub, { t: "hello" });
    if (status < 200 || status > 299) return fail(req, env, 502, "push", "Your device's notification service didn't answer. Try again in a minute.");
  }
  await env.DB.prepare(`INSERT INTO nudges (id, endpoint, p256dh, auth, tz, at, sent, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (id) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, tz = excluded.tz, at = excluded.at, sent = excluded.sent`)
    .bind(id, sub.endpoint, sub.p256dh, sub.auth, tz, at, sent, new Date().toISOString().slice(0, 10)).run();
  return json(req, env, 200, { ok: true });
}

// Every half hour: send to everyone whose local time has come (looking back an hour, to catch up after a missed run).
export async function runNudges(env, ms) {
  const zones = (await env.DB.prepare("SELECT DISTINCT tz FROM nudges").all()).results;
  const asks = [];
  for (const { tz } of zones) {
    let s; try { s = localSlot(ms, tz); } catch { continue; }
    asks.push(env.DB.prepare("SELECT id, endpoint, p256dh, auth, ? AS day FROM nudges WHERE tz = ? AND at <= ? AND at >= ? AND (sent IS NULL OR sent <> ?) LIMIT ?")
      .bind(s.day, tz, s.at, hourBefore(s.at), s.day, PER_RUN));
  }
  if (!asks.length) return { sent: 0, gone: 0, failed: 0 };
  const due = (await env.DB.batch(asks)).flatMap(r => r.results).slice(0, PER_RUN);
  const statuses = await Promise.all(due.map(s => send(env, s, { t: "nudge" })));
  const writes = [], tally = { sent: 0, gone: 0, failed: 0 };
  due.forEach((s, i) => {
    const st = statuses[i];
    if (st >= 200 && st < 300) { tally.sent++; writes.push(env.DB.prepare("UPDATE nudges SET sent = ? WHERE id = ?").bind(s.day, s.id)); }
    else if (st === 404 || st === 410) { tally.gone++; writes.push(env.DB.prepare("DELETE FROM nudges WHERE id = ?").bind(s.id)); } // turned off or uninstalled
    else tally.failed++;
  });
  if (writes.length) await env.DB.batch(writes);
  return tally;
}
