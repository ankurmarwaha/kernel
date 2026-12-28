// Kernel accounts: sign up and sign in with an email address and a 6-digit code sent by email.
// No passwords and no phone numbers. Signed-in devices keep their reading in sync.
//
//   GET    /v1/auth/status                              -> { open }          (are sign-ins switched on?)
//   POST   /v1/auth/start   { email, name?, weekly? }   -> { ok }            (emails a code; same answer whether or not the email has an account)
//   POST   /v1/auth/verify  { email, code, name?, weekly? } -> { token, user, isNew }
//   POST   /v1/auth/logout                  Bearer      -> { ok }
//   GET    /v1/me                           Bearer      -> { user }
//   PATCH  /v1/me           { name?, weekly? } Bearer   -> { user }
//   DELETE /v1/me                           Bearer      -> { ok }            (deletes the account, synced data and sessions)
//   GET    /v1/sync                         Bearer      -> { updatedAt, data } | { updatedAt: 0, data: null }
//   PUT    /v1/sync         { data, base }  Bearer      -> { updatedAt }     409 { updatedAt, data } if another device saved first
//
// KV binding ACCOUNTS. Keys:
//   user:<email>  { id, email, name, weekly, createdAt, sessions: [hash], plan?, planNote?, planSince? }
//   uid:<id>      <email>
//   sess:<hash>   { uid, at }                 (hash = SHA-256 of the token; the token itself is never stored)
//   data:<id>     { updatedAt, data }         (data = the app's saved state as a JSON string)
//   otp:<email>   { hash, tries, exp }        (10 minutes, 5 tries)
//   rl:...        rate-limit counters
// Settings: ACCOUNTS_OPEN = "1" switches sign-ins on.
//           MAIL_FROM, e.g. "hello@kernelreads.com".
// Email: Resend (free plan: 3,000 a month, 100 a day) with the secret RESEND_API_KEY and kernelreads.com
//        verified in Resend. A Cloudflare Email Service binding named EMAIL also works if one is added later.

const CODE_MINUTES = 10;
const MAX_TRIES = 5;
const SESSION_DAYS = 180;
const MAX_SESSIONS = 20;
const MAX_DATA = 3 * 1024 * 1024;
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const enc = new TextEncoder();
async function sha256(s) {
  const buf = await crypto.subtle.digest("SHA-256", enc.encode(s));
  return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, "0")).join("");
}
const randomHex = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => b.toString(16).padStart(2, "0")).join("");
function sixDigits() {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1000000;
  return String(n).padStart(6, "0");
}
const normEmail = (e) => String(e || "").trim().toLowerCase();
const cleanName = (n) => String(n || "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 40);
// plan: "free" or "premium". Set by set-plan.mjs (and later by payments). planNote says why, e.g. "Owner".
const publicUser = (u) => ({ email: u.email, name: u.name || "", weekly: !!u.weekly, createdAt: u.createdAt, plan: u.plan === "premium" ? "premium" : "free", planNote: u.planNote || "" });
const canSend = (env) => !!(env.RESEND_API_KEY || env.EMAIL);
const isOpen = (env) => env.ACCOUNTS_OPEN === "1" && canSend(env);

// Sends one email. Throws { code } on failure; code "daily_limit" when the provider's quota is used up.
export async function sendMail(env, { to, subject, text, html }) {
  const from = env.MAIL_FROM || "hello@kernelreads.com";
  if (env.RESEND_API_KEY) {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Authorization": `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: `Kernel <${from}>`, to: [to], subject, text, html })
    });
    if (r.ok) return;
    const j = await r.json().catch(() => ({}));
    const name = j?.name || j?.error?.name || "";
    throw { code: r.status === 429 && /quota/.test(name) ? "daily_limit" : (name || `resend_${r.status}`), message: j?.message || "" };
  }
  if (env.EMAIL) {
    try { await env.EMAIL.send({ to, from: { email: from, name: "Kernel" }, subject, text, html }); return; }
    catch (e) { throw { code: e?.code === "E_DAILY_LIMIT_EXCEEDED" ? "daily_limit" : (e?.code || "send_failed"), message: String(e?.message || e) }; }
  }
  throw { code: "no_email_service" };
}

async function bump(env, key, ttl) {
  const n = Number(await env.ACCOUNTS.get(key) || 0) + 1;
  await env.ACCOUNTS.put(key, String(n), { expirationTtl: ttl });
  return n;
}

async function readJson(req) {
  const text = await req.text();
  if (text.length > MAX_DATA + 4096) throw { status: 413, code: "too_big", message: "That's too much data to save." };
  try { return JSON.parse(text || "{}"); } catch (e) { throw { status: 400, code: "bad_request", message: "Send JSON." }; }
}

