// Kernel beta server: a small Cloudflare Worker that lets invited friends use Claude
// without their own API key. Your Anthropic key stays here as a secret and never reaches the app.
//
// Routes
//   POST /v1/claude        { kind, prompt }  header X-Kernel-Invite   -> { text }
//   POST /feedback         { rating, text, ... } invite or account optional -> { ok: true }
//   /v1/share, /v1/idea/<id>, /v1/shared/<code>, /v1/send, /v1/inbox     (sharing: see share.js)
//   /v1/auth/*, /v1/me, /v1/sync                                            (accounts: see accounts.js)
//   POST /v1/move          { data }  -> { code }; GET /v1/move/<code> -> { data }  (move to kernelreads.com)
//   POST /stats            { days: [{ day, counts }], streak, goal, installed } -> { ok: true }   (invite code or signed-in account)
//   GET  /admin/stats      header Authorization: Bearer <ADMIN_TOKEN>  -> daily usage counts
//   GET  /admin/feedback   header Authorization: Bearer <ADMIN_TOKEN>  -> list of feedback
//   GET  /admin/usage      header Authorization: Bearer <ADMIN_TOKEN>  -> today's usage per invite
//
// Settings (wrangler.toml [vars] and secrets)
//   ANTHROPIC_API_KEY  secret   your Anthropic API key
//   ADMIN_TOKEN        secret   any long random string, for the /admin routes
//   INVITE_CODES       var      comma-separated invite codes, e.g. "sam-4k2p,priya-9x7d"
//   DAILY_UNITS        var      units each invite may use per day (default 20)
//   GLOBAL_DAILY_UNITS var      units everyone together may use per day (default 300)
//   ALLOWED_ORIGINS    var      comma-separated sites allowed to call this server
// KV binding: USAGE

import Anthropic from "@anthropic-ai/sdk";
import { generateBrief, serveBrief } from "./brief.js";
import { installPage, profileResponse } from "./install.js";
import { handleDeeper, serveDrops, generateDrops } from "./ideas.js";
import { handleMoveCreate, handleMoveFetch } from "./move.js";
import { handleAccounts, sessionFrom } from "./accounts.js";
import { handleShare } from "./share.js";
import { handleNudge, runNudges } from "./nudge.js";
import { handleHit } from "./hits.js";
import { emailFeedback } from "./feedback.js";
import { resolveCaller, charge, usageFor, sharedKey } from "./access.js";

const MODEL = "claude-opus-5-5";

// What each kind of request may send and receive, and how many units it costs.
const KINDS = {
  suggest:  { units: 1, maxPrompt: 6000,   maxTokens: 6000 },
  extract:  { units: 1, maxPrompt: 24000,  maxTokens: 12000 },
  book:     { units: 2, maxPrompt: 24000,  maxTokens: 16000 },
  chapters: { units: 1, maxPrompt: 6000,   maxTokens: 10000 },
  chapter:  { units: 1, maxPrompt: 90000,  maxTokens: 12000 },
  deep:     { units: 3, maxPrompt: 90000,  maxTokens: 16000 }
};

const today = () => new Date().toISOString().slice(0, 10);

function corsHeaders(req, env) {
  const origin = req.headers.get("Origin") || "";
  const allowed = (env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean);
  return {
    "Access-Control-Allow-Origin": allowed.includes(origin) ? origin : (allowed[0] || ""),
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Kernel-Invite, Authorization",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}

function json(req, env, status, body) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...corsHeaders(req, env) } });
}
const fail = (req, env, status, code, message) => json(req, env, status, { error: { code, message } });

// Invite codes look like "name-x7k2pq": letters/digits, a dash, then at least 3 more characters.
// Parsing tokens this way ignores stray spaces, line breaks or a heading pasted along with the list.
const INVITE_SHAPE = /^[A-Za-z0-9]+-[A-Za-z0-9-]{3,}$/;
function inviteList(env) {
  return (env.INVITE_CODES || "").split(/[\s,;]+/).map(s => s.trim()).filter(s => INVITE_SHAPE.test(s) && s.length <= 40);
}
function validInvite(env, code) {
  if (!code || !INVITE_SHAPE.test(code)) return false;
  return inviteList(env).includes(code);
}


