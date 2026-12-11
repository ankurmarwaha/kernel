// Ideas on the server: "Go deeper" explainers and weekly idea drops.
//
//   POST /v1/deeper { id, title?, body?, topic?, sub?, source? }  -> a 2-minute explainer, cached for everyone
//     - library ideas (lib-…), sample ideas (s…), weekly ideas (w…) and news (news-…) use the server's own copy,
//       so anyone can request them and each is written only once
//     - a person's own ideas or summaries need an invite code and cost 1 unit
//   GET  /v1/drops  -> the last 8 weeks of new ideas (written every Monday morning, Sydney time)

import Anthropic from "@anthropic-ai/sdk";
import investing from "../../library/investing.json";
import brainHabits from "../../library/brain-habits.json";
import timeManagement from "../../library/time-management.json";
import selfHelp from "../../library/self-help.json";
import samples from "../../library/samples.json";

const MODEL = "claude-opus-5-5";

// Keep in step with SUBTOPICS in app.js.
export const SUBTOPICS = {
  "Investing & Money": ["Investing basics", "Markets & economy", "Personal finance", "Money mindset", "Property & retirement"],
  "Self-help": ["Mindset", "Purpose & meaning", "Resilience", "Personal effectiveness"],
  "Time management": ["Productivity", "Focus & deep work", "Planning & systems", "Priorities & saying no"],
  "Brain & Habits": ["Habits", "Neuroscience & rewiring", "Willpower & motivation", "Attention"],
  "Psychology": ["Decision-making", "Biases", "Persuasion", "Emotions & happiness"],
  "Health": ["Fitness", "Nutrition & hydration", "Sleep", "Mental health"],
  "Communication": ["Conversations", "Writing & clarity", "Listening", "Feedback"],
  "Leadership": ["Leading teams", "Ownership", "Delegation", "Culture & trust"],
  "Learning": ["Study methods", "Memory", "Skill building"],
  "Creativity": ["Idea generation", "Creative process"]
};

const BOOKS = [...investing, ...brainHabits, ...timeManagement, ...selfHelp];
const LIB_IDEAS = new Map(BOOKS.flatMap(b => (b.ideas || []).map((x, i) => [`${b.id}-${i}`,
  { id: `${b.id}-${i}`, topic: b.category, sub: x.sub || null, title: x.title, body: x.body, source: `${b.title} by ${b.author}` }])));
const SAMPLE_IDEAS = new Map(samples.map(s => [s.id, s]));

const clean = (v, n) => typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "";
function parseJson(text) {
  try { return JSON.parse(text); } catch {}
  for (const [o, c] of [["{", "}"], ["[", "]"]]) {
    const a = text.indexOf(o), b = text.lastIndexOf(c);
    if (a >= 0 && b > a) { try { return JSON.parse(text.slice(a, b + 1)); } catch {} }
  }
  return null;
}
async function ask(env, prompt, maxTokens) {
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
  const res = await client.beta.messages.create({
    model: MODEL, max_tokens: maxTokens,
    betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
    output_config: { effort: "medium" },
    messages: [{ role: "user", content: prompt }]
  });
  if (res.stop_reason === "refusal") throw Object.assign(new Error("refused"), { code: "refused" });
  return parseJson(res.content.filter(b => b.type === "text").map(b => b.text).join(""));
}
async function sha(text) {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return [...h.slice(0, 12)].map(b => b.toString(16).padStart(2, "0")).join("");
}

// ---------- weekly drops ----------
async function dropIdeas(env, weeks = 8) {
  const index = JSON.parse((await env.USAGE.get("drops:index")) || "[]").slice(0, weeks);
  const lists = await Promise.all(index.map(d => env.USAGE.get(`drops:${d}`)));
  return lists.filter(Boolean).flatMap(v => JSON.parse(v).ideas || []);
}

