// Daily news brief: once a day, read headline feeds from reputable outlets, have Claude pick the
// biggest stories and write short neutral summaries in its own words, and cache the result for everyone.
// Each story keeps the outlet's own link so readers can open the full article.

import Anthropic from "@anthropic-ai/sdk";
import investing from "../../library/investing.json";
import brainHabits from "../../library/brain-habits.json";
import timeManagement from "../../library/time-management.json";
import selfHelp from "../../library/self-help.json";

const MODEL = "claude-opus-5-5";

export const FEEDS = [
  { source: "BBC News", url: "https://feeds.bbci.co.uk/news/world/rss.xml" },
  { source: "BBC News", url: "https://feeds.bbci.co.uk/news/business/rss.xml" },
  { source: "BBC News", url: "https://feeds.bbci.co.uk/news/technology/rss.xml" },
  { source: "BBC News", url: "https://feeds.bbci.co.uk/news/science_and_environment/rss.xml" },
  { source: "BBC News", url: "https://feeds.bbci.co.uk/news/health/rss.xml" },
  { source: "The Guardian", url: "https://www.theguardian.com/world/rss" },
  { source: "NPR", url: "https://feeds.npr.org/1004/rss.xml" },
  { source: "Al Jazeera", url: "https://www.aljazeera.com/xml/rss/all.xml" },
  { source: "ABC News (Australia)", url: "https://www.abc.net.au/news/feed/51120/rss.xml" }
];

export const SECTIONS = ["World", "Business & Markets", "Tech & Science", "Health", "Australia"];

// Library ideas Claude may pair with a story ("the idea behind the news").
const IDEAS = [...investing, ...brainHabits, ...timeManagement, ...selfHelp].flatMap(b =>
  (b.ideas || []).map((x, i) => ({ id: `${b.id}-${i}`, title: x.title, book: b.title })));
const IDEA_IDS = new Set(IDEAS.map(i => i.id));

const decode = (s) => s
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
  .replace(/<[^>]+>/g, " ")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
  .replace(/&amp;/g, "&")
  .replace(/\s+/g, " ").trim();
const tag = (block, name) => { const m = block.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)<\\/${name}>`, "i")); return m ? decode(m[1]) : ""; };

async function readFeed(feed) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 8000);
  try {
    const res = await fetch(feed.url, { signal: ctl.signal, headers: { "User-Agent": "KernelBrief/1.0 (daily news summary with links)" } });
    if (!res.ok) return [];
    const xml = (await res.text()).slice(0, 60000); // the newest items are at the top
    const items = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || [];
    const now = Date.now();
    return items.slice(0, 12).map(block => {
      const title = tag(block, "title");
      let link = tag(block, "link") || (block.match(/<guid[^>]*isPermaLink="true"[^>]*>([^<]+)</i) || [])[1] || "";
      link = link.trim();
      const when = Date.parse(tag(block, "pubDate") || tag(block, "dc:date"));
      return { source: feed.source, title, desc: tag(block, "description").slice(0, 320), link, at: Number.isFinite(when) ? new Date(when).toISOString() : null, ageH: Number.isFinite(when) ? (now - when) / 36e5 : null };
    }).filter(x => x.title && /^https:\/\//.test(x.link) && !/\blive\b|as it happened|quiz|crossword|in pictures/i.test(x.title) && (x.ageH === null || x.ageH < 30));
  } catch { return []; } finally { clearTimeout(timer); }
}

function parseJson(text) {
  try { return JSON.parse(text); } catch {}
  const a = text.indexOf("{"), b = text.lastIndexOf("}");
  if (a >= 0 && b > a) { try { return JSON.parse(text.slice(a, b + 1)); } catch {} }
  return null;
}

export async function generateBrief(env) {
  const lists = await Promise.all(FEEDS.map(readFeed));
  // Remove near-duplicate headlines across feeds.
  const seen = new Set(); const candidates = [];
  for (const it of lists.flat()) {
    const key = it.title.toLowerCase().replace(/[^a-z0-9 ]/g, "").split(" ").slice(0, 6).join(" ");
    if (seen.has(key)) continue; seen.add(key); candidates.push(it);
  }
  if (candidates.length < 8) throw new Error(`Only ${candidates.length} candidate stories`);
  const list = candidates.slice(0, 90);

  const prompt = `You are the editor of a calm, neutral daily news brief inside a reading app. Readers get 30-second reads.

