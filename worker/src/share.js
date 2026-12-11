// Sharing ideas: links anyone can open, and sending an idea to another Kernel user's inbox.
//
//   POST   /v1/share        { id, title, body, topic, sub, source, url, kind }  -> { url }
//          Library, weekly and news ideas get a stable link (kernelreads.com/i/<id>) and nothing is stored.
//          Anything else (a person's own idea or book) is saved as a snapshot: kernelreads.com/s/<code>.
//   GET    /v1/idea/<id>    a public idea                                      -> { idea }
//   GET    /v1/shared/<code> a snapshot                                        -> { idea }
//   POST   /v1/send         { to, note, idea }  Bearer                         -> { ok }
//          Puts the idea in the inbox of whoever signs in with that email (now or later).
//   GET    /v1/inbox                            Bearer                         -> { items }
//   POST   /v1/inbox/read   { ids?: [mid] }     Bearer                         -> { ok }   (no ids: all)
//   DELETE /v1/inbox/<mid>                      Bearer                         -> { ok }
//
// KV (USAGE): shr:<code> snapshot (1 year), shrh:<sha> -> code (same idea, same link), rl:share:* counters.
// KV (ACCOUNTS): inbox:<email> [items], newest first, at most 100.

import { findIdea } from "./ideas.js";
import { sessionFrom } from "./accounts.js";

