// Emails each new feedback note to the owner. The address is the secret FEEDBACK_EMAIL (this repo is public);
// without it nothing is sent. Notes are always stored first, so a failed email never loses one.
import { sendMail } from "./accounts.js";

// Sign-in codes share the email provider's daily limit, so feedback may only use part of it.
const PER_DAY = 20;

const sender = (id) => id === "visitor" ? "a visitor who isn't signed in"
  : id.startsWith("acct:") ? "a signed-in reader (account-" + id.slice(5, 11) + ")"
  : "invite " + id.split("-")[0]; // never the whole code

export async function emailFeedback(env, entry) {
  if (!env.FEEDBACK_EMAIL) return "off";
  const key = `fbmail:${entry.at.slice(0, 10)}`;
  const n = Number(await env.USAGE.get(key) || 0) + 1;
  if (n > PER_DAY) return "limit";
  await env.USAGE.put(key, String(n), { expirationTtl: 60 * 60 * 48 });
  const text = [
    `Rating: ${entry.rating || "none"}`, "",
    entry.text || "(no note)", "",
    `From: ${sender(entry.invite)}`,
    `Sent from: ${entry.where || "unknown"}. Ideas read: ${entry.read}. Own books: ${entry.books}. Streak: ${entry.streak}.`,
    `Time: ${entry.at.slice(0, 16).replace("T", " ")} UTC`,
    ...(n === PER_DAY ? ["", "That's the last feedback email for today. Any more notes are still saved in the report."] : [])
  ].join("\n");
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  await sendMail(env, {
    to: env.FEEDBACK_EMAIL,
    subject: `Kernel feedback: ${(entry.rating || "a note").replace(/[\r\n]+/g, " ")}`,
    text, html: `<div style="font:16px/1.5 sans-serif;white-space:pre-wrap">${esc(text)}</div>`
  });
  return "sent";
}