async function handleClaude(req, env) {
  // A signed-in account (Free or Premium) or a beta invite code. See access.js for the limits.
  const caller = await resolveCaller(req, env, validInvite);
  if (!caller) return fail(req, env, 401, req.headers.get("X-Kernel-Invite") ? "invite_invalid" : "signed_out", "Sign in to use this.");
  let body;
  try { body = await req.json(); } catch { return fail(req, env, 400, "bad_request", "Send JSON."); }
  const kind = KINDS[body?.kind] ? body.kind : null;
  const prompt = typeof body?.prompt === "string" ? body.prompt : "";
  if (!kind || !prompt.trim()) return fail(req, env, 400, "bad_request", "Missing kind or prompt.");
  const k = KINDS[kind];
  if (prompt.length > k.maxPrompt) return fail(req, env, 413, "too_long", "That text is too long for the beta.");

  // Someone already asked for exactly this book? Serve it free.
  const shareKey = await sharedKey(kind, prompt);
  if (shareKey) {
    const hit = await env.USAGE.get(shareKey);
    if (hit) return json(req, env, 200, { text: hit, shared: true });
  }

  const usage = await charge(env, caller, kind, k.units);
  if (!usage.ok) return fail(req, env, usage.code === "premium_only" ? 403 : 429, usage.code, usage.message);
  const refundThen = async (resp) => { await usage.refund(); return resp; };

  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
  let res;
  try {
    res = await client.beta.messages.create({
      model: MODEL,
      max_tokens: k.maxTokens,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium" },
      messages: [{ role: "user", content: prompt }]
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) {
      console.error("Anthropic rejected the server's API key", e.status);
      return refundThen(fail(req, env, 502, "server_key", "The beta server's API key isn't working."));
    }
    if (e instanceof Anthropic.RateLimitError) return refundThen(fail(req, env, 429, "rate_limited", "Claude is busy. Try again in a minute."));
    if (e instanceof Anthropic.BadRequestError) {
      const credit = /credit|balance|billing|limit/i.test(String(e.message));
      console.error("Bad request", e.status, String(e.message).slice(0, 300));
      return refundThen(fail(req, env, credit ? 402 : 400, credit ? "beta_busy" : "upstream", credit ? "The beta has used its budget." : "Claude couldn't handle that request."));
    }
    if (e instanceof Anthropic.APIConnectionError) return refundThen(fail(req, env, 502, "network", "Couldn't reach Claude."));
    console.error("Upstream error", e?.status, String(e?.message || e).slice(0, 300));
    return refundThen(fail(req, env, 502, "upstream", "Claude had a problem. Try again."));
  }

  if (res.stop_reason === "refusal") return refundThen(fail(req, env, 200, "refused", "Claude declined this request."));
  const text = res.content.filter(b => b.type === "text").map(b => b.text).join("");
  if (!text.trim()) return refundThen(fail(req, env, 200, "empty_completion", "Nothing came back."));
  if (shareKey) await env.USAGE.put(shareKey, text, { expirationTtl: 60 * 60 * 24 * 365 });
  return json(req, env, 200, { text });
}

async function handleFeedback(req, env, ctx) {
  // Anyone can write in. Notes are kept under the invite code, "acct:<account id>", or "visitor".
  let invite = req.headers.get("X-Kernel-Invite") || "", ipKey = null, sent = 0;
  if (!validInvite(env, invite)) {
    const s = await sessionFrom(req, env);
    invite = s ? `acct:${s.user.id}` : "visitor";
    ipKey = `fbip:${today()}:${req.headers.get("CF-Connecting-IP") || "unknown"}`;
    sent = Number(await env.USAGE.get(ipKey) || 0);
    if (sent >= 10) return fail(req, env, 429, "feedback_limit", "That's a lot of feedback for one day, thank you. Please send more tomorrow.");
  }
  const raw = await req.text();
  if (raw.length > 20000) return fail(req, env, 413, "too_big", "That note is too long.");
  let body;
  try { body = JSON.parse(raw); } catch { return fail(req, env, 400, "bad_request", "Send JSON."); }
  const entry = {
    invite,
    rating: String(body?.rating || "").slice(0, 40),
    text: String(body?.text || "").slice(0, 4000),
    where: String(body?.where || "").slice(0, 40),
    view: String(body?.view || "").slice(0, 60),
    books: Number(body?.books) || 0, read: Number(body?.read) || 0, streak: Number(body?.streak) || 0,
    at: new Date().toISOString()
  };
  if (!entry.text && !entry.rating) return fail(req, env, 400, "bad_request", "Empty feedback.");
  // The random part keeps two notes sent in the same moment apart.
  await env.USAGE.put(`fb:${entry.at}:${crypto.randomUUID().slice(0, 8)}:${invite}`, JSON.stringify(entry), { expirationTtl: 60 * 60 * 24 * 180 });
  if (ipKey) await env.USAGE.put(ipKey, String(sent + 1), { expirationTtl: 60 * 60 * 48 });
  ctx.waitUntil(emailFeedback(env, entry).then(r => console.log("feedback email", r)).catch(e => console.error("feedback email failed", e?.code || "", String(e?.message || e).slice(0, 200))));
  return json(req, env, 200, { ok: true });
}

// Usage counts. Only whitelisted counters (numbers) are kept: no titles, text or names. Stored under the
// invite code, or "acct:<account id>" for people who signed in without one (never the email address).
const STAT_KEYS = ["opens", "newsRead", "newsClicks", "ideaFromNews", "newsOptIn", "newsOptOut", "newsLess", "moreLike", "lessLike", "bookOk", "bookUnknown", "bookRefused", "bookLimit", "bookNoInvite", "bookFailed", "deeper", "rabbitHole", "homeNews", "homeIdeas", "ideasRead", "chapterReads", "readerSessions", "libBookViews", "ownBookViews", "booksFinished", "stashes", "shares", "goalMet", "reviews", "reviewsOk", "badges"];
const isDay = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);