export async function generateDrops(env) {
  const date = new Date().toISOString().slice(0, 10);
  const stamp = date.replace(/-/g, "");
  const previous = await dropIdeas(env, 12);
  const known = [...LIB_IDEAS.values(), ...SAMPLE_IDEAS.values(), ...previous];
  const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9 ]/g, "").trim();
  const seen = new Set(known.map(x => norm(x.title)));

  const one = async (topic) => {
    const subs = SUBTOPICS[topic];
    const have = known.filter(x => x.topic === topic).map(x => `- ${x.title}`).join("\n");
    const prompt = `You write short "ideas" for a microlearning app: each is a 30-second read that teaches one useful, well-established idea.
Topic: ${topic}. Write 7 NEW ideas spread across these subtopics: ${subs.join(", ")}.
Each idea must be grounded in a well-known concept, a solid body of research, or a real, well-known book. Do not invent statistics, studies, quotes or books.
Do not repeat or closely overlap these existing ideas:
${have || "(none yet)"}

For each idea give:
- "title": a claim, not a label, at most 10 words
- "body": 45-75 words in plain language, with one concrete example or a way to apply it
- "sub": exactly one of the subtopics listed above
- "basis": the concept, field or book it draws on, at most 8 words (e.g. "Concept: Sunk cost fallacy" or "Book: Thinking, Fast and Slow")

Reply with only a JSON array of 7 objects.`;
    const out = await ask(env, prompt, 6000);
    return (Array.isArray(out) ? out : []).filter(x => x && typeof x.title === "string" && typeof x.body === "string").map(x => ({
      topic, sub: subs.includes(x.sub) ? x.sub : null, title: clean(x.title, 140), body: clean(x.body, 700), basis: clean(x.basis, 80)
    }));
  };

  const topics = Object.keys(SUBTOPICS);
  const results = [];
  for (let i = 0; i < topics.length; i += 5) {
    const batch = await Promise.allSettled(topics.slice(i, i + 5).map(one));
    for (const r of batch) if (r.status === "fulfilled") results.push(...r.value);
      else console.error("drop topic failed", String(r.reason?.message || r.reason));
  }
  const ideas = [];
  for (const x of results) {
    const k = norm(x.title);
    if (!x.title || !x.body || seen.has(k)) continue;
    seen.add(k);
    ideas.push({ id: `w${stamp}-${ideas.length + 1}`, topic: x.topic, sub: x.sub, title: x.title, body: x.body,
      source: x.basis ? `New this week · ${x.basis.replace(/^(Concept|Book):\s*/i, "")}` : "New this week", week: date });
  }
  if (ideas.length < 10) throw new Error(`Only ${ideas.length} weekly ideas were written`);
  await env.USAGE.put(`drops:${date}`, JSON.stringify({ date, ideas }));
  const index = JSON.parse((await env.USAGE.get("drops:index")) || "[]").filter(d => d !== date);
  await env.USAGE.put("drops:index", JSON.stringify([date, ...index].slice(0, 26)));
  return ideas.length;
}

// Serve the last 8 weeks. If there's no drop in the last 8 days (a missed schedule, or the very first time),
// write one now, at most once every 6 hours.
export async function serveDrops(env, ctx) {
  const index = JSON.parse((await env.USAGE.get("drops:index")) || "[]");
  const latest = index[0];
  const stale = !latest || (Date.now() - Date.parse(latest)) > 8 * 864e5;
  if (stale && !(await env.USAGE.get("drops:lock"))) {
    await env.USAGE.put("drops:lock", "1", { expirationTtl: 6 * 60 * 60 });
    try { await generateDrops(env); } catch (e) { console.error("drops failed", String(e?.message || e)); }
  }
  return { ideas: await dropIdeas(env, 8) };
}

// ---------- go deeper ----------
export async function findIdea(env, id) {
  if (LIB_IDEAS.has(id)) return { ...LIB_IDEAS.get(id), kind: "idea", shared: true };
  if (SAMPLE_IDEAS.has(id)) return { ...SAMPLE_IDEAS.get(id), kind: "idea", shared: true };
  if (/^w\d{8}-\d+$/.test(id)) {
    const d = id.slice(1, 9);
    const v = await env.USAGE.get(`drops:${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`);
    const hit = v && (JSON.parse(v).ideas || []).find(x => x.id === id);
    return hit ? { ...hit, kind: "idea", shared: true } : null;
  }
  if (/^news-/.test(id)) {
    const v = await env.USAGE.get("brief:latest");
    const b = v && JSON.parse(v);
    const s = b && (b.stories || []).find(x => `news-${b.id}-${x.id}` === id);
    return s ? { id, kind: "news", shared: true, topic: s.section, title: s.headline, body: s.summary, source: s.source } : null;
  }
  return null;
}