From the numbered candidate stories below, choose the 6 most significant for a general reader today.
- Cover at least 3 different sections, and use at least 3 different outlets.
- Prefer major world, economic, scientific and health developments. Skip sport results, celebrity news, opinion pieces, live blogs and minor local stories.
- If two candidates cover the same event, pick the clearest one.

For each chosen story write:
- "section": exactly one of ${SECTIONS.map(s => `"${s}"`).join(", ")}
- "headline": your own neutral headline, at most 12 words
- "summary": 2 or 3 sentences, at most 60 words, in your own words. Use ONLY facts stated in that candidate's headline and description. No speculation, no opinions, no added details.
- "why": one sentence on why it matters to an ordinary reader. No investment advice.
- "pick": the candidate's number

For at most 2 stories, if one of the reading-app ideas listed after the candidates genuinely helps a reader think about the story, add "ideaId" (copied exactly) and "ideaReason" (at most 15 words). Never pair an idea with stories about deaths, violence, war, disasters or illness.

Reply with only JSON: {"stories": [{"pick": 3, "section": "...", "headline": "...", "summary": "...", "why": "...", "ideaId": "...", "ideaReason": "..."}]}

CANDIDATES
${list.map((c, i) => `${i + 1}. [${c.source}] ${c.title} :: ${c.desc}`).join("\n")}

READING-APP IDEAS
${IDEAS.map(x => `${x.id} :: ${x.title} (${x.book})`).join("\n")}`;

  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
  const res = await client.beta.messages.create({
    model: MODEL, max_tokens: 8000,
    betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
    output_config: { effort: "medium" },
    messages: [{ role: "user", content: prompt }]
  });
  if (res.stop_reason === "refusal") throw new Error("Claude declined to write the brief");
  const out = parseJson(res.content.filter(b => b.type === "text").map(b => b.text).join(""));
  const clean = (v, n) => typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "";
  const usedPicks = new Set();
  const stories = (Array.isArray(out?.stories) ? out.stories : []).map(s => {
    const n = Number(s?.pick); const c = list[n - 1];
    if (!c || usedPicks.has(n)) return null;
    usedPicks.add(n);
    const headline = clean(s.headline, 140), summary = clean(s.summary, 600);
    if (!headline || !summary) return null;
    const ideaId = IDEA_IDS.has(s.ideaId) ? s.ideaId : null;
    return {
      section: SECTIONS.includes(s.section) ? s.section : "World",
      headline, summary, why: clean(s.why, 300),
      source: c.source, url: c.link, publishedAt: c.at,
      ideaId, ideaReason: ideaId ? clean(s.ideaReason, 160) : null
    };
  }).filter(Boolean).slice(0, 7);
  if (stories.length < 3) throw new Error("Too few stories in Claude's reply");

  const generatedAt = new Date().toISOString();
  const brief = { id: generatedAt.slice(0, 13).replace(/[^0-9]/g, ""), generatedAt, stories: stories.map((s, i) => ({ id: i, ...s })) };
  await env.USAGE.put("brief:latest", JSON.stringify(brief));
  await env.USAGE.put(`brief:${generatedAt.slice(0, 10)}`, JSON.stringify(brief), { expirationTtl: 60 * 60 * 24 * 30 });
  return brief;
}

// Serve the latest brief. If it's missing or more than 22 hours old, start a new one in the background,
// at most once every 2 hours, so a missed schedule fixes itself without extra cost.
export async function serveBrief(env, ctx) {
  const raw = await env.USAGE.get("brief:latest");
  const brief = raw ? JSON.parse(raw) : null;
  const stale = !brief || Date.now() - Date.parse(brief.generatedAt) > 22 * 36e5;
  if (stale && !(await env.USAGE.get("brief:lock"))) {
    await env.USAGE.put("brief:lock", "1", { expirationTtl: 2 * 60 * 60 });
    ctx.waitUntil(generateBrief(env).catch(e => console.error("brief failed", String(e?.message || e))));
  }
  return brief;
}