async function handleStats(req, env) {
  let invite = req.headers.get("X-Kernel-Invite") || "";
  if (!validInvite(env, invite)) {
    const s = await sessionFrom(req, env);
    if (!s) return fail(req, env, 401, "signed_out", "Needs an invite code or a signed-in account.");
    invite = `acct:${s.user.id}`;
  }
  let body;
  try { body = await req.json(); } catch { return fail(req, env, 400, "bad_request", "Send JSON."); }
  const days = (Array.isArray(body?.days) ? body.days : []).filter(d => d && isDay(d.day)).slice(0, 14);
  if (!days.length) return json(req, env, 200, { ok: true });
  const meta = {
    streak: Math.max(0, Math.min(10000, Number(body?.streak) || 0)),
    goal: Math.max(0, Math.min(100, Number(body?.goal) || 0)),
    installed: !!body?.installed
  };
  for (const d of days) {
    const key = `s:${d.day}:${invite}`;
    const prev = JSON.parse((await env.USAGE.get(key)) || "{}");
    const counts = { ...(prev.counts || {}) };
    for (const k of STAT_KEYS) {
      const n = Number(d.counts?.[k]);
      if (Number.isFinite(n) && n > 0) counts[k] = Math.min(100000, (counts[k] || 0) + Math.min(1000, Math.floor(n)));
    }
    await env.USAGE.put(key, JSON.stringify({ invite, day: d.day, counts, ...meta, lastSeen: new Date().toISOString() }), { expirationTtl: 60 * 60 * 24 * 120 });
  }
  return json(req, env, 200, { ok: true });
}

function isAdmin(req, env) {
  const auth = req.headers.get("Authorization") || "";
  return !!env.ADMIN_TOKEN && auth === `Bearer ${env.ADMIN_TOKEN}`;
}

