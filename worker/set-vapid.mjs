// One-time setup of the key that signs daily nudges. The private half goes straight to Cloudflare as the secret
// VAPID_PRIVATE and is never shown or saved here; the public half is written to wrangler.toml.
// Making a new key turns off everyone's nudge until they next open Kernel, so this refuses to run twice.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { webcrypto } from "node:crypto";
const file = new URL("./wrangler.toml", import.meta.url), toml = readFileSync(file, "utf8");
if (!toml.includes('VAPID_PUBLIC = "SET_BY_SCRIPT"')) { console.error("A nudge key is already set."); process.exit(1); }
const pair = await webcrypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const pub = Buffer.from(await webcrypto.subtle.exportKey("raw", pair.publicKey)).toString("base64url");
const { d } = await webcrypto.subtle.exportKey("jwk", pair.privateKey);
const r = spawnSync(process.execPath, ["node_modules/wrangler/bin/wrangler.js", "secret", "put", "VAPID_PRIVATE"], { cwd: new URL(".", import.meta.url), input: d, encoding: "utf8" });
if (r.status !== 0) { console.error("Couldn't save the secret.", r.stderr.slice(0, 400)); process.exit(1); }
writeFileSync(file, toml.replace('VAPID_PUBLIC = "SET_BY_SCRIPT"', `VAPID_PUBLIC = "${pub}"`));
console.log("Nudge key set.");
