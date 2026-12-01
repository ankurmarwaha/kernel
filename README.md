# Kernel

Bite-sized ideas from books, articles and talks. Stash the ones you like, keep a daily reading streak, and turn your own reading into idea cards with Claude.

Kernel is an installable web app (PWA). Open it on your phone and add it to your home screen.

## Features

- **Feed** of short idea cards, ordered by your interests, with search and topic filters
- **Focus reader**: one card at a time; swipe left for the next card
- **Stashes**: collections you can create, rename and review
- **Daily goal and streak**, plus a 12-week activity heatmap
- **Books**: type any nonfiction title and Claude writes a 5-minute summary (big picture, 6–8 key ideas, actions to try, who it's for, limits). It can also suggest books by category, and you can paste your own notes for less famous books
- **Chapters**: look up a book's chapters, pick one from a dropdown and read a 2-minute summary or a 10-minute deep dive. Paste text from your own copy for the most faithful version
- **Kernel library**: 20 ready-made summaries in `library/*.json` (investing, habits and the brain, time management, self-help, psychology, leadership), with chapter guides for The Intelligent Investor and Atomic Habits. They work without an API key
- **Share as image**: turn any idea into a 1080×1350 image for WhatsApp, Instagram or LinkedIn
- **Daily reminder**: adds a repeating event to the phone's calendar
- **Beta**: invite links (`#invite-CODE`), a feedback form and a small server in `worker/` so friends can use Claude without an API key. See `worker/README.md`
- **Your own categories**: add topics like Stoicism or Real estate in Settings
- **Extract**: paste an article and Claude turns it into idea cards
- **Works offline** once installed; back up and restore your data as JSON

## AI extraction

The installed app calls the Claude API with your own Anthropic API key, which you add in **Settings**. The key is stored only on your device and sent only to `api.anthropic.com`. Each extraction costs a few cents. This setup is meant for personal use. Don't share a build that has a key in it.

## Files

| File | Purpose |
|---|---|
| `index.html` | Installable app shell |
| `kernel.html` | The same app as a Claude artifact (AI runs on the viewer's Claude account) |
| `app.js`, `app.css` | All app logic and styles, shared by both |
| `manifest.webmanifest`, `sw.js`, `icons/` | Install metadata, offline cache and icons |

## Run locally

```
python -m http.server 8765
```

Then open http://localhost:8765.

When you change app files, bump `VERSION` in `sw.js` so installed copies update.