async function listByPrefix(env, prefix) {
  const out = [];
  let cursor;
  do {
    const page = await env.USAGE.list({ prefix, cursor });
    for (const k of page.keys) out.push(k.name);
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);
  return out;
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(req, env) });

    if (req.method === "POST" && url.pathname === "/v1/claude") return handleClaude(req, env);
    if (req.method === "GET" && url.pathname === "/v1/usage") {
      const caller = await resolveCaller(req, env, validInvite);
      return caller ? json(req, env, 200, await usageFor(env, caller)) : fail(req, env, 401, "signed_out", "Sign in to see your usage.");
    }
    if (req.method === "POST" && url.pathname === "/feedback") return handleFeedback(req, env, ctx);
    if (req.method === "POST" && url.pathname === "/stats") return handleStats(req, env);

    // Visit totals and daily nudges (see hits.js and nudge.js).
    if (req.method === "POST" && url.pathname === "/v1/hit") return handleHit(req, env, { fail, json });
    if (/^\/v1\/nudge(\/|$)/.test(url.pathname)) return handleNudge(req, env, url, { fail, json });

    // Share links, idea pages' data, and sending ideas to other users' inboxes (see share.js).
    if (url.pathname === "/v1/share" || url.pathname === "/v1/send" || /^\/v1\/(idea|shared|inbox)(\/|$)/.test(url.pathname)) {
      const sh = await handleShare(req, env, url, { fail, json });
      if (sh) return sh;
    }

    // Accounts: email + one-time code sign-in, and sync (see accounts.js).
    const acc = await handleAccounts(req, env, url, { fail, json });
    if (acc) return acc;

    // Move your data from the old address to kernelreads.com (see move.js).
    if (req.method === "POST" && url.pathname === "/v1/move") return handleMoveCreate(req, env, { fail, json });
    const mv = url.pathname.match(/^\/v1\/move\/([A-Za-z0-9-]{1,20})$/);
    if (req.method === "GET" && mv) return handleMoveFetch(req, env, mv[1], { fail, json });

    // iPhone installer (per invite code): a page with steps, and the profile it downloads.
    const inst = url.pathname.match(/^\/install\/([A-Za-z0-9-]{4,40})(\.mobileconfig)?$/);
    if (req.method === "GET" && inst) {
      const ok = validInvite(env, inst[1]);
      if (inst[2]) return ok ? profileResponse(inst[1]) : new Response("Unknown invite code", { status: 404 });
      return installPage(inst[1], ok);
    }

    // Go deeper (explainer, cached for everyone) and weekly idea drops.
    if (req.method === "POST" && url.pathname === "/v1/deeper") return handleDeeper(req, env, { fail, json, validInvite, resolveCaller, charge });
    if (req.method === "GET" && url.pathname === "/v1/drops") return json(req, env, 200, await serveDrops(env, ctx));

    // Public: the cached daily brief (no invite needed; nothing is generated per request).
    if (req.method === "GET" && url.pathname === "/v1/brief") {
      const brief = await serveBrief(env, ctx);
      return brief ? json(req, env, 200, brief) : json(req, env, 200, { status: "preparing", stories: [] });
    }

    if (req.method === "GET" && url.pathname === "/admin/stats") {
      if (!isAdmin(req, env)) return fail(req, env, 401, "unauthorized", "Admin token required.");
      const keys = await listByPrefix(env, "s:");
      const items = (await Promise.all(keys.map(k => env.USAGE.get(k)))).filter(Boolean).map(v => JSON.parse(v));
      items.sort((a, b) => (b.day + b.invite).localeCompare(a.day + a.invite));
      return json(req, env, 200, { count: items.length, items });
    }

    if (req.method === "GET" && url.pathname === "/admin/feedback") {
      if (!isAdmin(req, env)) return fail(req, env, 401, "unauthorized", "Admin token required.");
      const keys = await listByPrefix(env, "fb:");
      const items = (await Promise.all(keys.map(k => env.USAGE.get(k)))).filter(Boolean).map(v => JSON.parse(v));
      items.sort((a, b) => b.at.localeCompare(a.at));
      return json(req, env, 200, { count: items.length, items });
    }
    if (req.method === "GET" && url.pathname === "/admin/usage") {
      if (!isAdmin(req, env)) return fail(req, env, 401, "unauthorized", "Admin token required.");
      const day = today();
      const keys = await listByPrefix(env, `u:${day}:`);
      const perInvite = {};
      for (const k of keys) perInvite[k.split(":").slice(2).join(":")] = Number(await env.USAGE.get(k) || 0);
      return json(req, env, 200, { day, total: Number(await env.USAGE.get(`g:${day}`) || 0), perInvite });
    }

    if (url.pathname === "/" || url.pathname === "/health") return json(req, env, 200, { ok: true, service: "kernel-beta" });
    return fail(req, env, 404, "not_found", "Not found.");
  },

  // Schedules (see [triggers] in wrangler.toml).
  async scheduled(event, env, ctx) {
    if (event.cron === "*/30 * * * *") {
      ctx.waitUntil(runNudges(env, event.scheduledTime).then(r => { if (r.sent || r.gone || r.failed) console.log("nudges", JSON.stringify(r)); })
        .catch(e => console.error("nudges failed", String(e?.message || e))));
      return;
    }
    if (event.cron === "0 20 * * SUN") {
      ctx.waitUntil(generateDrops(env).catch(e => console.error("scheduled drops failed", String(e?.message || e))));
      return;
    }
    ctx.waitUntil(generateBrief(env).catch(e => console.error("scheduled brief failed", String(e?.message || e))));
  }
};
