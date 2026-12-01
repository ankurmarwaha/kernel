# Kernel beta server

A small Cloudflare Worker that lets invited friends use Kernel's Claude features (book summaries, chapters, extract, suggestions) **without their own API key**. Your Anthropic API key is stored here as a secret. It never reaches the app or GitHub.

It also:
- limits each invite code to a daily budget of "units" (book summary 2, deep dive 3, everything else 1)
- has a daily cap for everyone together
- stores beta feedback, which you can read at `/admin/feedback`

Cloudflare's free plan is enough for a small beta. Claude usage is billed to your Anthropic account, so **set a monthly spend limit in the Anthropic Console** (Settings → Limits) as the hard stop.

## One-time setup (about 15 minutes)

Run these commands in PowerShell from this `worker` folder.

1. **Create a free Cloudflare account** at https://dash.cloudflare.com/sign-up.

2. **Install and log in**
   ```powershell
   npm install
   npx wrangler login
   ```
   A browser window opens. Approve access for Wrangler.

3. **Create the storage for usage counts and feedback**
   ```powershell
   npx wrangler kv namespace create USAGE
   ```
   Copy the `id` it prints into `wrangler.toml`, replacing `PASTE_KV_NAMESPACE_ID_HERE`.

4. **Choose invite codes.** In `wrangler.toml`, set `INVITE_CODES` to one code per friend, for example `"sam-4k2p,priya-9x7d,alex-3m8q"`. Use letters, numbers and dashes, at least 4 characters. Codes aren't secret passwords, but make them hard to guess.

5. **Add your secrets.** Each command asks you to paste a value. It isn't shown on screen or saved in any file.
   ```powershell
   npx wrangler secret put ANTHROPIC_API_KEY
   npx wrangler secret put ADMIN_TOKEN
   ```
   For `ADMIN_TOKEN`, make up a long random password. You'll use it to read feedback.

6. **Deploy**
   ```powershell
   npx wrangler deploy
   ```
   It prints your server address, like `https://kernel-beta.<your-subdomain>.workers.dev`.

7. **Connect the app.** In `../app.js`, set `BETA_SERVER` to that address, then commit and push. (Or ask Claude to do this step.)

## Invite a friend
Send them a link with their code at the end:

```
https://ankurmarwaha.github.io/kernel/#invite-sam-4k2p
```

Opening the link saves the code in their app. They can also type it in **Settings → Beta invite**.

## Read feedback and usage
```powershell
$h = @{ Authorization = "Bearer YOUR_ADMIN_TOKEN" }
Invoke-RestMethod https://kernel-beta.<your-subdomain>.workers.dev/admin/feedback -Headers $h | ConvertTo-Json -Depth 5
Invoke-RestMethod https://kernel-beta.<your-subdomain>.workers.dev/admin/usage -Headers $h
```

## Everyday changes
- **Add or remove a friend:** edit `INVITE_CODES` in `wrangler.toml`, then `npx wrangler deploy`.
- **Change limits:** edit `DAILY_UNITS` or `GLOBAL_DAILY_UNITS`, then deploy.
- **Replace your API key** (yours expires on 31 December): run `npx wrangler secret put ANTHROPIC_API_KEY` and paste the new key. No redeploy is needed.
- **Switch the beta off:** set `INVITE_CODES = ""` and deploy, or delete the Worker in the Cloudflare dashboard.

## Notes
- Usage counts use Cloudflare KV, which can lag by a few seconds, so limits are approximate. The Anthropic spend limit is the real safety net.
- On the free plan, a Worker gets a small amount of CPU time per request. Waiting for Claude doesn't count toward it. If you ever see "exceeded CPU" errors, the $5/month Workers plan removes that limit.
- Each invite code can still send any prompt of an allowed size, so only give codes to people you trust.
