// Kernel beta report: who is using the app, read straight from the beta server's storage.
// Uses your Cloudflare login (npx.cmd wrangler login), so no admin password is needed.
//
// Run from the worker folder:   node beta-report.mjs          (last 7 days)
//                               node beta-report.mjs 14       (last 14 days)
// Optional: show names instead of friend1..friend5 by creating names.local.txt (not in git) with lines like
//   friend1=Sam
//   friend2=Priya

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const days = Number(process.argv[2]) || 7;
// Run the locally installed Wrangler with Node directly (no shell needed). Install it once with: npm install
const wranglerBin = join(here, "node_modules", "wrangler", "bin", "wrangler.js");
if (!existsSync(wranglerBin)) { console.error("Wrangler isn't installed here yet. Run: npm install"); process.exit(1); }

function wrangler(args) {
  return execFileSync(process.execPath, [wranglerBin, ...args], { cwd: here, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
}
const listKeys = (prefix) => { try { return JSON.parse(wrangler(["kv", "key", "list", "--binding", "USAGE", "--remote", "--prefix", prefix])); } catch { return []; } };
const getValue = (key) => { try { return wrangler(["kv", "key", "get", key, "--binding", "USAGE", "--remote", "--text"]); } catch { return ""; } };

const names = {};
const namesFile = join(here, "names.local.txt");
if (existsSync(namesFile)) {
  for (const line of readFileSync(namesFile, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*(friend\d+)\s*=\s*(.+)$/); if (m) names[m[1]] = m[2].trim();
  }
}
const who = (invite) => { const p = String(invite).split("-")[0]; return names[p] || p; };
const since = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
const when = (iso) => new Date(iso).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

console.log(`\nKernel beta report (last ${days} days)\n`);

// ---- App activity (anonymous counts sent by the app) ----
const stats = listKeys("s:").map(k => getValue(k.name)).filter(Boolean).map(v => JSON.parse(v)).filter(s => s.day >= since);
console.log("APP ACTIVITY PER FRIEND");
if (stats.length) {
  const byInvite = {};
  for (const s of stats) (byInvite[s.invite] ||= []).push(s);
  const rows = Object.entries(byInvite).map(([invite, list]) => {
    const sum = (f) => list.reduce((n, s) => n + (Number(s.counts?.[f]) || 0), 0);
    const last = list.slice().sort((a, b) => a.lastSeen.localeCompare(b.lastSeen)).at(-1);
    return {
      Friend: who(invite), "Days active": list.length, Opens: sum("opens"), "News read": sum("newsRead"), "Articles opened": sum("newsClicks"), "News off": sum("newsOptOut") > sum("newsOptIn") ? "yes" : "", "Ideas read": sum("ideasRead"),
      Chapters: sum("chapterReads"), "Books opened": sum("libBookViews") + sum("ownBookViews"), Finished: sum("booksFinished"), "Books ok/failed": `${sum("bookOk")}/${sum("bookUnknown") + sum("bookRefused") + sum("bookLimit") + sum("bookNoInvite") + sum("bookFailed")}`, "Go deeper": sum("deeper"),
      Stashed: sum("stashes"), "More/Less": `${sum("moreLike")}/${sum("lessLike")}`, Shared: sum("shares"), "Goal days": sum("goalMet"), Streak: last.streak,
      Installed: last.installed ? "yes" : "no", "Last seen": when(last.lastSeen)
    };
  }).sort((a, b) => a.Friend.localeCompare(b.Friend));
  console.table(rows);
} else console.log("No app activity reported yet (friends need the latest version and an invite code).\n");

// ---- Claude usage (units counted by the server; kept for 2 days) ----
const units = listKeys("u:").map(k => { const [, day, ...rest] = k.name.split(":"); return { Day: day, Friend: who(rest.join(":")), Units: Number(getValue(k.name)) || 0 }; });
console.log("CLAUDE USAGE (units: book summary 2, deep dive 3, others 1; last 2 days only)");
if (units.length) console.table(units.sort((a, b) => (a.Day + a.Friend).localeCompare(b.Day + b.Friend)));
else console.log("None in the last 2 days.\n");

// ---- Feedback ----
const fb = listKeys("fb:").map(k => getValue(k.name)).filter(Boolean).map(v => JSON.parse(v)).sort((a, b) => b.at.localeCompare(a.at));
console.log(`FEEDBACK (${fb.length})`);
if (!fb.length) console.log("No feedback yet.");
for (const f of fb) {
  console.log(`- ${when(f.at)}  ${who(f.invite)}  [${f.rating || "no rating"}]`);
  if (f.text) console.log(`  ${f.text}`);
}
console.log("");
