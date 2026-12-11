// kernelreads.com: serves the web app's files, plus a page for each shared idea.
//   /i/<id>    a library, weekly or news idea
//   /s/<code>  a shared snapshot of someone's own idea
// Each page shows the idea as a card with preview tags for WhatsApp, LinkedIn, iMessage and X,
// and a button that opens it in Kernel. Data comes from the Kernel server through the API service binding.

const SITE = "https://kernelreads.com";
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const short = (s, n) => { s = String(s || ""); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, "") + "…" : s; };

function page({ idea, path, openHash, noindex }) {
  const title = idea ? idea.title : "Idea not found";
  const desc = idea ? short(idea.body, 200) : "This shared idea isn't available any more. Kernel has thousands more 30-second reads.";
  const isNews = idea?.kind === "news";
  const eyebrow = idea ? [isNews ? "News" : null, idea.topic, idea.sub ? "› " + idea.sub : null].filter(Boolean).join(" ") : "";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · Kernel</title>
<meta name="description" content="${esc(desc)}">
${noindex ? '<meta name="robots" content="noindex">' : ""}
<link rel="canonical" href="${SITE}${esc(path)}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="Kernel">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${SITE}${esc(path)}">
<meta property="og:image" content="${SITE}/icons/og-image.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="theme-color" content="#f3f4f7">
<link rel="icon" type="image/png" sizes="192x192" href="/icons/icon-192.png">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500;12..96,700;12..96,800&family=Source+Serif+4:opsz,wght@8..60,400&family=IBM+Plex+Mono:wght@500&display=swap">
<style>
  :root { --bg:#f3f4f7; --surface:#fff; --ink:#18223a; --muted:#5d6680; --line:#dde1ea; --accent:#2b47c9; --mark:#ffe15a; --mark-ink:#2a2405; color-scheme: light dark; }
  @media (prefers-color-scheme: dark) { :root { --bg:#10131b; --surface:#181c27; --ink:#e8ebf3; --muted:#9aa3ba; --line:#2a3042; --accent:#8ea2ff; --mark:#e8c93f; --mark-ink:#1d1803; } }
  * { box-sizing: border-box; }
  :root { --doodles: url("/icons/doodles.svg"); }
  @media (prefers-color-scheme: dark) { :root { --doodles: url("/icons/doodles-light.svg"); } }
  body { margin: 0; color: var(--ink); font-family: "Bricolage Grotesque", system-ui, sans-serif; background-color: var(--bg);
    background-image: var(--doodles), radial-gradient(700px 360px at 10% -5%, color-mix(in srgb, var(--accent) 10%, transparent), transparent 70%), radial-gradient(600px 340px at 95% 0%, color-mix(in srgb, var(--mark) 18%, transparent), transparent 70%);
    background-size: 420px 420px, 100% 100%, 100% 100%; background-repeat: repeat, no-repeat, no-repeat; }
  main { max-width: 640px; margin: 0 auto; padding: 28px 20px 56px; display: grid; gap: 22px; }
  .brand { display: flex; align-items: center; gap: 10px; font-weight: 800; font-size: 24px; letter-spacing: -.02em; color: var(--ink); text-decoration: none; }
  .dot { width: 15px; height: 15px; border-radius: 50% 50% 50% 0; background: var(--mark); transform: rotate(-45deg); box-shadow: inset 0 0 0 2px var(--ink); }
  .card { background: var(--surface); border-radius: 22px; padding: 28px 26px; box-shadow: 0 1px 2px rgba(24,34,58,.06), 0 8px 28px rgba(24,34,58,.07); display: grid; gap: 14px; }
  .card.news { border-top: 4px solid var(--accent); }
  .eyebrow { font-family: "IBM Plex Mono", monospace; font-size: 12px; letter-spacing: .08em; text-transform: uppercase; color: var(--muted); }
  h1 { margin: 0; font-size: clamp(26px, 6vw, 34px); line-height: 1.12; letter-spacing: -.02em; text-wrap: balance; }
  .body { margin: 0; font-family: "Source Serif 4", Georgia, serif; font-size: 19px; line-height: 1.6; }
  .source { font-family: "IBM Plex Mono", monospace; font-size: 13px; color: var(--muted); }
  .from { font-size: 15px; color: var(--muted); margin: 0; }
  .actions { display: flex; flex-wrap: wrap; gap: 10px; }
  .btn { display: inline-flex; align-items: center; justify-content: center; min-height: 48px; padding: 0 22px; border-radius: 12px; font-weight: 700; font-size: 16px; text-decoration: none; background: var(--accent); color: #fff; }
  .btn.ghost { background: transparent; color: var(--ink); border: 1px solid var(--line); }
  .about { background: var(--surface); border: 1px solid var(--line); border-radius: 16px; padding: 18px 20px; display: grid; gap: 6px; }
  .about b { font-size: 17px; }
  .about p { margin: 0; color: var(--muted); line-height: 1.5; }
  .hl { background: linear-gradient(transparent 55%, var(--mark) 55%); }
</style>
</head>
<body>
<main>
<a class="brand" href="/"><span class="dot" aria-hidden="true"></span>Kernel</a>
${idea ? `<article class="card${isNews ? " news" : ""}">
${eyebrow ? `<div class="eyebrow">${esc(eyebrow)}</div>` : ""}
<h1>${esc(idea.title)}</h1>
<p class="body">${esc(idea.body)}</p>
${idea.source ? `<div class="source">${esc(idea.source)}</div>` : ""}
</article>
${idea.from ? `<p class="from">Shared by ${esc(idea.from)}</p>` : ""}
<div class="actions">
<a class="btn" href="/${esc(openHash)}">Open in Kernel</a>
${isNews && /^https:\/\//.test(idea.url || "") ? `<a class="btn ghost" href="${esc(idea.url)}" target="_blank" rel="noopener noreferrer">Read the full article ↗</a>` : ""}
</div>` : `<article class="card"><h1>This idea isn't available any more</h1><p class="body">Shared links to people's own ideas last a year. There are plenty more ideas to read on Kernel.</p></article>
<div class="actions"><a class="btn" href="/">Start reading</a></div>`}
<section class="about">
<b>Trade the scroll for <span class="hl">30-second reads</span>.</b>
<p>Kernel turns great books, articles and the news into short idea cards you swipe through. Free, with no app store needed.</p>
<div class="actions" style="margin-top:8px"><a class="btn ghost" href="/">Try Kernel free</a></div>
</section>
</main>
</body>
</html>`;
}

async function sharePage(env, path, apiPath, openHash, noindex) {
  let idea = null;
  try {
    const r = await env.API.fetch(new Request("https://kernel-beta" + apiPath));
    if (r.ok) idea = (await r.json()).idea || null;
  } catch (e) {}
  return new Response(page({ idea, path, openHash, noindex }), {
    status: idea ? 200 : 404,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=300", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "strict-origin-when-cross-origin" }
  });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.hostname === "www.kernelreads.com") return Response.redirect(SITE + url.pathname + url.search + url.hash, 301);
    if (req.method === "GET" || req.method === "HEAD") {
      let m = url.pathname.match(/^\/i\/([A-Za-z0-9._-]{1,80})\/?$/);
      if (m) return sharePage(env, `/i/${m[1]}`, `/v1/idea/${m[1]}`, `#open-i-${m[1]}`, false);
      m = url.pathname.match(/^\/s\/([a-z0-9]{8})\/?$/);
      if (m) return sharePage(env, `/s/${m[1]}`, `/v1/shared/${m[1]}`, `#open-s-${m[1]}`, true);
    }
    return env.ASSETS.fetch(req);
  }
};