function codeEmail(code) {
  const text = `Your Kernel code is ${code}\n\nEnter it in Kernel to sign in. It works for ${CODE_MINUTES} minutes.\n\nIf you didn't ask for this code, you can ignore this email. Nobody can sign in without it.\n\nKernel · https://kernelreads.com`;
  const html = `<!doctype html><html><body style="margin:0;background:#f3f4f7;font-family:Segoe UI,Helvetica,Arial,sans-serif;color:#18223a">
<div style="max-width:480px;margin:0 auto;padding:32px 20px">
<p style="font-size:22px;font-weight:800;margin:0 0 24px">Kernel</p>
<div style="background:#ffffff;border-radius:16px;padding:28px">
<p style="margin:0 0 12px;font-size:17px">Your sign-in code is</p>
<p style="margin:0 0 16px;font-size:36px;font-weight:700;letter-spacing:8px;font-family:Consolas,Menlo,monospace">${code}</p>
<p style="margin:0;color:#5d6680;font-size:15px;line-height:1.5">Enter it in Kernel to sign in. It works for ${CODE_MINUTES} minutes. If you didn't ask for this code, you can ignore this email. Nobody can sign in without it.</p>
</div>
<p style="color:#5d6680;font-size:13px;margin:20px 0 0">Kernel · <a href="https://kernelreads.com" style="color:#2b47c9">kernelreads.com</a></p>
</div></body></html>`;
  return { subject: `${code} is your Kernel code`, text, html };
}

export async function sessionFrom(req, env) {
  const m = (req.headers.get("Authorization") || "").match(/^Bearer ([a-f0-9]{64})$/);
  if (!m) return null;
  const hash = await sha256(m[1]);
  const sess = await env.ACCOUNTS.get(`sess:${hash}`, "json");
  if (!sess) return null;
  const email = await env.ACCOUNTS.get(`uid:${sess.uid}`);
  const user = email ? await env.ACCOUNTS.get(`user:${email}`, "json") : null;
  return user ? { hash, user } : null;
}

async function startSignIn(req, env, h) {
  if (!isOpen(env)) return h.fail(req, env, 503, "accounts_closed", "Accounts are coming soon.");
  const body = await readJson(req);
  const email = normEmail(body.email);
  if (!EMAIL_SHAPE.test(email) || email.length > 254) return h.fail(req, env, 400, "bad_email", "That doesn't look like an email address.");

  const ip = req.headers.get("CF-Connecting-IP") || "unknown";
  const hour = new Date().toISOString().slice(0, 13);
  if (await bump(env, `rl:mail:${email}:${hour}`, 7200) > 5) return h.fail(req, env, 429, "too_many_codes", "Too many codes for this email. Try again in an hour.");
  if (await bump(env, `rl:ip:${ip}:${hour.slice(0, 10)}`, 172800) > 30) return h.fail(req, env, 429, "too_many_codes", "Too many codes from this network today. Try again tomorrow.");

  const code = sixDigits();
  await env.ACCOUNTS.put(`otp:${email}`, JSON.stringify({ hash: await sha256(`${email}:${code}`), tries: 0, exp: Date.now() + CODE_MINUTES * 60000 }), { expirationTtl: CODE_MINUTES * 60 + 60 });
  const msg = codeEmail(code);
  try {
    await sendMail(env, { to: email, ...msg });
  } catch (e) {
    console.error("code email failed", e?.code, e?.message);
    await env.ACCOUNTS.delete(`otp:${email}`);
    if (e?.code === "daily_limit") return h.fail(req, env, 503, "email_busy", "We've sent all the sign-in emails we can today. Please try again tomorrow.");
    return h.fail(req, env, 502, "email_failed", "We couldn't send the email just now. Try again in a minute.");
  }
  return h.json(req, env, 200, { ok: true });
}

async function verifySignIn(req, env, h) {
  const body = await readJson(req);
  const email = normEmail(body.email);
  const code = String(body.code || "").replace(/\D/g, "");
  const key = `otp:${email}`;
  const otp = await env.ACCOUNTS.get(key, "json");
  if (!otp || otp.exp < Date.now()) return h.fail(req, env, 400, "code_expired", "That code has expired. Ask for a new one.");
  if (code.length !== 6 || await sha256(`${email}:${code}`) !== otp.hash) {
    otp.tries += 1;
    if (otp.tries >= MAX_TRIES) await env.ACCOUNTS.delete(key);
    else await env.ACCOUNTS.put(key, JSON.stringify(otp), { expirationTtl: Math.max(60, Math.ceil((otp.exp - Date.now()) / 1000) + 60) });
    return h.fail(req, env, 400, otp.tries >= MAX_TRIES ? "code_expired" : "code_wrong",
      otp.tries >= MAX_TRIES ? "Too many tries. Ask for a new code." : "That code isn't right. Check the email and try again.");
  }
  await env.ACCOUNTS.delete(key);

  let user = await env.ACCOUNTS.get(`user:${email}`, "json");
  const isNew = !user;
  if (isNew) {
    user = { id: randomHex(12), email, name: cleanName(body.name), weekly: !!body.weekly, createdAt: new Date().toISOString(), sessions: [] };
    await env.ACCOUNTS.put(`uid:${user.id}`, email);
  }
  const token = randomHex(32), hash = await sha256(token);
  await env.ACCOUNTS.put(`sess:${hash}`, JSON.stringify({ uid: user.id, at: new Date().toISOString() }), { expirationTtl: SESSION_DAYS * 86400 });
  user.sessions = [...(user.sessions || []), hash];
  while (user.sessions.length > MAX_SESSIONS) await env.ACCOUNTS.delete(`sess:${user.sessions.shift()}`);
  await env.ACCOUNTS.put(`user:${email}`, JSON.stringify(user));
  return h.json(req, env, 200, { token, user: publicUser(user), isNew });
}

