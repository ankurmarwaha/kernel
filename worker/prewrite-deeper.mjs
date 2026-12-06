// Pre-writes "Go deeper" explainers for every library and sample idea, so they're instant for everyone.
// Each explainer is written once by the server and cached; ideas that already have one are skipped by the server.
// Run from the worker folder:   node prewrite-deeper.mjs
// Costs roughly $3-5 in Claude usage for all ~150 ideas the first time; re-running costs almost nothing.

import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const lib = join(here, "..", "library");
const SERVER = "https://kernel-beta.kernel-beta.workers.dev";

const ids = [];
for (const f of readdirSync(lib).filter(f => f.endsWith(".json"))) {
  const data = JSON.parse(readFileSync(join(lib, f), "utf8"));
  if (f === "samples.json") data.forEach(s => ids.push(s.id));
  else data.forEach(b => (b.ideas || []).forEach((_, i) => ids.push(`${b.id}-${i}`)));
}
console.log(`Pre-writing explainers for ${ids.length} ideas...`);

let done = 0, failed = 0;
async function one(id) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const r = await fetch(`${SERVER}/v1/deeper`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
      const d = await r.json();
      if (r.ok && !d.error) { done++; return; }
      if (attempt === 2) { failed++; console.log(`  ${id}: ${d?.error?.code || r.status}`); }
    } catch (e) { if (attempt === 2) { failed++; console.log(`  ${id}: ${e.message}`); } }
  }
}
const queue = [...ids];
await Promise.all(Array.from({ length: 4 }, async () => {
  while (queue.length) {
    await one(queue.shift());
    if ((done + failed) % 20 === 0) console.log(`  ${done + failed}/${ids.length}`);
  }
}));
console.log(`Done: ${done} ready, ${failed} failed.`);