export const SITE = "https://kernelreads.com";
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const clean = (v, n) => typeof v === "string" ? v.replace(/[\u0000-\u0008\u000b-\u001f]/g, "").replace(/\s+/g, " ").trim().slice(0, n) : "";
const code8 = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), b => ALPHABET[b % ALPHABET.length]).join("");
async function sha(s) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, "0")).join("");
}
async function bump(env, key, ttl) {
  const n = Number(await env.USAGE.get(key) || 0) + 1;
  await env.USAGE.put(key, String(n), { expirationTtl: ttl });
  return n;
}
const publicIdea = (x) => ({ id: x.id, kind: x.kind === "news" ? "news" : "idea", title: x.title, body: x.body, topic: x.topic || "", sub: x.sub || "", source: x.source || "", url: x.url || "", from: x.from || "" });
function snapshotFrom(body) {
  const idea = { title: clean(body?.title, 160), body: clean(body?.body, 1500), topic: clean(body?.topic, 60), sub: clean(body?.sub, 60), source: clean(body?.source, 160),
    kind: body?.kind === "news" ? "news" : "idea", url: /^https:\/\//.test(body?.url || "") ? clean(body.url, 400) : "" };
  return idea.title && idea.body ? idea : null;
}

// Returns { url, ref } for an idea: a public id, or a stored snapshot.
async function linkFor(env, body, from) {
  const id = typeof body?.id === "string" ? body.id.slice(0, 80) : "";
  if (id && await findIdea(env, id)) return { url: `${SITE}/i/${encodeURIComponent(id)}`, ref: { id } };
  const idea = snapshotFrom(body);
  if (!idea) return null;
  const h = await sha(JSON.stringify([idea.title, idea.body, idea.source]));
  let code = await env.USAGE.get(`shrh:${h}`);
  if (!code) {
    code = code8();
    await Promise.all([
      env.USAGE.put(`shr:${code}`, JSON.stringify({ ...idea, from: clean(from, 40), at: new Date().toISOString() }), { expirationTtl: 60 * 60 * 24 * 365 }),
      env.USAGE.put(`shrh:${h}`, code, { expirationTtl: 60 * 60 * 24 * 365 })
    ]);
  }
  return { url: `${SITE}/s/${code}`, ref: { code } };
}

async function readJson(req) {
  const t = await req.text();
  if (t.length > 20000) throw { status: 413, code: "too_big", message: "Too much text." };
  try { return JSON.parse(t || "{}"); } catch (e) { throw { status: 400, code: "bad_request", message: "Send JSON." }; }
}

export async function handleShare(req, env, url, h) {
  const p = url.pathname, m = req.method;
  try {
    if (m === "POST" && p === "/v1/share") {
      const ip = req.headers.get("CF-Connecting-IP") || "unknown";
      if (await bump(env, `rl:share:${ip}:${new Date().toISOString().slice(0, 10)}`, 172800) > 60) return h.fail(req, env, 429, "too_many", "Too many links today. Try again tomorrow.");
      const s = await sessionFrom(req, env).catch(() => null);
      const link = await linkFor(env, await readJson(req), s?.user?.name || "");
      return link ? h.json(req, env, 200, { url: link.url }) : h.fail(req, env, 400, "bad_request", "Missing idea text.");
    }
    let mm = p.match(/^\/v1\/idea\/([A-Za-z0-9._-]{1,80})$/);
    if (m === "GET" && mm) {
      const x = await findIdea(env, mm[1]);
      return x ? h.json(req, env, 200, { idea: publicIdea(x) }) : h.fail(req, env, 404, "not_found", "That idea isn't available any more.");
    }
    mm = p.match(/^\/v1\/shared\/([a-z0-9]{8})$/);
    if (m === "GET" && mm) {
      const x = await env.USAGE.get(`shr:${mm[1]}`, "json");
      return x ? h.json(req, env, 200, { idea: publicIdea({ ...x, id: `shared-${mm[1]}` }) }) : h.fail(req, env, 404, "not_found", "That link has expired.");
    }

    if (!(p === "/v1/send" || p.startsWith("/v1/inbox"))) return null;
    const s = await sessionFrom(req, env).catch(() => null);
    if (!s) return h.fail(req, env, 401, "signed_out", "Sign in to send and receive ideas.");
    const me = s.user;
    const inboxKey = `inbox:${me.email}`;

    if (m === "POST" && p === "/v1/send") {
      const body = await readJson(req);
      const to = String(body.to || "").trim().toLowerCase();
      if (!EMAIL_SHAPE.test(to) || to.length > 254) return h.fail(req, env, 400, "bad_email", "That doesn't look like an email address.");
      if (to === me.email) return h.fail(req, env, 400, "self", "That's your own email.");
      if (await bump(env, `rl:send:${me.id}:${new Date().toISOString().slice(0, 10)}`, 172800) > 30) return h.fail(req, env, 429, "too_many", "You've sent a lot today. Try again tomorrow.");
      const link = await linkFor(env, body.idea || {}, me.name || "");
      if (!link) return h.fail(req, env, 400, "bad_request", "Missing idea.");
      const idea = link.ref.id ? publicIdea(await findIdea(env, link.ref.id)) : snapshotFrom(body.idea);
      const item = { mid: code8(), at: new Date().toISOString(), read: false, note: clean(body.note, 280),
        from: { name: me.name || "", email: me.email }, link: link.url, ref: link.ref, idea: { ...publicIdea({ ...idea, id: link.ref.id || `shared-${link.ref.code}` }) } };
      const key = `inbox:${to}`;
      const list = (await env.ACCOUNTS.get(key, "json")) || [];
      list.unshift(item);
      await env.ACCOUNTS.put(key, JSON.stringify(list.slice(0, 100)));
      return h.json(req, env, 200, { ok: true, url: link.url });
    }
    if (m === "GET" && p === "/v1/inbox") return h.json(req, env, 200, { items: (await env.ACCOUNTS.get(inboxKey, "json")) || [] });
    if (m === "POST" && p === "/v1/inbox/read") {
      const body = await readJson(req);
      const ids = Array.isArray(body.ids) ? new Set(body.ids.map(String)) : null;
      const list = (await env.ACCOUNTS.get(inboxKey, "json")) || [];
      list.forEach(x => { if (!ids || ids.has(x.mid)) x.read = true; });
      await env.ACCOUNTS.put(inboxKey, JSON.stringify(list));
      return h.json(req, env, 200, { ok: true });
    }
    mm = p.match(/^\/v1\/inbox\/([a-z0-9]{8})$/);
    if (m === "DELETE" && mm) {
      const list = ((await env.ACCOUNTS.get(inboxKey, "json")) || []).filter(x => x.mid !== mm[1]);
      await env.ACCOUNTS.put(inboxKey, JSON.stringify(list));
      return h.json(req, env, 200, { ok: true });
    }
    return h.fail(req, env, 404, "not_found", "Not found.");
  } catch (e) {
    if (e?.status) return h.fail(req, env, e.status, e.code, e.message);
    console.error("share error", String(e?.message || e));
    return h.fail(req, env, 500, "server_error", "Something went wrong. Try again.");
  }
}

// When an account is deleted, its inbox goes too.
export async function deleteInbox(env, email) { await env.ACCOUNTS.delete(`inbox:${email}`); }
