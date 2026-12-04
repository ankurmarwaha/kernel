// Sends the invite code list from invites.local.txt to the beta server, without copy-and-paste.
// Run from the worker folder:   node set-invites.mjs
// It reads the single line of comma-separated codes (the one starting with "friend1-"),
// shows how many codes it found, and stores them as the INVITE_CODES secret in Cloudflare.

import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const file = join(here, "invites.local.txt");
const wranglerBin = join(here, "node_modules", "wrangler", "bin", "wrangler.js");
if (!existsSync(file)) { console.error("invites.local.txt not found in the worker folder."); process.exit(1); }
if (!existsSync(wranglerBin)) { console.error("Wrangler isn't installed here yet. Run: npm install"); process.exit(1); }

const line = readFileSync(file, "utf8").split(/\r?\n/).map(l => l.trim()).find(l => /^[A-Za-z0-9]+-[A-Za-z0-9-]{3,}(,[A-Za-z0-9]+-[A-Za-z0-9-]{3,})*$/.test(l));
if (!line) { console.error("Couldn't find the line of invite codes in invites.local.txt."); process.exit(1); }
const codes = line.split(",");
console.log(`Found ${codes.length} invite codes: ${codes.map(c => c.split("-")[0]).join(", ")}`);
console.log("Sending them to Cloudflare as INVITE_CODES...");

const child = spawn(process.execPath, [wranglerBin, "secret", "put", "INVITE_CODES"], { cwd: here, stdio: ["pipe", "inherit", "inherit"] });
child.stdin.end(line + "\n");
child.on("exit", (code) => {
  if (code === 0) console.log(`Done. ${codes.length} invite codes are active.`);
  else console.error("Wrangler reported a problem (see above). Nothing else was changed.");
  process.exit(code ?? 1);
});
