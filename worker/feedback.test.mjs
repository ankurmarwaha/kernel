// Run: node feedback.test.mjs   (no network: email sending is faked)
import assert from "node:assert/strict";
import { emailFeedback } from "./src/feedback.js";
const store = () => { const m = new Map(); return { m, get: async k => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); } }; };
let mails = [], status = 200;
globalThis.fetch = async (url, o) => { assert.equal(url, "https://api.resend.com/emails"); mails.push(JSON.parse(o.body)); return new Response("{}", { status }); };
const entry = (x = {}) => ({ invite: "visitor", rating: "Good", text: "Nice <b>app</b>", where: "header", books: 0, read: 3, streak: 1, at: "2026-12-28T01:02:03.000Z", ...x });
const env = () => ({ RESEND_API_KEY: "k", FEEDBACK_EMAIL: "owner@example.com", USAGE: store() });

assert.equal(await emailFeedback({ USAGE: store() }, entry()), "off"); assert.equal(mails.length, 0);
assert.equal(await emailFeedback(env(), entry()), "sent");
assert.deepEqual(mails[0].to, ["owner@example.com"]); assert.match(mails[0].text, /Nice <b>app<\/b>/); assert.doesNotMatch(mails[0].html, /<b>/);
console.log("ok  sends the note, and shows typed HTML as plain text");
await emailFeedback(env(), entry({ invite: "sam-4k2p" })); assert.match(mails[1].text, /invite sam\n/); assert.doesNotMatch(JSON.stringify(mails[1]), /4k2p/);
console.log("ok  never includes the whole invite code");
mails = []; const e = env(), out = []; for (let i = 0; i < 23; i++) out.push(await emailFeedback(e, entry()));
assert.equal(mails.length, 20); assert.equal(out[22], "limit"); assert.match(mails[19].text, /last feedback email for today/);
console.log("ok  stops at 20 a day");
status = 500; await assert.rejects(emailFeedback(env(), entry())); console.log("ok  reports a failed email");
