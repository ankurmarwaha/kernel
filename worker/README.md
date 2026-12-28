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

4. **Choose invite codes**, one per friend, for example `sam-4k2p,priya-9x7d,alex-3m8q`: letters, numbers and dashes, at least 4 characters, hard to guess. Keep them in `invites.local.txt`, which git ignores. **Never put them in `wrangler.toml`: this repo is public.**

5. **Add your secrets.** Each command asks you to paste a value. It isn't shown on screen or saved in the repo.
   ```powershell
   npx wrangler secret put ANTHROPIC_API_KEY
   npx wrangler secret put ADMIN_TOKEN
   npx wrangler secret put INVITE_CODES
   ```
   For `ADMIN_TOKEN`, make up a long random password. You'll use it to read feedback. For `INVITE_CODES`, paste the comma-separated list.

   If PowerShell says scripts are disabled, use `npx.cmd` instead of `npx`.

6. **Deploy**
   ```powershell
   npx wrangler deploy
   ```
   It prints your server address, like `https://kernel-beta.<your-subdomain>.workers.dev`.

7. **Connect the app.** In `../app.js`, set `BETA_SERVER` to that address, then commit and push. (Or ask Claude to do this step.)

## Invite a friend
Send them a link with their code at the end:

```
https://kernelreads.com/#invite-sam-4k2p
```

Opening the link saves the code in their app. They can also type it in **Settings → Beta invite**.

## Beta report (easiest)
```powershell
node beta-report.mjs
```
Shows, per friend: days active, app opens, ideas and chapters read, books opened and finished, stashes, shares, streak, whether they installed the app, and when they were last seen. It also shows Claude usage for the last 2 days and all feedback. It uses your Cloudflare login, so no password is needed. Use `node beta-report.mjs 14` for two weeks.

To see names instead of friend1–friend5, create `names.local.txt` here (git ignores it):
```
friend1=Sam
friend2=Priya
```

People who signed in without an invite code show as `account-xxxxxx` and can be named the same way (`account-1a2b3c=Me`). Someone with both a code and an account is counted once, under their code. People with neither aren't counted.

The app sends counts only: no titles, notes or anything typed. They're linked to the invite code or account. People are told about it, they can turn it off in Settings, and deleting an account deletes its counts.

## Content the server writes
- **Daily news brief:** every day at 19:00 UTC (6 am Sydney in daylight saving). `GET /v1/brief`.
- **Weekly idea drop:** Sundays 20:00 UTC (Monday 7 am Sydney), about 70 new ideas across all subtopics, kept for 8 weeks in the app. `GET /v1/drops`. If a schedule is missed, the next request writes it.
- **Go deeper explainers:** `POST /v1/deeper`, written once per idea and cached for everyone. To pre-write them for the whole library (about $3–5 the first time): `node prewrite-deeper.mjs`.
- `library/samples.json` is the server's copy of the 32 sample ideas in `app.js`. Keep them in step if you edit the samples.

## Get feedback by email

Run `npx.cmd wrangler secret put FEEDBACK_EMAIL` and paste your address. Each new note is then emailed to you, up to 20 a day; all notes stay in the report. To stop, run `npx.cmd wrangler secret delete FEEDBACK_EMAIL`.

## Read feedback and usage with the admin password
```powershell
$h = @{ Authorization = "Bearer YOUR_ADMIN_TOKEN" }
Invoke-RestMethod https://kernel-beta.<your-subdomain>.workers.dev/admin/feedback -Headers $h | ConvertTo-Json -Depth 5
Invoke-RestMethod https://kernel-beta.<your-subdomain>.workers.dev/admin/usage -Headers $h
```

## Everyday changes
- **Add or remove a friend:** update the comma-separated line in `invites.local.txt`, then run `node set-invites.mjs`. It sends the whole list to Cloudflare without copy-and-paste and takes effect right away. Pasting by hand is easy to get wrong, and the secret is replaced, not added to.
- **iPhone installer links:** `https://kernel-beta.kernel-beta.workers.dev/install/<code>`. These work for as long as the code is in the list; they don't expire.
- **Change limits:** edit `DAILY_UNITS` or `GLOBAL_DAILY_UNITS`, then deploy.
- **Replace your API key** (yours expires on 31 December): run `npx wrangler secret put ANTHROPIC_API_KEY` and paste the new key. No redeploy is needed.
- **Switch the beta off:** set the `INVITE_CODES` secret to a single dash (`-`), or delete the Worker in the Cloudflare dashboard.

## Notes
- Usage counts use Cloudflare KV, which can lag by a few seconds, so limits are approximate. The Anthropic spend limit is the real safety net.
- On the free plan, a Worker gets a small amount of CPU time per request. Waiting for Claude doesn't count toward it. If you ever see "exceeded CPU" errors, the $5/month Workers plan removes that limit.
- Each invite code can still send any prompt of an allowed size, so only give codes to people you trust.

## Daily nudges and visit totals

- Database: D1 `kernel-data` (tables in `schema.sql`). Apply it with `npx.cmd wrangler d1 execute kernel-data --remote --file schema.sql`.
- `src/nudge.js`: one notification a day at the reader's own time, sent by the half-hourly schedule. The words are chosen on the device (`sw.js`). `set-vapid.mjs` made the signing key once; making a new one turns off everyone's nudge until they next open Kernel.
- Cloudflare's free plan allows 50 outgoing requests per run, so at most about 120 people can share the same time slot (40 a run, three runs). Raise `PER_RUN` after moving to the paid plan.
- `src/hits.js`: anonymous daily totals. Share links such as `https://kernelreads.com/welcome?from=reddit` to see where visitors come from (allowed names are listed in the file).
- Test both with `node nudge.test.mjs`. See the numbers with `node beta-report.mjs`.
