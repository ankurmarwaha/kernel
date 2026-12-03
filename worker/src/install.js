// iPhone installer: a configuration profile that adds Kernel to the Home Screen as a full-screen app,
// opening with the friend's invite code. Apple doesn't let websites install apps, but a profile with a
// "Web Clip" is the supported way to put a web app on the Home Screen in one go.
//
//   GET /install/<code>               -> a short page with steps and a Download button
//   GET /install/<code>.mobileconfig  -> the profile itself (only for valid invite codes)

import iconPng from "../../icons/apple-touch-icon.png";

const APP_URL = "https://ankurmarwaha.github.io/kernel/";

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function base64(buf) {
  const bytes = new Uint8Array(buf); let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

// Stable UUIDs per invite code, so reinstalling replaces the same profile instead of adding a second one.
async function uuidFor(text) {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))).slice(0, 16);
  h[6] = (h[6] & 0x0f) | 0x50; h[8] = (h[8] & 0x3f) | 0x80;
  const x = [...h].map(b => b.toString(16).padStart(2, "0")).join("");
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`.toUpperCase();
}

export async function profileResponse(code) {
  const clipId = await uuidFor("kernel-webclip-" + code), profileId = await uuidFor("kernel-profile-" + code);
  const icon = base64(iconPng).replace(/(.{76})/g, "$1\n");
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>PayloadContent</key>
  <array>
    <dict>
      <key>PayloadType</key><string>com.apple.webClip.managed</string>
      <key>PayloadVersion</key><integer>1</integer>
      <key>PayloadIdentifier</key><string>app.kernel.beta.webclip.${esc(code)}</string>
      <key>PayloadUUID</key><string>${clipId}</string>
      <key>PayloadDisplayName</key><string>Kernel</string>
      <key>Label</key><string>Kernel</string>
      <key>URL</key><string>${esc(APP_URL + "#invite-" + code)}</string>
      <key>FullScreen</key><true/>
      <key>IgnoreManifestScope</key><true/>
      <key>IsRemovable</key><true/>
      <key>Precomposed</key><true/>
      <key>Icon</key>
      <data>
${icon}
      </data>
    </dict>
  </array>
  <key>PayloadType</key><string>Configuration</string>
  <key>PayloadVersion</key><integer>1</integer>
  <key>PayloadIdentifier</key><string>app.kernel.beta.${esc(code)}</string>
  <key>PayloadUUID</key><string>${profileId}</string>
  <key>PayloadDisplayName</key><string>Kernel (beta)</string>
  <key>PayloadDescription</key><string>Adds the Kernel reading app to your Home Screen. It only adds an app icon; it doesn't change any other settings. You can remove it any time.</string>
  <key>PayloadOrganization</key><string>Kernel beta</string>
  <key>PayloadRemovalDisallowed</key><false/>
</dict>
</plist>
`;
  return new Response(xml, {
    headers: {
      "Content-Type": "application/x-apple-aspen-config",
      "Content-Disposition": `attachment; filename="Kernel.mobileconfig"`,
      "Cache-Control": "no-store"
    }
  });
}

export function installPage(code, valid) {
  const page = (body) => new Response(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Install Kernel</title>
<meta name="robots" content="noindex">
<style>
:root{--bg:#f3f4f7;--ink:#18223a;--muted:#5d6680;--card:#fff;--line:#dde1ea;--accent:#2b47c9;--mark:#ffe15a;color-scheme:light}
@media (prefers-color-scheme:dark){:root{--bg:#10131b;--ink:#e8ebf3;--muted:#9aa3ba;--card:#181c27;--line:#2a3042;--accent:#8ea2ff;color-scheme:dark}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 -apple-system,system-ui,"Segoe UI",sans-serif;
padding:max(24px,env(safe-area-inset-top)) max(18px,env(safe-area-inset-right)) 32px max(18px,env(safe-area-inset-left))}
main{max-width:480px;margin:0 auto;display:grid;gap:16px}
.brand{display:flex;align-items:center;gap:10px;font-weight:800;font-size:22px}
.brand img{width:44px;height:44px;border-radius:11px}
h1{font-size:28px;line-height:1.15;margin:4px 0 0;letter-spacing:-.02em}
.hl{background:linear-gradient(transparent 58%,var(--mark) 58%)}
.card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:16px}
ol{margin:0;padding-left:22px;display:grid;gap:10px}
.btn{display:block;text-align:center;background:var(--accent);color:#fff;text-decoration:none;font-weight:700;border-radius:14px;padding:15px 18px;font-size:17px}
@media (prefers-color-scheme:dark){.btn{color:#0e1430}}
.muted{color:var(--muted);font-size:14px}
.warn{border-left:4px solid var(--mark)}
code{font-family:ui-monospace,Menlo,monospace;font-size:14px}
</style></head><body><main>
<div class="brand"><img src="data:image/png;base64,${base64(iconPng)}" alt="">Kernel</div>
${body}
</main></body></html>`, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });

  if (!valid) return page(`<h1>This invite link isn't working</h1><p class="card">Ask the person who invited you for a new link.</p>`);
  return page(`
<h1>Install Kernel on your <span class="hl">iPhone</span></h1>
<p class="muted" style="margin:0">Takes about a minute. Use <b>Safari</b>: if this page opened inside WhatsApp, tap <b>⋯</b> or the compass icon and choose <b>Open in Safari</b> first.</p>
<a class="btn" href="/install/${esc(code)}.mobileconfig">1. Download the installer</a>
<div class="card"><ol start="2">
<li>When iPhone asks, tap <b>Allow</b>, then <b>Close</b>.</li>
<li>Open the <b>Settings</b> app and tap <b>Profile Downloaded</b> near the top. (Or go to Settings → General → VPN &amp; Device Management.)</li>
<li>Tap <b>Install</b> at the top right, enter your iPhone passcode, then tap <b>Install</b> again and <b>Done</b>.</li>
<li>The yellow <b>Kernel</b> icon is now on your Home Screen. Open it and start reading.</li>
</ol></div>
<div class="card warn"><b>Why does iPhone say “Not Verified”?</b><br>
<span class="muted">Kernel is an early beta and isn't in the App Store yet, so the installer isn't signed by Apple. It only adds the Kernel icon to your Home Screen, with your personal invite already set up. It doesn't change any other settings or give access to your phone. To remove it, delete the icon or go to Settings → General → VPN &amp; Device Management → Kernel (beta) → Remove.</span></div>
<p class="muted">On Android or a computer? Just open <a href="${esc(APP_URL + "#invite-" + code)}">your Kernel link</a>.</p>`);
}
