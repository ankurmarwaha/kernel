// Move your data: carries a person's Kernel data from the old address (ankurmarwaha.github.io/kernel)
// to kernelreads.com. Browsers keep data per website, so it can't move by itself.
//
//   POST /v1/move          { data: "<json string>" }  -> { code }      (old address: upload, get a code)
//   GET  /v1/move/<code>                               -> { data }      (new address: fetch with the code)
//
// Codes last 7 days. The app never sends the person's own API key. Each address (IP) may create a few codes a day.

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I/L
const MAX_BYTES = 3 * 1024 * 1024;
const TTL = 60 * 60 * 24 * 7;
const PER_IP_PER_DAY = 10;

function newCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, b => ALPHABET[b % ALPHABET.length]).join("");
}

export async function handleMoveCreate(req, env, { fail, json }) {
  const ip = req.headers.get("CF-Connecting-IP") || "unknown";
  const day = new Date().toISOString().slice(0, 10);
  const ipKey = `mvip:${day}:${ip}`;
  const used = Number(await env.USAGE.get(ipKey) || 0);
  if (used >= PER_IP_PER_DAY) return fail(req, env, 429, "move_limit", "Too many move codes today. Try again tomorrow.");

  const text = await req.text();
  if (text.length > MAX_BYTES) return fail(req, env, 413, "move_too_big", "Your data is too large to move this way. Use Back up and Restore in Settings.");
  let body;
  try { body = JSON.parse(text); } catch (e) { return fail(req, env, 400, "bad_request", "Not JSON."); }
  if (typeof body?.data !== "string") return fail(req, env, 400, "bad_request", "Missing data.");
  try { const d = JSON.parse(body.data); if (!d || typeof d !== "object" || Array.isArray(d)) throw 0; } catch (e) {
    return fail(req, env, 400, "bad_request", "That isn't Kernel data.");
  }

  const code = newCode();
  await Promise.all([
    env.USAGE.put(`move:${code}`, body.data, { expirationTtl: TTL }),
    env.USAGE.put(ipKey, String(used + 1), { expirationTtl: 60 * 60 * 48 })
  ]);
  return json(req, env, 200, { code });
}

export async function handleMoveFetch(req, env, code, { fail, json }) {
  const clean = String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (clean.length !== 8) return fail(req, env, 400, "move_code", "Move codes have 8 letters and numbers.");
  const data = await env.USAGE.get(`move:${clean}`);
  if (!data) return fail(req, env, 404, "move_code", "That move code wasn't found. It may have expired after 7 days.");
  return json(req, env, 200, { data });
}
