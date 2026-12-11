// Sets an account's plan without the dashboard. Reads and writes the ACCOUNTS store through your wrangler login.
//   node set-plan.mjs someone@example.com premium "Owner"
//   node set-plan.mjs someone@example.com free
// The person sees the new plan the next time they open Kernel.
import { execFileSync } from "node:child_process";
import { writeFileSync, unlinkSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [email0, plan, note = ""] = process.argv.slice(2);
const email = String(email0 || "").trim().toLowerCase();
if (!email.includes("@") || !["free", "premium"].includes(plan)) {
  console.log('Usage: node set-plan.mjs <email> <free|premium> ["note"]');
  process.exit(1);
}
// Runs the project's own wrangler with node directly (no shell, so nothing is re-parsed).
const WRANGLER = new URL("./node_modules/wrangler/bin/wrangler.js", import.meta.url);
const run = (args) => execFileSync(process.execPath, [WRANGLER.pathname.replace(/^\/([A-Za-z]:)/, "$1"), ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const key = `user:${email}`;
let raw;
try { raw = run(["kv", "key", "get", "--binding", "ACCOUNTS", "--remote", key]); } catch (e) { raw = ""; }
const start = raw.indexOf("{");
if (start < 0) { console.log(`No account for ${email}. They need to sign up at kernelreads.com first.`); process.exit(1); }
const user = JSON.parse(raw.slice(start));
user.plan = plan;
user.planNote = plan === "premium" ? note : "";
user.planSince = new Date().toISOString();
const dir = mkdtempSync(join(tmpdir(), "kernel-plan-"));
const file = join(dir, "user.json");
writeFileSync(file, JSON.stringify(user));
try { run(["kv", "key", "put", "--binding", "ACCOUNTS", "--remote", key, "--path", file]); }
finally { unlinkSync(file); }
console.log(`${email} is now on the ${plan === "premium" ? "Premium" : "Free"} plan${user.planNote ? ` (${user.planNote})` : ""}.`);
