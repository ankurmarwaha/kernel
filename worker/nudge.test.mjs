// Checks the daily nudge without contacting any push service or Cloudflare. Run: node nudge.test.mjs
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { webcrypto as wc } from "node:crypto";
import { encrypt, localSlot, handleNudge, runNudges } from "./src/nudge.js";
import { handleHit } from "./src/hits.js";
const u = (b) => Buffer.from(b).toString("base64url");

// 1. The worked example in RFC 8291, section 5.
const rfc = await encrypt("When I grow up, I want to be a watermelon",
  "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", "BTBZMqHH6r4Tts7J_aSIgg",
  { pub: "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8", priv: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw", salt: "DGv6ra1nlYgDCS1FRnbzlw" });
assert.equal(u(rfc), "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN");
console.log("ok  encryption matches the published example");

// 2. A stand-in database and push service.
const db = new DatabaseSync(":memory:"); db.exec(readFileSync(new URL("./schema.sql", import.meta.url), "utf8"));
const stmt = (sql, args = []) => ({ bind: (...a) => stmt(sql, a), run: async () => db.prepare(sql).run(...args), all: async () => ({ results: db.prepare(sql).all(...args) }), first: async () => db.prepare(sql).get(...args) ?? null });
const DB = { prepare: (s) => stmt(s), batch: async (l) => Promise.all(l.map(x => x.all())) };
const kp = await wc.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const env = { DB, ALLOWED_ORIGINS: "https://kernelreads.com", VAPID_PUBLIC: u(await wc.subtle.exportKey("raw", kp.publicKey)), VAPID_PRIVATE: (await wc.subtle.exportKey("jwk", kp.privateKey)).d };
let calls = [], status = 201; globalThis.fetch = async (url, o) => { calls.push({ url, ...o }); return new Response(null, { status }); };
const T = { json: (_r, _e, s, b) => ({ s, b }), fail: (_r, _e, s, c) => ({ s, c }) };
const ua = await wc.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
const sub = (n, host = "fcm.googleapis.com") => ({ endpoint: `https://${host}/x/${n}`, keys: { p256dh: null, auth: u(wc.getRandomValues(new Uint8Array(16))) } });
const p256dh = u(await wc.subtle.exportKey("raw", ua.publicKey));
const post = (path, body) => handleNudge(new Request("https://s" + path, { method: "POST", body: JSON.stringify(body) }), env, new URL("https://s" + path), T);
const on = (s, time, tz = "Australia/Sydney") => { s.keys.p256dh = p256dh; return post("/v1/nudge", { sub: s, time, tz }); };

// 3. Turning on: a welcome message, a valid signature, and only working addresses are kept.
assert.equal((await on(sub("a"), "08:00")).s, 200); assert.equal(calls.length, 1);
const [, t, k] = calls[0].headers.Authorization.match(/^vapid t=(.+), k=(.+)$/); const [h, c, sg] = t.split(".");
assert.equal(k, env.VAPID_PUBLIC); assert.ok(await wc.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, kp.publicKey, Buffer.from(sg, "base64url"), Buffer.from(`${h}.${c}`)));
assert.equal(JSON.parse(Buffer.from(c, "base64url")).aud, "https://fcm.googleapis.com");
status = 410; assert.equal((await on(sub("dead"), "08:00")).s, 502); status = 201;
for (const host of ["evil.example", "fcm.googleapis.com.evil.example", "localhost", "xpush.apple.com"]) assert.equal((await on(sub("e", host), "08:00")).s, 400, host);
for (const host of ["web.push.apple.com", "updates.push.services.mozilla.com", "wns2-sg2p.notify.windows.com"]) assert.equal((await on(sub("g", host), "23:00", "UTC")).s, 200, host);
assert.equal((await on(sub("b"), "08:15")).s, 400); assert.equal((await on(sub("b"), "08:00", "Mars/Base")).s, 400);
console.log("ok  sign-up checks, signature and allowed push services");

// 4. The schedule: once a day at local time, daylight saving included, odd time zones too.
db.exec("DELETE FROM nudges"); const row = (id, tz, at) => db.prepare("INSERT INTO nudges VALUES (?,?,?,?,?,?,NULL,'x')").run(id, "https://fcm.googleapis.com/x/" + id, p256dh, u(new Uint8Array(16)), tz, at);
row("syd", "Australia/Sydney", "08:00"); row("ktm", "Asia/Kathmandu", "07:30"); row("ny", "America/New_York", "21:30");
const log = {}; const count = async (from, days) => { for (let m = 0; m < days * 48; m++) { const ms = from + m * 18e5; calls = []; await runNudges(env, ms); for (const x of calls) (log[x.url.split("/").at(-1)] ??= []).push(ms); } };
await count(Date.parse("2027-04-02T00:00Z"), 4); // Sydney's clocks go back on 4 April 2027
const local = (ms, tz) => { const s = localSlot(ms, tz); return s.at; };
for (const [id, tz, at] of [["syd", "Australia/Sydney", "08:00"], ["ktm", "Asia/Kathmandu", "07:30"], ["ny", "America/New_York", "21:30"]]) { assert.equal(log[id].length, 4, id); assert.ok(log[id].every(ms => local(ms, tz) === at), id); }
console.log("ok  one nudge a day at the right local time, across a clock change");

// 5. A failed send is retried, then given up; a dead address is deleted; 100 people at once all get theirs.
db.exec("DELETE FROM nudges"); row("r", "UTC", "09:00"); const nine = Date.parse("2027-01-05T09:00Z");
status = 500; assert.deepEqual(await runNudges(env, nine), { sent: 0, gone: 0, failed: 1 }); status = 201;
assert.equal((await runNudges(env, nine + 18e5)).sent, 1); assert.equal((await runNudges(env, nine + 36e5)).sent, 0);
status = 410; assert.equal((await runNudges(env, nine + 864e5)).gone, 1); status = 201; assert.equal(db.prepare("SELECT COUNT(*) n FROM nudges").get().n, 0);
for (let i = 0; i < 100; i++) row("m" + i, "UTC", "09:00"); let total = 0; for (const d of [0, 18e5, 36e5]) total += (await runNudges(env, nine + d)).sent; assert.equal(total, 100);
const s1 = sub("off"); await on(s1, "10:00"); const n0 = db.prepare("SELECT COUNT(*) n FROM nudges").get().n; await post("/v1/nudge/off", { endpoint: s1.endpoint }); assert.equal(db.prepare("SELECT COUNT(*) n FROM nudges").get().n, n0 - 1);
console.log("ok  retries, clean-up, busy times and turning off");

// 6. Visit totals.
const hit = (b, o = "https://kernelreads.com") => handleHit(new Request("https://s/v1/hit", { method: "POST", body: b, headers: { Origin: o } }), env, T);
await hit('{"e":"visit","from":"reddit"}'); await hit('{"e":"visit","from":"reddit"}'); await hit('{"e":"visit"}'); await hit('{"e":"visit","from":"zzz"}');
assert.equal((await hit('{"e":"nope"}')).s, 400); assert.equal((await hit('{"e":"visit"}', "https://evil.example")).s, 403); assert.equal((await hit("nonsense")).s, 400);
assert.deepEqual(db.prepare("SELECT src, n FROM hits ORDER BY src").all().map(r => [r.src, r.n]), [["direct", 1], ["other", 1], ["reddit", 2]]);
console.log("ok  visit totals");
