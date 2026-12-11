// Who may use Claude through this server, and how much. Everything runs on the owner's API key.
//
// Callers, best first:
//   premium  a signed-in account on the Premium plan: everything, up to PREMIUM_DAILY_UNITS a day
//   invite   a beta invite code: everything, up to DAILY_UNITS a day (as before accounts existed)
//   free     a signed-in account on the Free plan: FREE_BOOKS_PER_MONTH new book summaries,
//            FREE_EXTRACTS_PER_MONTH article extracts, other small requests up to FREE_DAILY_UNITS a day;
//            chapter summaries and deep dives are Premium
// Everyone together is capped at GLOBAL_DAILY_UNITS a day, the safety net for the bill.
// Counts live in the USAGE KV and are approximate (KV is eventually consistent); the Anthropic Console's
// spending limit is the hard stop.

import { sessionFrom } from "./accounts.js";

const PREMIUM_ONLY = new Set(["chapters", "chapter", "deep"]);
const MONTHLY = { book: "FREE_BOOKS_PER_MONTH", extract: "FREE_EXTRACTS_PER_MONTH" };
const DEFAULTS = { FREE_BOOKS_PER_MONTH: 3, FREE_EXTRACTS_PER_MONTH: 5, FREE_DAILY_UNITS: 10, PREMIUM_DAILY_UNITS: 40, DAILY_UNITS: 20, GLOBAL_DAILY_UNITS: 300 };
const num = (env, k) => { const n = Number(env[k]); return Number.isFinite(n) && n >= 0 ? n : DEFAULTS[k]; };
const day = () => new Date().toISOString().slice(0, 10);
const month = () => new Date().toISOString().slice(0, 7);

export async function resolveCaller(req, env, validInvite) {
  const s = await sessionFrom(req, env).catch(() => null);
  if (s && s.user.plan === "premium") return { tier: "premium", who: `acct:${s.user.id}`, email: s.user.email };
  const invite = req.headers.get("X-Kernel-Invite") || "";
  if (invite && validInvite(env, invite)) return { tier: "invite", who: invite };
  if (s) return { tier: "free", who: `acct:${s.user.id}`, email: s.user.email };
  return null;
}

async function bump(env, key, by, ttl) {
  const n = Number(await env.USAGE.get(key) || 0) + by;
  await env.USAGE.put(key, String(Math.max(0, n)), { expirationTtl: ttl });
  return n;
}

// Reserves the request's cost. Returns { ok, code, message, refund() }.
export async function charge(env, caller, kind, units) {
  const d = day(), m = month();
  const dailyKey = `u:${d}:${caller.who}`, allKey = `g:${d}`;
  const dailyLimit = caller.tier === "premium" ? num(env, "PREMIUM_DAILY_UNITS") : caller.tier === "invite" ? num(env, "DAILY_UNITS") : num(env, "FREE_DAILY_UNITS");
  const [usedDay, usedAll] = (await Promise.all([env.USAGE.get(dailyKey), env.USAGE.get(allKey)])).map(v => Number(v || 0));

  let monthKey = null;
  if (caller.tier === "free") {
    if (PREMIUM_ONLY.has(kind)) return { ok: false, code: "premium_only", message: "Chapter summaries and deep dives are part of Premium." };
    if (MONTHLY[kind]) {
      monthKey = `m:${m}:${caller.who}:${kind}`;
      const used = Number(await env.USAGE.get(monthKey) || 0), limit = num(env, MONTHLY[kind]);
      if (used >= limit) return { ok: false, code: kind === "book" ? "free_books_used" : "free_extracts_used", message: `You've used your ${limit} free ${kind === "book" ? "book summaries" : "article extracts"} this month.` };
    }
  }
  // Monthly allowances don't also eat the daily units for free accounts.
  const dayCost = monthKey ? 0 : units;
  if (usedDay + dayCost > dailyLimit) return { ok: false, code: caller.tier === "invite" ? "beta_limit" : "daily_limit", message: "Daily limit reached." };
  if (usedAll + units > num(env, "GLOBAL_DAILY_UNITS")) return { ok: false, code: "beta_busy", message: "Kernel has reached its limit for today." };

  const ttl = 60 * 60 * 48;
  await Promise.all([
    dayCost ? env.USAGE.put(dailyKey, String(usedDay + dayCost), { expirationTtl: ttl }) : null,
    env.USAGE.put(allKey, String(usedAll + units), { expirationTtl: ttl }),
    monthKey ? bump(env, monthKey, 1, 60 * 60 * 24 * 40) : null
  ]);
  // Gives the allowance back if Claude failed, so a failed summary doesn't use one of the free three.
  const refund = async () => {
    try {
      await Promise.all([
        monthKey ? bump(env, monthKey, -1, 60 * 60 * 24 * 40) : null,
        dayCost ? bump(env, dailyKey, -dayCost, ttl) : null,
        bump(env, allKey, -units, ttl)
      ]);
    } catch (e) {}
  };
  return { ok: true, refund };
}

// What a caller has left, for the app to show.
export async function usageFor(env, caller) {
  const d = day(), m = month();
  const usedDay = Number(await env.USAGE.get(`u:${d}:${caller.who}`) || 0);
  const out = { tier: caller.tier, today: { used: usedDay, limit: caller.tier === "premium" ? num(env, "PREMIUM_DAILY_UNITS") : caller.tier === "invite" ? num(env, "DAILY_UNITS") : num(env, "FREE_DAILY_UNITS") } };
  if (caller.tier === "free") {
    const [b, x] = await Promise.all([env.USAGE.get(`m:${m}:${caller.who}:book`), env.USAGE.get(`m:${m}:${caller.who}:extract`)]);
    out.books = { used: Number(b || 0), limit: num(env, "FREE_BOOKS_PER_MONTH") };
    out.extracts = { used: Number(x || 0), limit: num(env, "FREE_EXTRACTS_PER_MONTH") };
    out.premiumOnly = [...PREMIUM_ONLY];
  }
  return out;
}

// Shared answers: a book summary or chapter list someone already asked for is served to the next person
// for free. Prompts that carry a reader's own notes or text are never shared.
const SHAREABLE = new Set(["book", "chapters"]);
async function sha(s) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, "0")).join("");
}
export async function sharedKey(kind, prompt) {
  if (!SHAREABLE.has(kind) || /added their own notes|their own copy|"""/.test(prompt)) return null;
  return `share:${kind}:${await sha(prompt.toLowerCase().replace(/\s+/g, " ").trim())}`;
}