function deeperPrompt(it) {
  if (it.kind === "news") return `A reader just read this 30-second news summary in a reading app and tapped "Go deeper".
Section: ${it.topic}. Source: ${it.source}.
Headline: ${it.title}
Summary: ${it.body}

Give them the BACKGROUND they need to understand it. Use only general, well-established background knowledge (what the people, places, institutions or ideas involved are, and the longer history). Do NOT add any new facts, numbers or claims about this specific event beyond the summary. Be neutral.
Reply with only JSON:
{"background": "<100-150 words>", "keyTerms": [{"term": "...", "meaning": "<at most 20 words>"}], "whyItMatters": "<40-70 words>", "question": "<one question to think about>"}
Give 2 to 4 key terms. Write in plain language.`;
  return `A reader just read this 30-second idea in a reading app and tapped "Go deeper". Explain it in more depth: about a 2-minute read.
Topic: ${it.topic}${it.sub ? ` › ${it.sub}` : ""}${it.source ? `. Source: ${it.source}` : ""}.
Idea: ${it.title}
Card text: ${it.body}

Reply with only JSON:
{"why": "<80-120 words: why this works, the reasoning or research behind it>", "example": "<60-100 words: one concrete, realistic scenario>", "apply": ["<3 short, specific steps to put it into practice>"], "mistakes": ["<2 or 3 common mistakes or misreadings>"], "question": "<one reflective question>"}
Write in your own words and plain language. Stay faithful to the source's argument if there is one. Do not invent statistics, studies or quotes.`;
}

function shapeDeeper(kind, out) {
  if (!out) return null;
  if (kind === "news") {
    const d = { kind, background: clean(out.background, 1500), whyItMatters: clean(out.whyItMatters, 700), question: clean(out.question, 300),
      keyTerms: (Array.isArray(out.keyTerms) ? out.keyTerms : []).filter(t => t && t.term).slice(0, 5).map(t => ({ term: clean(t.term, 60), meaning: clean(t.meaning, 200) })) };
    return d.background ? d : null;
  }
  const list = (v, n, m) => (Array.isArray(v) ? v : []).filter(x => typeof x === "string" && x.trim()).slice(0, n).map(x => clean(x, m));
  const d = { kind, why: clean(out.why, 1200), example: clean(out.example, 900), apply: list(out.apply, 4, 240), mistakes: list(out.mistakes, 3, 240), question: clean(out.question, 300) };
  return d.why ? d : null;
}

export async function handleDeeper(req, env, h) {
  let body;
  try { body = await req.json(); } catch { return h.fail(req, env, 400, "bad_request", "Send JSON."); }
  const id = typeof body?.id === "string" ? body.id.slice(0, 80) : "";
  let item = id ? await findIdea(env, id) : null;
  let key;
  if (item) key = `deep:${id}`;
  else {
    // A person's own idea or summary: needs an account or invite code, costs 1 unit, cached by its text.
    const caller = await h.resolveCaller(req, env, h.validInvite);
    if (!caller) return h.fail(req, env, 401, req.headers.get("X-Kernel-Invite") ? "invite_invalid" : "signed_out", "Sign in to go deeper on your own ideas.");
    const title = clean(body?.title, 160), text = clean(body?.body, 2500);
    if (!title || !text) return h.fail(req, env, 400, "bad_request", "Missing idea text.");
    item = { kind: "idea", topic: clean(body?.topic, 60) || "General", sub: clean(body?.sub, 60) || null, title, body: text, source: clean(body?.source, 160) };
    key = `deep:own:${await sha(item.title + "\n" + item.body)}`;
    const cached = await env.USAGE.get(key);
    if (cached) return h.json(req, env, 200, JSON.parse(cached));
    const usage = await h.charge(env, caller, "deeper", 1);
    if (!usage.ok) return h.fail(req, env, 429, usage.code, usage.message);
  }
  const cached = await env.USAGE.get(key);
  if (cached) return h.json(req, env, 200, JSON.parse(cached));
  let deep;
  try { deep = shapeDeeper(item.kind, await ask(env, deeperPrompt(item), 3000)); }
  catch (e) {
    if (e?.code === "refused") return h.fail(req, env, 200, "refused", "Claude declined this one.");
    console.error("deeper failed", String(e?.message || e));
    return h.fail(req, env, 502, "upstream", "Couldn't write the explainer. Try again.");
  }
  if (!deep) return h.fail(req, env, 502, "upstream", "Couldn't write the explainer. Try again.");
  deep.at = new Date().toISOString();
  await env.USAGE.put(key, JSON.stringify(deep), item.kind === "news" ? { expirationTtl: 60 * 60 * 24 * 30 } : undefined);
  return h.json(req, env, 200, deep);
}