// Usage counts ("s:") and feedback ("fb:") linked to this account (see index.js).
async function deleteLinked(env, id, prefix) {
  let cursor;
  do {
    const page = await env.USAGE.list({ prefix, cursor });
    await Promise.all(page.keys.filter(k => k.name.endsWith(`:acct:${id}`)).map(k => env.USAGE.delete(k.name)));
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);
}

async function deleteAccount(env, user) {
  await Promise.all([
    deleteLinked(env, user.id, "s:"),
    deleteLinked(env, user.id, "fb:"),
    ...(user.sessions || []).map(s => env.ACCOUNTS.delete(`sess:${s}`)),
    env.ACCOUNTS.delete(`data:${user.id}`),
    env.ACCOUNTS.delete(`inbox:${user.email}`),
    env.ACCOUNTS.delete(`uid:${user.id}`),
    env.ACCOUNTS.delete(`user:${user.email}`)
  ]);
}

// Returns a Response for account routes, or null if the path isn't one of them.
export async function handleAccounts(req, env, url, h) {
  const p = url.pathname, m = req.method;
  if (!p.startsWith("/v1/auth/") && p !== "/v1/me" && p !== "/v1/sync") return null;
  try {
    if (m === "GET" && p === "/v1/auth/status") return h.json(req, env, 200, { open: isOpen(env) });
    if (m === "POST" && p === "/v1/auth/start") return await startSignIn(req, env, h);
    if (m === "POST" && p === "/v1/auth/verify") return await verifySignIn(req, env, h);

    const s = await sessionFrom(req, env);
    if (!s) return h.fail(req, env, 401, "signed_out", "Please sign in again.");
    const { user } = s;

    if (m === "POST" && p === "/v1/auth/logout") {
      user.sessions = (user.sessions || []).filter(x => x !== s.hash);
      await Promise.all([env.ACCOUNTS.delete(`sess:${s.hash}`), env.ACCOUNTS.put(`user:${user.email}`, JSON.stringify(user))]);
      return h.json(req, env, 200, { ok: true });
    }
    if (m === "GET" && p === "/v1/me") return h.json(req, env, 200, { user: publicUser(user) });
    if (m === "PATCH" && p === "/v1/me") {
      const body = await readJson(req);
      if ("name" in body) user.name = cleanName(body.name);
      if ("weekly" in body) user.weekly = !!body.weekly;
      await env.ACCOUNTS.put(`user:${user.email}`, JSON.stringify(user));
      return h.json(req, env, 200, { user: publicUser(user) });
    }
    if (m === "DELETE" && p === "/v1/me") { await deleteAccount(env, user); return h.json(req, env, 200, { ok: true }); }

    if (m === "GET" && p === "/v1/sync") {
      const saved = await env.ACCOUNTS.get(`data:${user.id}`, "json");
      return h.json(req, env, 200, saved || { updatedAt: 0, data: null });
    }
    if (m === "PUT" && p === "/v1/sync") {
      const body = await readJson(req);
      if (typeof body.data !== "string" || body.data.length > MAX_DATA) return h.fail(req, env, 413, "too_big", "That's too much data to save.");
      try { const d = JSON.parse(body.data); if (!d || typeof d !== "object" || Array.isArray(d)) throw 0; } catch (e) { return h.fail(req, env, 400, "bad_request", "That isn't Kernel data."); }
      const saved = await env.ACCOUNTS.get(`data:${user.id}`, "json");
      if (saved && Number(body.base) !== saved.updatedAt) return h.json(req, env, 409, saved);
      const updatedAt = Math.max(Date.now(), (saved?.updatedAt || 0) + 1);
      await env.ACCOUNTS.put(`data:${user.id}`, JSON.stringify({ updatedAt, data: body.data }));
      return h.json(req, env, 200, { updatedAt });
    }
    return h.fail(req, env, 404, "not_found", "Not found.");
  } catch (e) {
    if (e?.status) return h.fail(req, env, e.status, e.code, e.message);
    console.error("accounts error", String(e?.message || e));
    return h.fail(req, env, 500, "server_error", "Something went wrong. Try again.");
  }
}
