// Kernel beta report: who is using the app, read straight from the beta server's storage.
// Uses your Cloudflare login (npx.cmd wrangler login), so no admin password is needed.
//
// Run from the worker folder:   node beta-report.mjs          (last 7 days)
//                               node beta-report.mjs 14       (last 14 days)
// Optional: show names instead of friend1..friend5 by creating names.local.txt (not in git) with lines like
//   friend1=Sam
//   friend2=Priya
// People who signed in without an invite code show as account-xxxxxx, and can be named the same way:
//   account-1a2b3c=Me

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const days = Number(process.argv[2]) || 7;
// Run the locally installed Wrangler with Node directly (no shell needed). Install it once with: npm install
const wranglerBin = join(here, "node_modules", "wrangler", "bin", "wrangler.js");
if (!existsSync(wranglerBin)) { console.error("Wrangler isn't installed here yet. Run: npm install"); process.exit(1); }

const run = promisify(execFile);
const wrangler = async (args) => (await run(process.execPath, [wranglerBin, ...args], { cwd: here, encoding: "utf8", maxBuffer: 16e6 })).stdout;
let problems = 0;
const listKeys = async (prefix) => { try { return JSON.parse(await wrangler(["kv", "key", "list", "--binding", "USAGE", "--remote", "--prefix", prefix])); } catch { problems++; return []; } };
const getValue = async (key) => { try { return await wrangler(["kv", "key", "get", key, "--binding", "USAGE", "--remote", "--text"]); } catch { problems++; return ""; } };
// Reads several values at once (four at a time), keeping their order.
async function getAll(keys) {
  const out = new Array(keys.length); let next = 0;
  await Promise.all(Array.from({ length: 4 }, async () => { while (next < keys.length) { const i = next++; out[i] = await getValue(keys[i].name); } }));
  return out;
}

const names = {};
const namesFile = join(here, "names.local.txt");
if (existsSync(namesFile)) {
  for (const line of readFileSync(namesFile, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*(friend\d+|account-[a-f0-9]{6})\s*=\s*(.+)$/); if (m) names[m[1]] = m[2].trim();
  }
}
const who = (id) => { const p = String(id).startsWith("acct:") ? "account-" + String(id).slice(5, 11) : String(id).split("-")[0]; return names[p] || p; };
const since = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
const when = (iso) => new Date(iso).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

console.log(`\nKernel beta report (last ${days} days)\n`);

const sql = async (q) => { try { return JSON.parse(await wrangler(["d1", "execute", "kernel-data", "--remote", "--json", "--command", q]))[0].results; } catch { problems++; return []; } };
const [statKeys, unitKeys, fbKeys, hits, nudges] = await Promise.all([...["s:", "u:", "fb:"].map(listKeys),
  sql(`SELECT day, event, src, n FROM hits WHERE day >= '${since}' ORDER BY day`), sql("SELECT COUNT(*) AS n FROM nudges")]);

// ---- Website visits (totals only; one per browser per day) ----
const LABELS = { visit: "Home page", swipe: "Swiped", end: "Saw all 6", start: "Tapped Start", open: "Opened app", read: "Read an idea", back: "Came back", nudge: "From a nudge" };
const table = (key) => { const rows = {}; for (const x of hits) { const r = (rows[x[key]] ||= Object.fromEntries(Object.values(LABELS).map(l => [l, 0]))); r[LABELS[x.event]] += x.n; } return rows; };
console.log("VISITS PER DAY (browsers, UTC days; includes your own)");
if (hits.length) { console.table(table("day")); console.log("WHERE THEY CAME FROM (links ending in ?from=reddit and so on)"); console.table(table("src")); }
else console.log("No visits counted yet.");
console.log(`Daily nudges switched on: ${nudges[0]?.n ?? "unknown"}\n`);


// ---- App activity (counts sent by the app) ----
const stats = (await getAll(statKeys.filter(k => k.name.split(":")[1] >= since))).filter(Boolean).map(v => JSON.parse(v));
console.log("APP ACTIVITY PER PERSON");
if (stats.length) {
  const byInvite = {};
  for (const s of stats) (byInvite[s.invite] ||= []).push(s);
  const rows = Object.entries(byInvite).map(([invite, list]) => {
    const sum = (f) => list.reduce((n, s) => n + (Number(s.counts?.[f]) || 0), 0);
    const last = list.slice().sort((a, b) => a.lastSeen.localeCompare(b.lastSeen)).at(-1);
    return {
      Person: who(invite), "Days active": list.length, Opens: sum("opens"), "News read": sum("newsRead"), "Articles opened": sum("newsClicks"), "News off": sum("newsOptOut") > sum("newsOptIn") ? "yes" : "", "Ideas read": sum("ideasRead"),
      Chapters: sum("chapterReads"), "Books opened": sum("libBookViews") + sum("ownBookViews"), Finished: sum("booksFinished"), "Books ok/failed": `${sum("bookOk")}/${sum("bookUnknown") + sum("bookRefused") + sum("bookLimit") + sum("bookNoInvite") + sum("bookFailed")}`, "Go deeper": sum("deeper"),
      Stashed: sum("stashes"), "More/Less": `${sum("moreLike")}/${sum("lessLike")}`, Shared: sum("shares"), Reviewed: sum("reviews"), Remembered: sum("reviewsOk"), Badges: sum("badges"), "Goal days": sum("goalMet"), Streak: last.streak,
      Installed: last.installed ? "yes" : "no", "Last seen": when(last.lastSeen)
    };
  }).sort((a, b) => a.Person.localeCompare(b.Person));
  console.table(rows);
} else console.log("No app activity reported yet (people need the latest version and an invite code or an account).\n");

// ---- Claude usage (units counted by the server; kept for 2 days) ----
const unitValues = await getAll(unitKeys);
const units = unitKeys.map((k, i) => { const [, day, ...rest] = k.name.split(":"); return { Day: day, Person: who(rest.join(":")), Units: Number(unitValues[i]) || 0 }; });
console.log("CLAUDE USAGE (units: book summary 2, deep dive 3, others 1; last 2 days only)");
if (units.length) console.table(units.sort((a, b) => (a.Day + a.Person).localeCompare(b.Day + b.Person)));
else console.log("None in the last 2 days.\n");

// ---- Feedback ----
const fb = (await getAll(fbKeys)).filter(Boolean).map(v => JSON.parse(v)).sort((a, b) => b.at.localeCompare(a.at));
console.log(`FEEDBACK (${fb.length})`);
if (!fb.length) console.log("No feedback yet.");
for (const f of fb) {
  console.log(`- ${when(f.at)}  ${who(f.invite)}  [${f.rating || "no rating"}]`);
  if (f.text) console.log(`  ${f.text}`);
}
if (problems) console.log(`\nWARNING: ${problems} reads failed, so these numbers may be incomplete. Try again, or run: npx.cmd wrangler login`);
console.log("");
