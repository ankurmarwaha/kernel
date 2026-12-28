/* Kernel: bite-sized ideas, stashes and streaks.
   Runs two ways:
   - inside Claude (artifact): AI extraction uses the viewer's Claude account via claude.use("sample")
   - as an installed web app: AI extraction uses the owner's own Anthropic API key, stored on the device */
(() => {
  "use strict";

  const IN_CLAUDE = typeof window.claude?.use === "function";
  const SDK_URL = "https://cdn.jsdelivr.net/npm/@anthropic-ai/sdk@1.9.0/+esm";
  const MODEL = "claude-opus-5-5";
  // Set after deploying /worker (see worker/README.md), e.g. "https://kernel-beta.yourname.workers.dev"
  // On localhost, localStorage "kernel-dev-server" (e.g. "http://localhost:8787") points the app at a local `wrangler dev` server.
  const DEV_SERVER = (() => { try { return /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? localStorage.getItem("kernel-dev-server") : null; } catch (e) { return null; } })();
  const BETA_SERVER = DEV_SERVER || "https://kernel-beta.kernel-beta.workers.dev";
  const APP_URL = "https://kernelreads.com/";
  // The beta started at this address. Browsers keep data per address, so people there get a "Move to kernelreads.com" handoff.
  const OLD_HOST = location.hostname === "ankurmarwaha.github.io";
  // Shown at the bottom of Settings so people can tell which version they have. Keep in step with sw.js VERSION.
  const APP_VERSION = "29 · 28 Dec 2026";

  // Built-in categories. People can add their own in Settings (stored in S.categories).
  const BASE_TOPICS = ["Investing & Money", "Self-help", "Time management", "Brain & Habits", "Psychology", "Health", "Communication", "Leadership", "Learning", "Creativity"];
  const TOPIC_RENAME = { "Money": "Investing & Money", "Productivity": "Time management" }; // from version 1
  const renameTopic = (t) => TOPIC_RENAME[t] || t;
  let TOPICS = [...BASE_TOPICS];
  // Subtopics for each built-in topic. Ideas carry one in `sub`. Custom topics have none.
  // (Current Affairs uses the news sections as its subtopics; see NEWS_SECTIONS.)
  const SUBTOPICS = {
    "Investing & Money": ["Investing basics", "Markets & economy", "Personal finance", "Money mindset", "Property & retirement"],
    "Self-help": ["Mindset", "Purpose & meaning", "Resilience", "Personal effectiveness"],
    "Time management": ["Productivity", "Focus & deep work", "Planning & systems", "Priorities & saying no"],
    "Brain & Habits": ["Habits", "Neuroscience & rewiring", "Willpower & motivation", "Attention"],
    "Psychology": ["Decision-making", "Biases", "Persuasion", "Emotions & happiness"],
    "Health": ["Fitness", "Nutrition & hydration", "Sleep", "Mental health"],
    "Communication": ["Conversations", "Writing & clarity", "Listening", "Feedback"],
    "Leadership": ["Leading teams", "Ownership", "Delegation", "Culture & trust"],
    "Learning": ["Study methods", "Memory", "Skill building"],
    "Creativity": ["Idea generation", "Creative process"]
  };
  const subsOf = (topic) => SUBTOPICS[topic] || [];
  const subKey = (topic, sub) => `${topic}›${sub}`;
  const subOn = (topic, sub) => !sub || !(S.subMuted || []).includes(subKey(topic, sub));
  const validSub = (topic, sub) => subsOf(topic).includes(sub) ? sub : null;
  const subtopicGuide = () => Object.entries(SUBTOPICS).map(([t, subs]) => `${t}: ${subs.join(", ")}`).join("\n");

  // Subtopic for each sample idea below, in the same order (s1..s32).
  const SAMPLE_SUBS = [
    "Productivity", "Productivity", "Focus & deep work", "Planning & systems",
    "Biases", "Biases", "Biases", "Decision-making",
    "Investing basics", "Personal finance", "Personal finance", "Personal finance",
    "Fitness", "Sleep", "Nutrition & hydration", "Fitness",
    "Writing & clarity", "Listening", "Conversations", "Feedback",
    "Memory", "Study methods", "Study methods", "Skill building",
    "Idea generation", "Idea generation", "Creative process", "Creative process",
    "Leading teams", "Culture & trust", "Culture & trust", "Delegation"
  ];
  // Original sample ideas, written for this app.
  const SAMPLE = [
    ["Productivity", "Work expands to fill the time you give it", "If a task has a week, it tends to take a week. Give small tasks short, explicit deadlines, like 25 minutes for an email batch, and you will often finish in that window without losing quality.", "Parkinson's law"],
    ["Productivity", "Decide once, not every morning", "Every small choice draws on the same limited focus. Turn recurring decisions into defaults: a fixed time for workouts, a standard lunch, a set day for planning. Save your deliberate thinking for choices that change.", "Decision defaults"],
    ["Productivity", "Do the hard thing before checking messages", "Inboxes fill your morning with other people's priorities. Spend the first 60 to 90 minutes on one task that moves your main goal forward, then open email and chat. The urgent things will still be there.", "Deep work blocks"],
    ["Productivity", "Name the next physical action", "“Plan the trip” is a project, not a task, so it sits on your list untouched. Rewrite it as the very next visible step, like “Text Sam to pick dates.” Clear actions are much easier to start.", "Next actions"],
    ["Psychology", "Unfinished tasks stay on your mind", "Open loops keep nagging at your attention until they are closed or written down. Before you stop working, jot the next concrete step for each open task. Your mind treats the loop as handled and lets go.", "Zeigarnik effect"],
    ["Psychology", "We judge by what comes to mind easily", "Vivid, recent or widely reported events feel more common than they are. Before estimating a risk, ask what the base rate actually is rather than how many examples you can recall.", "Availability heuristic"],
    ["Psychology", "Losses feel about twice as strong as gains", "Losing $50 stings more than finding $50 pleases. That imbalance makes us hold bad investments and avoid useful risks. Ask yourself: if I didn't already own this, would I choose it today?", "Loss aversion"],
    ["Psychology", "Your future self is a stranger", "People often treat their future self like someone else, which is why saving and exercise get postponed. Picture a specific day ten years from now in detail. Concrete images make future rewards feel real.", "Future self-continuity"],
    ["Money", "Small fees compound just like returns", "A 1% yearly fee sounds tiny, but over 30 years it can take roughly a quarter of an investment's final value. When comparing funds or accounts, look at the ongoing fee first, then the headline return.", "Compounding costs"],
    ["Money", "Pay yourself first, automatically", "Saving whatever is left at the end of the month usually means saving nothing. Set an automatic transfer on payday so the money moves before you see it. You adapt to spending what remains.", "Automatic saving"],
    ["Money", "Price purchases in hours of work", "A $120 gadget feels different when you know it costs six hours of your working time after tax. Converting big prices into hours makes it easier to judge whether something is really worth it to you.", "Time-cost pricing"],
    ["Money", "Wait 48 hours before non-essential buys", "Many impulse purchases lose their appeal after a short delay. Add items to a list with the date, and only buy if you still want them two days later. You keep what you value and skip the rest.", "Cooling-off rule"],
    ["Health", "A short walk after meals steadies energy", "Ten to fifteen minutes of light walking after eating helps your muscles use glucose, which smooths the post-meal slump. It is one of the easiest habits to attach to something you already do every day.", "Post-meal activity"],
    ["Health", "Consistent wake times beat long lie-ins", "Your body clock sets itself mostly by when you get up and see daylight. Waking at the same time every day, weekends included, makes falling asleep at night easier than trying to catch up on sleep.", "Circadian anchoring"],
    ["Health", "Keep water where your hands already are", "People drink more when water is visible and within reach. Put a filled bottle on your desk and by your bed. Changing what is easy works better than relying on remembering.", "Environment design"],
    ["Health", "Strength training protects you as you age", "Muscle mass declines steadily from middle age unless you use it. Two short sessions a week of squats, push-ups or rows help keep you strong, steady on your feet and independent for longer.", "Resistance training"],
    ["Communication", "Lead with the conclusion, then the reasons", "Busy readers decide in the first two lines whether to keep going. Put your answer or request first, then the supporting points. If they stop early, they still got the part that matters.", "Bottom line up front"],
    ["Communication", "Repeat back what you heard before replying", "A one-line summary of the other person's point, like “So the main worry is the deadline?”, shows you listened and catches misunderstandings early. Disagreements shrink when people feel understood first.", "Reflective listening"],
    ["Communication", "Ask what a good outcome looks like", "Meetings drift when people want different things. Open with “What would make this time well spent?” You learn the real goal in a minute and can steer the rest of the conversation toward it.", "Outcome framing"],
    ["Communication", "Praise specifics, not traits", "“You're so smart” is pleasant but vague. “The way you split that report into three questions made it easy to follow” tells people exactly what to repeat, and it feels more sincere.", "Specific feedback"],
    ["Learning", "Spread practice out to remember more", "Reviewing material across several days beats one long cram session, even with the same total time. Each gap forces your brain to retrieve the memory, which makes it sturdier. Review new notes after 1 day, 3 days and 1 week.", "Spacing effect"],
    ["Learning", "Explain it simply to find the gaps", "Try teaching a concept in plain words, as if to a curious twelve-year-old. The places where you reach for jargon or wave your hands are exactly where your understanding is thin. Go back to the source for those parts.", "Teach to learn"],
    ["Learning", "Test yourself instead of rereading", "Rereading feels productive because the material looks familiar, but recognition is not recall. Close the book and write down what you remember, then check. The effort of retrieving is what builds memory.", "Retrieval practice"],
    ["Learning", "Mix problem types when you practise", "Doing ten of the same exercise in a row feels smooth but teaches less. Shuffle different kinds of problems together so you have to choose the method each time, which is the skill real tests demand.", "Interleaving"],
    ["Creativity", "Quantity leads to quality", "When you aim for many ideas, the good ones show up more often than when you wait for one perfect idea. Set a target, like 20 headlines in 10 minutes, and judge them only afterwards.", "Idea quotas"],
    ["Creativity", "Constraints make ideas easier to find", "A blank page offers too many directions at once. Add a limit, like a 50-word story or a three-colour palette, and your brain has edges to push against. Limits narrow the search and spark invention.", "Creative constraints"],
    ["Creativity", "Step away to let ideas incubate", "After working hard on a problem, a walk or shower often brings the answer. Your mind keeps connecting pieces in the background once you stop forcing it. Load up on the problem, then deliberately take a break.", "Incubation"],
    ["Creativity", "Steal structures, not content", "Borrow the shape of something that works, like the pacing of a favourite talk or the layout of a well-designed page, then fill it with your own material. It's a reliable way to start without copying.", "Borrowed structure"],
    ["Leadership", "Explain the why behind every request", "People do better work when they understand the purpose, because they can make good calls you didn't foresee. Add one sentence of context to each task: who it's for and what problem it solves.", "Commander's intent"],
    ["Leadership", "Disagree in private, align in public", "Debate decisions openly within the team, but once a call is made, support it together. Mixed signals in front of others erode trust faster than any single wrong decision.", "Disagree and commit"],
    ["Leadership", "Make it safe to bring bad news early", "If people get blamed for problems, they hide them until they are huge. Thank the person who raises an issue, then focus on the fix. Early warnings are the cheapest problems you will ever solve.", "Psychological safety"],
    ["Leadership", "Delegate outcomes, not steps", "Handing someone a checklist makes them a pair of hands. Describe the result you need and the limits they must respect, then let them choose how. They grow, and you get your time back.", "Outcome delegation"]
  ].map(([topic, title, body, src], i) => ({ id: "s" + (i + 1), topic: renameTopic(topic), sub: SAMPLE_SUBS[i] || null, title, body, source: "Concept · " + src }));

  const EXAMPLE_TEXT = `Most people try to build habits by relying on motivation, but motivation is unreliable. It rises and falls with mood, sleep and stress. A better approach is to design your environment so the habit becomes the easy default.

Start by making the habit tiny. If you want to read more, commit to one page a night rather than a chapter. A tiny habit is hard to skip, and once you start you often do more.

Next, attach the new habit to an existing routine. "After I pour my morning coffee, I will write three lines in my journal." The existing routine acts as a reliable trigger.

Finally, remove friction for good habits and add friction for bad ones. Leave your running shoes by the door. Log out of social apps so opening them takes a few extra steps. Small changes in effort lead to large changes in behaviour over time.`;

  // ---------- storage (per device, best effort) ----------
  const KEY = "kernel-app-v2";
  const defaults = () => ({
    onboarded: false, topicsAsked: true, quick: false, nudge: null, nudgeDismissed: false, interests: [], goal: 5, theme: "system",
    read: {}, review: {}, reviewDays: {}, badges: {}, stash: { "Saved": [] }, mine: [], days: {}, streak: 0, lastDay: null,
    apiKey: "", installDismissed: false,
    categories: [], books: [], booksDone: {}, bookChecks: {}, libState: {}, inviteCode: "", welcomeSeen: false,
    statsOn: true, statsPending: {}, statsLastSent: 0, statsNoticeSeen: false, lastOpenAt: 0, brief: null, newsKept: {}, reelHintSeen: false,
    newsOn: true, newsChoiceMade: false, newsPlace: "first", newsMuted: [], subMuted: [], affinity: {}, affinityDay: null, drops: null, deepCache: {}, lastChoice: null
  });
  let S = defaults();
  try {
    const raw = localStorage.getItem(KEY) || localStorage.getItem("kernel-proto-v1");
    if (raw) S = Object.assign(defaults(), JSON.parse(raw));
  } catch (e) {}
  let afterSave = () => {}; // set by the accounts code: marks changes for sync
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} afterSave(); };
  function migrate() {
    S.interests = [...new Set(S.interests.map(renameTopic))];
    S.mine.forEach(i => { i.topic = renameTopic(i.topic); });
    for (const k of ["review", "reviewDays", "badges"]) if (!S[k] || typeof S[k] !== "object") S[k] = {};
    if (!Array.isArray(S.categories)) S.categories = [];
    if (!Array.isArray(S.books)) S.books = [];
  }
  function refreshTopics() {
    TOPICS = [...BASE_TOPICS, ...S.categories.filter(c => !BASE_TOPICS.includes(c))];
  }
  migrate(); refreshTopics(); save();

  // New visitors see the home page (welcome.html) first. The app opens straight away for anyone who has
  // started, is signed in, installed it, or followed a link (#start, #signin, shared ideas, moves, invites).
  {
    let hasAccount = false;
    try { hasAccount = !!localStorage.getItem("kernel-account-v1"); } catch (e) {}
    const standalone = window.matchMedia?.("(display-mode: standalone)").matches || navigator.standalone === true;
    if (!IN_CLAUDE && !OLD_HOST && !S.onboarded && !hasAccount && !standalone && location.protocol !== "file:"
        && !/^#(start|signin|open-|move-|invite-|read-)/.test(location.hash)) {
      location.replace("welcome.html" + location.search);
      return;
    }
  }

  // ---------- dates ----------
  const ymd = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  const dayKey = (offset = 0) => { const d = new Date(); d.setDate(d.getDate() + offset); return ymd(d); };
  const today = () => dayKey(0);
  const liveStreak = () => (S.lastDay === today() || S.lastDay === dayKey(-1)) ? S.streak : 0;
  const readToday = () => S.days[today()] || 0;

  // ---------- ideas ----------
  const bookIdeas = (b) => (b.ideas || []).map((x, i) => ({
    id: b.id + "-" + i, topic: b.category, sub: validSub(b.category, x.sub), title: x.title, body: x.body,
    source: `Book · ${b.title}${b.author ? " by " + b.author : ""}`, book: b.id
  }));
  // ---------- starter library (library/*.json, written ahead of time, no API calls) ----------
  const LIB_FILES = ["library/investing.json", "library/brain-habits.json", "library/time-management.json", "library/self-help.json"];
  let LIB = [], libLoaded = false;
  // Library books are shared read-only data. Chapter lists and summaries a person adds are kept in S.libState.
  function wrapLib(raw) {
    const o = { ...raw };
    delete o.chapters; delete o.chapterSums;
    const st = () => (S.libState[raw.id] ||= {});
    Object.defineProperty(o, "chapters", {
      enumerable: true, configurable: false,
      get: () => { const s = S.libState[raw.id]; return s && "chapters" in s ? s.chapters : raw.chapters; },
      set: (v) => { st().chapters = v; }
    });
    Object.defineProperty(o, "chapterSums", {
      enumerable: true, configurable: false,
      get: () => { const s = st(); if (!s.chapterSums) s.chapterSums = JSON.parse(JSON.stringify(raw.chapterSums || {})); return s.chapterSums; },
      set: (v) => { st().chapterSums = v; }
    });
    return o;
  }
  async function loadLibrary() {
    try {
      const parts = await Promise.all(LIB_FILES.map(f => fetch(f).then(r => r.ok ? r.json() : []).catch(() => [])));
      LIB = parts.flat().filter(b => b && b.id && Array.isArray(b.ideas)).map(b => wrapLib({ ...b, category: renameTopic(b.category) }));
    } catch (e) { LIB = []; }
    libLoaded = true; render();
  }
  const allBooks = () => [...S.books, ...LIB];
  // Weekly ideas written by the server (see loadDrops). "New" for 8 days after they arrive.
  const dropIdeas = () => (S.drops?.ideas || []).map(x => ({ ...x, sub: validSub(x.topic, x.sub), drop: true, isNew: Date.now() - Date.parse(x.week) < 8 * 864e5 }));
  const allIdeas = () => [...S.mine, ...allBooks().flatMap(bookIdeas), ...dropIdeas(), ...SAMPLE];
  const ideaById = (id) => id.startsWith("news-") ? (S.newsKept?.[id] || briefStories().find(n => n.id === id)) : allIdeas().find(i => i.id === id);
  const isStashed = (id) => Object.values(S.stash).some(list => list.includes(id));
  const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

  // ---------- learning feed: interest scores from what you do ----------
  // Scores live on this phone only (S.affinity), per topic and per "Topic›Subtopic". They fade slowly
  // (3% a day) so the feed follows what you're into now. Signals and weights:
  //   read +1 · read for 8+ seconds +1 more · stash +3 · share +3 · open full article +2
  //   swiped past in under 1.2 seconds −0.5 · More like this +6 · Less like this −6
  const AFF_MIN = -20, AFF_MAX = 30, AFF_DECAY = 0.97;
  const affKeys = (item) => {
    if (!item) return [];
    if (item.kind === "news") return ["Current Affairs", subKey("Current Affairs", item.topic)];
    return [item.topic, ...(item.sub ? [subKey(item.topic, item.sub)] : [])];
  };
  function decayAffinity() {
    const d = today();
    if (!S.affinityDay) { S.affinityDay = d; return; }
    const days = Math.round((Date.parse(d) - Date.parse(S.affinityDay)) / 864e5);
    if (days <= 0) return;
    const f = Math.pow(AFF_DECAY, Math.min(days, 365));
    for (const k of Object.keys(S.affinity)) { S.affinity[k] = Math.round(S.affinity[k] * f * 100) / 100; if (Math.abs(S.affinity[k]) < 0.2) delete S.affinity[k]; }
    S.affinityDay = d;
  }
  function learn(item, delta) {
    const keys = affKeys(item);
    if (!keys.length || !delta) return;
    decayAffinity();
    for (const k of keys) S.affinity[k] = Math.max(AFF_MIN, Math.min(AFF_MAX, (S.affinity[k] || 0) + delta));
    save();
  }
  const learnById = (id, delta) => learn(ideaById(id), delta);
  // How much to move an item up (positive) or down (negative) in the ranking: topic counts a little, subtopic more.
  function affinityBoost(item) {
    const [topicKey, subKeyed] = affKeys(item);
    const v = 2 * (S.affinity[topicKey] || 0) + 4 * (subKeyed ? (S.affinity[subKeyed] || 0) : 0);
    return Math.max(-80, Math.min(80, v));
  }

  // Daily order: your own new ideas, then your interests, then the rest; shuffled per day; read ones sink.
  // What you engage with rises; what you skip or mark "less like this" sinks.
  function orderedIdeas(list) {
    const t = today();
    // Your topics first; within them, subtopics you switched off drop back towards the general pool.
    const pref = (i) => i.mine ? 0 : !S.interests.includes(i.topic) ? 200 : subOn(i.topic, i.sub) ? 100 : 170;
    const score = (i) => (S.read[i.id] ? 1000 : 0) + pref(i) + (i.book ? -50 : 0) + (i.isNew ? -40 : 0) - affinityBoost(i) + (hash(i.id + t) % 97);
    return [...list].sort((a, b) => score(a) - score(b));
  }

  function markRead(id, opts = {}) {
    if (S.read[id]) { if (!opts.onlyAdd) { delete S.read[id]; save(); } return; }
    S.read[id] = today();
    hit("read");
    track(id.startsWith("news-") ? "newsRead" : /-ch\d+$/.test(id) ? "chapterReads" : "ideasRead");
    learnById(id, 1);
    const t = today();
    if (S.lastDay !== t) { S.streak = (S.lastDay === dayKey(-1)) ? S.streak + 1 : 1; S.lastDay = t; }
    S.days[t] = (S.days[t] || 0) + 1;
    save();
    if (S.days[t] === S.goal) { track("goalMet"); toast("Daily goal reached. See you tomorrow."); buzz([20, 40, 20]); }
    checkBadges();
  }

  function applyTheme() {
    const root = document.documentElement;
    if (S.theme === "system") { if (!IN_CLAUDE) root.removeAttribute("data-theme"); }
    else root.setAttribute("data-theme", S.theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = getComputedStyle(document.body).backgroundColor || "#f3f4f7";
  }

  // ---------- DOM helpers (text only, never markup) ----------
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "style") el.setAttribute("style", v);
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k === "value") el.value = v;
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const k of kids.flat(4)) if (k != null && k !== false) el.append(k instanceof Node ? k : String(k));
    return el;
  }
  const ICONS = {
    news: '<path d="M4 5h13v14H6a2 2 0 0 1-2-2z"/><path d="M17 9h3v8a2 2 0 0 1-2 2M8 9h5M8 13h5"/>',
    recall: '<path d="M4 12a8 8 0 1 0 2.6-5.9L4 8.5"/><path d="M4 4v4.5h4.5M12 8v4.5l3 2"/>',
    chevDown: '<path d="M6 9l6 6 6-6"/>',
    arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    stash: '<path d="M6 3h12v18l-6-4-6 4z"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7"/>',
    share: '<path d="M12 3v13M7 8l5-5 5 5M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    play: '<path d="M7 4.5v15l12-7.5z"/>',
    left: '<path d="M15 5l-7 7 7 7"/>',
    right: '<path d="M9 5l7 7-7 7"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    download: '<path d="M12 4v12M7 11l5 5 5-5M5 20h14"/>',
    down: '<path d="M6 9l6 6 6-6"/>',
    thumbUp: '<path d="M7 10v11H4V10zM7 10l4-7a2 2 0 0 1 3 2l-1 5h5.5a2 2 0 0 1 2 2.4l-1.4 7A2 2 0 0 1 17.1 21H7"/>',
    thumbDown: '<path d="M7 14V3H4v11zM7 14l4 7a2 2 0 0 0 3-2l-1-5h5.5a2 2 0 0 0 2-2.4l-1.4-7A2 2 0 0 0 17.1 3H7"/>'
  };
  function icon(name) {
    const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("fill", "none"); s.setAttribute("stroke", "currentColor");
    s.setAttribute("stroke-width", "2"); s.setAttribute("stroke-linecap", "round"); s.setAttribute("stroke-linejoin", "round");
    s.setAttribute("class", "i"); s.setAttribute("aria-hidden", "true");
    s.innerHTML = ICONS[name];
    return s;
  }
  const buzz = (p) => { try { navigator.vibrate?.(p); } catch (e) {} };

  let toastTimer;
  function toast(msg) {
    document.querySelector(".toast")?.remove();
    const t = h("div", { class: "toast", role: "status" }, msg);
    document.body.append(t);
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.remove(), 2400);
  }

  const readSecs = (idea) => Math.max(10, Math.round((idea.title + " " + idea.body).split(/\s+/).length / 200 * 60 / 5) * 5);

  async function shareIdea(idea, copyOnly) {
    const text = `${idea.title}\n\n${idea.body}\n\n${idea.source || ""}`.trim();
    if (!copyOnly && !IN_CLAUDE && navigator.share) {
      try { await navigator.share({ title: idea.title, text }); return; } catch (e) { if (e?.name === "AbortError") return; }
    }
    try { await navigator.clipboard.writeText(text); toast("Copied to clipboard"); }
    catch (e) { toast("Couldn't copy. Select the text to copy it."); }
  }

  function deleteIdea(id) {
    S.mine = S.mine.filter(i => i.id !== id);
    for (const k of Object.keys(S.stash)) S.stash[k] = S.stash[k].filter(x => x !== id);
    delete S.read[id];
    save(); toast("Idea deleted"); render();
  }

  // Topic colours for the small dot on cards.
  const TOPIC_COLORS = { "Investing & Money": "#1f8a5b", "Self-help": "#2b47c9", "Time management": "#0e7490", "Brain & Habits": "#c2410c", "Psychology": "#7c3aed", "Health": "#be185d", "Communication": "#0369a1", "Leadership": "#4d7c0f", "Learning": "#a16207", "Creativity": "#db2777" };
  const topicColor = (idea) => idea.kind === "news" ? "var(--accent)" : (TOPIC_COLORS[idea.topic] || "var(--muted)");
  // Opens one idea in the reader; the endless reader carries on with more after it.
  function openIdea(idea) {
    openReader([idea], idea.kind === "news" ? "Today's news" : (idea.sub || idea.topic || "Ideas for you"), { endless: true });
  }
  // An idea card. In grids it shows the topic, title, three lines and the source; clicking it opens the reader.
  // opts.preview: the full text with no actions (Extract's preview). opts.inBook: inside a book page.
  function card(idea, opts = {}) {
    const read = !!S.read[idea.id];
    const stashed = isStashed(idea.id);
    const tag = idea.kind === "news" ? "News" : idea.shared ? "Shared" : idea.mine ? "Yours" : idea.isNew ? "New" : idea.book && !opts.inBook ? "Book" : "";
    const meta = (tag ? tag + " · " : "") + readSecs(idea) + " sec";
    let armed = false;
    const acts = opts.preview ? null : [
      canGoDeeper() ? h("button", { class: "ib", "aria-label": "Go deeper", title: "Go deeper", onclick: () => openDeeper(idea) }, icon("down")) : null,
      h("button", { class: "ib" + (stashed ? " on" : ""), "aria-label": stashed ? "Stashed: change stashes" : "Stash", title: stashed ? "Stashed" : "Stash", onclick: () => openStashSheet(idea.id) }, icon("stash")),
      h("button", { class: "ib", "aria-label": "Share", title: "Share", onclick: () => openShareSheet(idea) }, icon("share")),
      idea.mine ? h("button", { class: "ib", "aria-label": "Delete this idea", title: "Delete", onclick: (e) => {
        if (armed) return deleteIdea(idea.id);
        armed = true; const b = e.currentTarget; b.style.color = "var(--warn)"; b.style.borderColor = "var(--warn)"; b.title = "Click again to delete"; toast("Tap the bin again to delete");
        setTimeout(() => { armed = false; b.style.color = ""; b.style.borderColor = ""; }, 3000);
      } }, icon("trash")) : null
    ];
    return h("article", { class: "card" + (opts.preview ? "" : " compact") + (read && !opts.preview ? " read" : ""),
      onclick: opts.preview ? null : (e) => { if (!e.target.closest("button, a, input")) openIdea(idea); } },
      h("div", { class: "card-top" }, h("span", { class: "tdot", style: `background:${topicColor(idea)}`, "aria-hidden": "true" }), h("span", { class: "card-topic" }, idea.topic + (idea.sub ? " · " + idea.sub : "")), h("span", { class: "card-meta" }, meta)),
      h("h3", null, opts.preview ? idea.title : h("button", { class: "card-open", onclick: () => openIdea(idea) }, stashed ? h("span", { class: "hl" }, idea.title) : idea.title)),
      h("p", null, idea.body),
      h("div", { class: "card-foot2" }, h("span", { class: "card-src" }, (idea.source || "").replace(/^Book · /, "")), acts));
  }

  // Stashed news must outlive the daily brief, so keep a copy of the story.
  function keepNews(id) {
    if (!id.startsWith("news-") || S.newsKept[id]) return;
    const n = briefStories().find(x => x.id === id);
    if (n) S.newsKept[id] = n;
  }

  // ---------- stash sheet ----------
  function openStashSheet(id, onClose) {
    const close = () => { scrim.remove(); document.removeEventListener("keydown", esc); onClose ? onClose() : render(); };
    const esc = (e) => { if (e.key === "Escape") close(); };
    const list = h("div");
    const draw = () => {
      list.replaceChildren(...Object.keys(S.stash).map((name, i) => {
        const cid = "stash-c" + i;
        return h("label", { class: "check-row", for: cid },
          h("input", { type: "checkbox", id: cid, checked: S.stash[name].includes(id), onchange: (e) => {
            const arr = S.stash[name];
            if (e.target.checked) { if (!arr.includes(id)) { arr.unshift(id); keepNews(id); track("stashes"); learnById(id, 3); } buzz(10); } else S.stash[name] = arr.filter(x => x !== id);
            save();
          } }), name, h("span", { class: "hint", style: "margin-left:auto" }, String(S.stash[name].length)));
      }));
    };
    draw();
    const input = h("input", { id: "newColl", placeholder: "New stash, e.g. Morning routine", maxlength: "40", autocomplete: "off" });
    const form = h("form", { class: "row", onsubmit: (e) => {
      e.preventDefault();
      const name = input.value.trim();
      if (!name) return;
      if (!S.stash[name]) S.stash[name] = [];
      if (!S.stash[name].includes(id)) { S.stash[name].unshift(id); keepNews(id); track("stashes"); learnById(id, 3); }
      input.value = ""; save(); draw(); buzz(10);
    } }, h("div", { class: "field", style: "flex:1;margin:0;min-width:0" }, input), h("button", { class: "btn ghost", type: "submit" }, "Add"));
    const scrim = h("div", { class: "scrim", onclick: (e) => { if (e.target === scrim) close(); } },
      h("div", { class: "sheet", role: "dialog", "aria-modal": "true", "aria-label": "Stash idea" },
        h("h4", null, "Stash this idea"), list, form, h("button", { class: "btn block", onclick: close }, "Done")));
    document.body.append(scrim);
    document.addEventListener("keydown", esc);
  }

  // ---------- daily news brief (cached on the beta server, written once a day) ----------
  const BRIEF_MAX_AGE_H = 36;
  const NEWS_SECTIONS = ["World", "Business & Markets", "Tech & Science", "Health", "Australia"];
  const briefFresh = () => { const b = S.brief; return !!b?.stories?.length && Date.now() - Date.parse(b.generatedAt) <= BRIEF_MAX_AGE_H * 36e5; };
  // Today's stories the person has chosen to see: nothing if the brief is off, and no muted sections.
  const briefStories = () => allBriefStories().filter(s => S.newsOn !== false && !(S.newsMuted || []).includes(s.topic));
  const allBriefStories = () => {
    const b = S.brief;
    if (!briefFresh()) return [];
    return b.stories.map(s => ({
      id: `news-${b.id}-${s.id}`, kind: "news", topic: s.section, title: s.headline, body: s.summary,
      why: s.why, source: s.source, url: /^https:\/\//.test(s.url) ? s.url : "", publishedAt: s.publishedAt,
      ideaId: s.ideaId, ideaReason: s.ideaReason
    }));
  };
  // Weekly ideas from the server: fetched at most every 6 hours, kept on the phone for offline reading.
  async function loadDrops() {
    if (IN_CLAUDE || !BETA_SERVER) return;
    if (S.drops?.fetchedAt && Date.now() - S.drops.fetchedAt < 6 * 36e5) return;
    try {
      const r = await fetch(BETA_SERVER.replace(/\/$/, "") + "/v1/drops", { cache: "no-cache" });
      if (!r.ok) return;
      const data = await r.json();
      const ideas = (Array.isArray(data?.ideas) ? data.ideas : []).filter(x => x && /^w\d{8}-\d+$/.test(x.id) && x.title && x.body && TOPICS.includes(x.topic)).slice(0, 700);
      const before = (S.drops?.ideas || []).length;
      S.drops = { fetchedAt: Date.now(), ideas };
      save(); if (ideas.length !== before) render();
    } catch (e) { /* offline: keep what we have */ }
  }

  // "Go deeper": a 2-minute explainer, written once on the server and shared by everyone (instant after the first).
  // Your own ideas need an invite code. Explainers are also kept on this phone.
  const canGoDeeper = () => !IN_CLAUDE && !!BETA_SERVER;
  async function fetchDeeper(item, signal) {
    if (S.deepCache?.[item.id]) return S.deepCache[item.id];
    const r = await fetch(BETA_SERVER.replace(/\/$/, "") + "/v1/deeper", {
      method: "POST", signal,
      headers: aiHeaders(),
      body: JSON.stringify({ id: item.id, title: item.title, body: item.body, topic: item.topic, sub: item.sub || "", source: item.source || "" })
    });
    let data = null; try { data = await r.json(); } catch (e) {}
    if (!r.ok || data?.error) throw { code: data?.error?.code || "upstream" };
    S.deepCache = S.deepCache || {};
    const keys = Object.keys(S.deepCache); if (keys.length > 80) delete S.deepCache[keys[0]];
    S.deepCache[item.id] = data; save();
    return data;
  }
  // Ideas related to this one: same book first, then same subtopic, then same topic. Unread first.
  function relatedTo(item, n = 3) {
    if (item.kind === "news") { const i = item.ideaId && ideaById(item.ideaId); return i ? [i] : []; }
    const pool = orderedIdeas(allIdeas()).filter(x => x.id !== item.id);
    const pick = [];
    for (const test of [x => item.book && x.book === item.book, x => item.sub && x.topic === item.topic && x.sub === item.sub, x => x.topic === item.topic]) {
      for (const x of pool) { if (pick.length >= n) break; if (!pick.includes(x) && test(x) && !S.read[x.id]) pick.push(x); }
    }
    return pick.slice(0, n);
  }

  async function loadBrief() {
    if (IN_CLAUDE || !BETA_SERVER) return;
    try {
      const r = await fetch(BETA_SERVER.replace(/\/$/, "") + "/v1/brief", { cache: "no-cache" });
      if (!r.ok) return;
      const data = await r.json();
      if (Array.isArray(data?.stories) && data.stories.length && data.generatedAt && data.generatedAt !== S.brief?.generatedAt) {
        S.brief = { id: String(data.id || data.generatedAt), generatedAt: data.generatedAt, stories: data.stories.slice(0, 8) };
        save(); render();
      }
    } catch (e) { /* offline: keep the cached brief */ }
  }
  function ago(iso) {
    const t = Date.parse(iso); if (!Number.isFinite(t)) return "";
    const m = Math.round((Date.now() - t) / 60000);
    return m < 60 ? `${Math.max(1, m)} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
  }
  const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch (e) { return ""; } };

  // The "read next" pool for the endless ideas feed (news has its own reader, opened from the home screen).
  // About 1 in 8 ideas is a "discovery" pick from outside your topics, so the feed doesn't narrow to the same few subjects.
  const DISCOVERY_EVERY = 8;
  const unreadPool = (exclude) => {
    const ranked = orderedIdeas(allIdeas()).filter(i => !S.read[i.id] && !exclude.has(i.id));
    const outside = (i) => !i.mine && !S.interests.includes(i.topic) && affinityBoost(i) >= 0;
    const discover = S.interests.length ? ranked.filter(outside) : [];
    const main = ranked.filter(i => !discover.includes(i));
    const ideas = [];
    while (main.length || discover.length) {
      ideas.push(...main.splice(0, DISCOVERY_EVERY - 1));
      if (discover.length) ideas.push(discover.shift());
    }
    return ideas;
  };
  function setNews(on) {
    S.newsOn = on; S.newsChoiceMade = true; save();
    track(on ? "newsOptIn" : "newsOptOut");
  }

  // ---------- Go deeper: a 2-minute explainer, from the reader or any idea card ----------
  // ctx.mount: the reader's root when opened from the reader, else the page.
  // ctx.onRelated(idea): what a related idea does (the reader shows it next; elsewhere it opens the reader there).
  // ctx.onLeave(): closes the reader before leaving for a book or a rabbit hole.
  function openDeeper(item, ctx = {}) {
    learn(item, 4); track("deeper");
    const isNews = item.kind === "news";
    const ctl = new AbortController();
    const body = h("div", { class: "deeper-body" });
    const panel = h("div", { class: "deeper", role: "dialog", "aria-modal": "true", "aria-label": "Go deeper" },
      h("div", { class: "deeper-top" },
        h("button", { class: "back", onclick: () => shut() }, ctx.mount ? "← Back to the card" : "← Back"),
        h("span", { class: "reel-count" }, isNews ? "Background" : "2-minute read")),
      h("div", { class: "eyebrow" }, isNews ? h("span", { class: "tag-news" }, "News") : null, item.topic, item.sub ? h("span", { class: "sub-tag" }, "› " + item.sub) : null),
      h("h2", { class: "deeper-title" }, item.title),
      body);
    const shut = () => { ctl.abort(); panel.remove(); document.removeEventListener("keydown", esc, true); if (!ctx.mount) document.body.style.overflow = ""; };
    const esc = (e) => { if (e.key === "Escape") { e.stopPropagation(); shut(); } };
    document.addEventListener("keydown", esc, true);
    if (ctx.mount) ctx.mount.append(panel); else { document.body.append(panel); document.body.style.overflow = "hidden"; }
    setTimeout(() => panel.querySelector(".back")?.focus(), 30);

    const t0 = Date.now();
    const status = h("p", { class: "status", role: "status" }, "Going deeper…");
    const tick = setInterval(() => { status.textContent = `Writing your explainer… ${Math.round((Date.now() - t0) / 1000)}s (only the first reader waits)`; }, 1000);
    if (!S.deepCache?.[item.id]) body.replaceChildren(status);

    const section = (title, ...kids) => h("section", { class: "deeper-sec" }, h("h4", null, title), ...kids);
    const extras = () => {
      const rel = relatedTo(item);
      return [
        rel.length ? section(isNews ? "Idea behind the news" : "Related ideas", h("div", { class: "related" }, rel.map(r =>
          h("button", { class: "related-item", onclick: () => { shut(); ctx.onRelated ? ctx.onRelated(r) : openReader([r], r.sub || r.topic, { endless: true }); } },
            h("span", { class: "brief-sec" }, r.sub || r.topic), h("b", null, r.title))))) : null,
        h("div", { class: "deeper-actions" },
          isNews && item.url ? h("a", { class: "btn", href: item.url, target: "_blank", rel: "noopener noreferrer", onclick: () => { track("newsClicks"); learn(item, 2); } }, "Read the full article", icon("right")) : null,
          item.book ? h("a", { class: "btn ghost", href: "#book-" + item.book, onclick: () => { shut(); ctx.onLeave?.(); } }, "From the book: " + (bookById(item.book)?.title || "open book")) : null,
          !isNews && item.sub ? h("button", { class: "btn" + (item.book ? " ghost" : ""), onclick: () => {
            track("rabbitHole"); shut(); ctx.onLeave?.();
            startReading(x => x.topic === item.topic && x.sub === item.sub, item.sub);
          } }, `Keep going on ${item.sub}`, icon("right")) : null)
      ];
    };
    fetchDeeper(item, ctl.signal).then(d => {
      clearInterval(tick);
      if (!panel.isConnected) return;
      if (isNews) {
        body.replaceChildren(
          section("Background", h("p", { class: "prose" }, d.background)),
          d.keyTerms?.length ? section("Key terms", h("dl", { class: "terms" }, d.keyTerms.flatMap(k => [h("dt", null, k.term), h("dd", null, k.meaning)]))) : null,
          d.whyItMatters ? section("Why it matters", h("p", { class: "prose" }, d.whyItMatters)) : null,
          d.question ? h("p", { class: "takeaway" }, h("span", { class: "hl" }, d.question)) : null,
          h("p", { class: "hint" }, "Background written by AI from general knowledge. It doesn't add new facts about the story; read the full article for those."),
          ...extras());
      } else {
        body.replaceChildren(
          section("Why it works", h("p", { class: "prose" }, d.why)),
          d.example ? section("An example", h("p", { class: "prose" }, d.example)) : null,
          d.apply?.length ? section("Try it", h("ol", { class: "points" }, d.apply.map(a => h("li", null, a)))) : null,
          d.mistakes?.length ? section("Common mistakes", h("ul", { class: "points" }, d.mistakes.map(a => h("li", null, a)))) : null,
          d.question ? h("p", { class: "takeaway" }, h("span", { class: "hl" }, d.question)) : null,
          h("p", { class: "hint" }, "Written by AI. It may contain mistakes."),
          ...extras());
      }
    }).catch(e => {
      clearInterval(tick);
      if (ctl.signal.aborted) return;
      if (!panel.isConnected) return;
      body.replaceChildren(h("p", { class: "status err" },
        e?.code === "invite_invalid" || e?.code === "signed_out" ? "Sign in with your email (it's free) to go deeper on your own ideas."
          : e?.code === "beta_limit" || e?.code === "daily_limit" ? "You've reached today's limit. It resets tomorrow."
          : e?.code === "refused" ? "Claude declined to expand on this one."
          : "Couldn't load the explainer. Check your connection and try again."), ...extras());
    });
  }

  const deeperLink = (item) => canGoDeeper() ? h("button", { class: "deeper-link", onclick: () => openDeeper(item) }, "Go deeper", icon("right")) : null;

  // ---------- reader: full-screen, swipe up for the next 30-second read ----------
  // opts.endless: keep adding unread news and ideas as you go, like a feed of short videos, but reading.
  function openReader(items, title, opts = {}) {
    const deck = items.slice();
    if (!deck.length) { toast("Nothing unread here. Try another topic."); return; }
    track("readerSessions");
    const endless = !!opts.endless;
    const inDeck = new Set(deck.map(x => x.id));
    let active = 0, activeSince = Date.now(), ended = false, readThisSession = 0;

    const root = h("div", { class: "focus reel-mode", role: "dialog", "aria-modal": "true", "aria-label": title || "Reading" });
    const counter = h("span", { class: "reel-count" });
    const reel = h("div", { class: "reel", tabindex: "0" });
    const close = () => { markActiveIfDwelled(); obs.disconnect(); root.remove(); document.removeEventListener("keydown", onKey); document.body.style.overflow = ""; render(); opts.onClose?.(); if (opts.mode !== "news" && readThisSession) askTopics(() => { render(); celebrate(); }); celebrate(); };
    root.append(h("div", { class: "reel-top" },
      h("button", { class: "round-btn", "aria-label": "Close reader", onclick: close }, icon("close")),
      h("span", { class: "reel-title" }, title || "Reading"), counter), reel);

    const updateCounter = () => {
      const done = Math.min(readToday(), S.goal);
      counter.textContent = readToday() >= S.goal ? `${readToday()} read today · goal met` : `${done}/${S.goal} today`;
    };

    function ideaChip(item) {
      const idea = item.ideaId && ideaById(item.ideaId);
      if (!idea) return null;
      return h("button", { class: "idea-chip", onclick: () => insertNext(idea, item) },
        h("span", { class: "idea-chip-label" }, "Idea behind the news"),
        h("b", null, idea.title),
        item.ideaReason ? h("span", { class: "hint" }, item.ideaReason) : null);
    }

    function slide(item, i) {
      const stashed = isStashed(item.id);
      const isNews = item.kind === "news";
      const stashBtn = h("button", { class: "icon-btn" + (stashed ? " on" : ""), "aria-label": stashed ? "Change stashes" : "Stash this", onclick: () => openStashSheet(item.id, () => {
        const on = isStashed(item.id); stashBtn.classList.toggle("on", on); stashBtn.lastChild.textContent = on ? "Stashed" : "Stash";
      }) }, icon("stash"), h("span", null, stashed ? "Stashed" : "Stash"));
      const card = h("article", { class: "focus-card reel-card" + (isNews ? " news" : "") },
        h("div", { class: "eyebrow" },
          isNews ? h("span", { class: "tag-news" }, "News") : null, item.topic, item.sub ? h("span", { class: "sub-tag" }, "› " + item.sub) : null,
          h("span", { "aria-hidden": "true" }, "·"), readSecs(item) + " sec",
          item.mine ? h("span", { class: "tag-new" }, "Yours") : null, item.book ? h("span", { class: "tag-new" }, "Book") : null, item.isNew ? h("span", { class: "tag-new" }, "New") : null),
        h("h3", null, stashed ? h("span", { class: "hl" }, item.title) : item.title),
        h("p", null, item.body),
        isNews && item.why ? h("p", { class: "why" }, h("b", null, "Why it matters: "), item.why) : null,
        isNews ? ideaChip(item) : null,
        h("div", { class: "source", style: "white-space:normal" },
          isNews ? `${item.source}${item.publishedAt ? " · " + ago(item.publishedAt) : ""} · Summary by AI` : (item.source || "")),
        isNews ? h("button", { class: "linkish", onclick: (e) => {
          if (!S.newsMuted.includes(item.topic)) S.newsMuted = [...S.newsMuted, item.topic];
          S.newsChoiceMade = true; save(); track("newsLess");
          e.currentTarget.textContent = `${item.topic} news hidden from now on. Change it in Settings → News brief.`;
          e.currentTarget.disabled = true;
        } }, `Not interested in ${item.topic} news`) : null,
        h("div", { class: "reel-actions" },
          isNews && item.url ? h("a", { class: "btn read-full", href: item.url, target: "_blank", rel: "noopener noreferrer", onclick: () => { track("newsClicks"); learn(item, 2); } },
            "Read full article", h("span", { class: "hint", style: "color:inherit;opacity:.8" }, hostOf(item.url)), icon("right")) : null,
          deeperBtn(item),
          stashBtn,
          isNews ? null : h("button", { class: "icon-btn only", "aria-label": "Share", onclick: () => openShareSheet(item) }, icon("share")),
          likeButtons(item)),
        i === 0 && !S.reelHintSeen ? h("div", { class: "reel-hint", "aria-hidden": "true" }, icon("right"), window.matchMedia?.("(hover: hover) and (pointer: fine)").matches ? "Scroll or press ↓ for the next read" : "Swipe up for the next read") : null);
      return h("section", { class: "reel-item", "data-i": String(i) }, card);
    }

    // ---------- Go deeper (opens over the reader; closing returns to the same card) ----------
    function deeperBtn(item) {
      if (!canGoDeeper()) return null;
      return h("button", { class: "icon-btn deeper-btn", onclick: () => openDeeper(item, { mount: root, onRelated: (r) => insertNext(r), onLeave: close }) }, "Go deeper", icon("down"));
    }
    // More / Less like this: a strong signal for this card's subtopic (or news section).
    // "Less" also drops queued cards of the same kind that you haven't reached yet.
    function likeButtons(item) {
      const label = item.kind === "news" ? `${item.topic} news` : (item.sub || item.topic);
      const more = h("button", { class: "icon-btn only like-btn", "aria-label": `More like this: ${label}`, title: "More like this" }, icon("thumbUp"));
      const less = h("button", { class: "icon-btn only like-btn", "aria-label": `Less like this: ${label}`, title: "Less like this" }, icon("thumbDown"));
      const set = (which) => {
        const delta = which === "more" ? 6 : -6;
        learn(item, delta); track(which === "more" ? "moreLike" : "lessLike"); buzz(10);
        more.classList.toggle("on", which === "more"); less.classList.toggle("on", which === "less");
        more.disabled = less.disabled = true;
        if (which === "less") dropQueued(item);
        toast(which === "more" ? `You'll see more ${label}` : `You'll see less ${label}`);
      };
      more.addEventListener("click", () => set("more"));
      less.addEventListener("click", () => set("less"));
      return [more, less];
    }
    function dropQueued(item) {
      const kindOf = (x) => affKeys(x)[1] || affKeys(x)[0];
      const same = (x) => kindOf(x) === kindOf(item);
      for (let j = deck.length - 1; j > active + 1; j--) {
        if (same(deck[j]) && !S.read[deck[j].id]) {
          reel.querySelector(`.reel-item[data-i="${j}"]`)?.remove();
          deck.splice(j, 1);
        }
      }
      [...reel.querySelectorAll(".reel-item[data-i]")].forEach((n, x) => n.dataset.i = String(x));
      topUp();
    }

    function endSlide() {
      const stats = `You read ${readThisSession} in this session. ${readToday()} today. Streak: ${liveStreak()} day${liveStreak() === 1 ? "" : "s"}.`;
      if (opts.mode === "news") {
        return h("section", { class: "reel-item", "data-end": "1" }, h("div", { class: "focus-done" },
          h("div", { class: "big" }, "You're up to date"),
          h("p", { class: "lede", style: "margin:0;text-align:center" }, `That's today's news. ${stats}`),
          h("button", { class: "btn", onclick: () => { close(); openIdeas(); } }, "Continue with ideas", icon("right")),
          h("button", { class: "btn ghost", onclick: close }, "Back to home")));
      }
      return h("section", { class: "reel-item", "data-end": "1" }, h("div", { class: "focus-done" },
        h("div", { class: "big" }, readToday() >= S.goal ? "Goal met" : "All caught up"),
        h("p", { class: "lede", style: "margin:0;text-align:center" }, stats),
        h("button", { class: "btn", onclick: close }, "Back to home"),
        h("button", { class: "btn ghost", onclick: () => openFeedback("reader-done") }, "Tell us how it went")));
    }

    function insertNext(item, from) {
      // Show the related idea right after the current card, then scroll to it.
      if (inDeck.has(item.id)) { const at = deck.findIndex(x => x.id === item.id); if (at > active) { scrollToIndex(at); return; } }
      deck.splice(active + 1, 0, item); inDeck.add(item.id);
      const nodes = [...reel.children];
      const el = slide(item, active + 1);
      nodes[active].after(el);
      [...reel.querySelectorAll(".reel-item[data-i]")].forEach((n, k) => n.dataset.i = String(k));
      obs.observe(el);
      track("ideaFromNews");
      scrollToIndex(active + 1);
    }

    function topUp() {
      if (!endless || ended) return;
      if (deck.length - active > 4) return;
      const more = unreadPool(inDeck).filter(x => !opts.filter || opts.filter(x)).slice(0, 8);
      if (!more.length) { ended = true; reel.append(endSlide()); return; }
      for (const m of more) { inDeck.add(m.id); deck.push(m); const el = slide(m, deck.length - 1); reel.append(el); obs.observe(el); }
    }

    const judged = new Set(); // each card teaches the feed once per session
    function markActiveIfDwelled() {
      const item = deck[active];
      if (!item) return;
      const dwell = Date.now() - activeSince;
      if (dwell > 2000 && !S.read[item.id]) { markRead(item.id, { onlyAdd: true }); readThisSession++; }
      if (judged.has(item.id)) return;
      if (dwell >= 8000) { learn(item, 1); judged.add(item.id); }          // stayed to really read it
      else if (dwell < 1200 && !S.read[item.id]) { learn(item, -0.5); judged.add(item.id); } // swiped straight past
    }
    function setActive(i) {
      if (i === active) return;
      if (i > active) markActiveIfDwelled();
      active = i; activeSince = Date.now();
      if (i > 0 && !S.reelHintSeen) { S.reelHintSeen = true; save(); reel.querySelector(".reel-hint")?.remove(); }
      updateCounter(); topUp();
      if (!S.topicsAsked && opts.mode !== "news" && readThisSession >= 3) askTopics((changed) => { activeSince = Date.now(); if (changed) retune(); });
    }
    // New topics chosen while reading: swap the cards not reached yet for ones that match.
    function retune() {
      if (!endless) return;
      for (const x of deck.splice(active + 1)) inDeck.delete(x.id);
      [...reel.querySelectorAll(".reel-item")].forEach(el => { if (el.dataset.end || Number(el.dataset.i) > active) { obs.unobserve(el); el.remove(); } });
      ended = false; topUp();
    }
    const obs = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting && e.intersectionRatio >= 0.6) {
        if (e.target.dataset.end) { markActiveIfDwelled(); active = deck.length; updateCounter(); continue; }
        setActive(Number(e.target.dataset.i));
      }
    }, { root: reel, threshold: [0.6] });

    const scrollToIndex = (i) => { const el = reel.querySelector(`.reel-item[data-i="${i}"]`); el?.scrollIntoView({ behavior: "smooth", block: "start" }); };
    const onKey = (e) => {
      if (document.querySelector(".scrim, .deeper")) return;
      if (e.key === "ArrowDown" || e.key === "PageDown" || e.key === " " || e.key === "ArrowRight") { e.preventDefault(); reel.scrollBy({ top: reel.clientHeight, behavior: "smooth" }); }
      else if (e.key === "ArrowUp" || e.key === "PageUp" || e.key === "ArrowLeft") { e.preventDefault(); reel.scrollBy({ top: -reel.clientHeight, behavior: "smooth" }); }
      else if (e.key === "Escape") close();
    };

    deck.forEach((item, i) => reel.append(slide(item, i)));
    if (!endless) reel.append(endSlide());
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    document.body.append(root);
    [...reel.children].forEach(el => obs.observe(el));
    updateCounter(); topUp();
    setTimeout(() => reel.focus({ preventScroll: true }), 50);
  }

  // Endless reading of ideas (news has its own reader). With a filter it's a "rabbit hole" on one subtopic.
  function startReading(filter, title) {
    const pool = unreadPool(new Set()).filter(x => !filter || filter(x));
    if (!pool.length) { toast(filter ? "You've read everything here. Try another subtopic." : "You're all caught up. New ideas arrive every week."); return false; }
    openReader(pool.slice(0, 10), title || "Ideas for you", { endless: true, filter });
    return true;
  }

  // ---------- AI extraction ----------
  const ERR = {
    not_granted: "Claude access wasn't allowed for this page, so extraction is off.",
    sampling_disabled: "Claude isn't available on this account.",
    rate_limited: "Too many requests right now. Wait a minute and try again.",
    session_expired: "Your session expired. Sign in again and retry.",
    refused: "Claude declined this text. Try a different source.",
    invalid_json: "The answer came back in the wrong shape. Try again.",
    prompt_too_large: "That text is too long. Paste a shorter section.",
    empty_completion: "Nothing came back. Try a shorter or clearer text.",
    auth: "Your API key was rejected. Check it in Settings.",
    credit: "Your Anthropic account is out of credit or over its spending limit.",
    network: "Couldn't reach Claude. Check your connection and try again.",
    no_key: "Sign in with your email (it's free) to use this.",
    signed_out: "Sign in with your email (it's free) to use this.",
    premium_only: "Chapter summaries and deep dives are part of Premium.",
    free_books_used: "You've used this month's free book summaries. Premium gives you unlimited summaries. Books already in the library stay free.",
    free_extracts_used: "You've used this month's free article extracts. Premium gives you unlimited extracts.",
    daily_limit: "You've reached today's limit. It resets tomorrow.",
    invite_invalid: "That invite code isn't working. Check it in Settings, or ask the person who invited you.",
    beta_limit: "You've reached today's beta limit. It resets tomorrow.",
    beta_busy: "The beta has reached its limit for today. Try again tomorrow.",
    too_long: "That text is too long for the beta. Paste a shorter section.",
    unavailable: "AI extraction isn't available here."
  };

  function buildPrompt(title, text) {
    return `You turn source material into short, standalone "ideas" for a microlearning app.
Read the text below and extract 3 to 6 of its most useful ideas.
For each idea:
- "title": a claim, not a label, at most 9 words.
- "body": 2-3 sentences, 35-70 words, plain language, understandable without the source. Include one concrete example or action.
- "topic": exactly one of ${TOPICS.join(", ")}.
- "sub": the best-fitting subtopic for that topic from the list below, or "" if none fits.
Use only what the text supports. Do not invent statistics.
Reply with only a JSON array, e.g. [{"title":"...","body":"...","topic":"Learning","sub":"Memory"}].

Subtopics by topic:
${subtopicGuide()}

Source title: ${title || "(untitled)"}

Text:
"""
${text}
"""`;
  }

  function parseJsonLoose(t) {
    try { return JSON.parse(t); } catch (e) {}
    const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fence) { try { return JSON.parse(fence[1]); } catch (e) {} }
    for (const [o, c] of [["{", "}"], ["[", "]"]]) {
      const a = t.indexOf(o), b = t.lastIndexOf(c);
      if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch (e) {} }
    }
    throw { code: "invalid_json" };
  }

  let sampleP = null;
  const getSample = () => (sampleP ||= (IN_CLAUDE ? window.claude.use("sample").catch(() => null) : Promise.resolve(null)));
  let sdkP = null;
  const getSdk = () => (sdkP ||= import(SDK_URL).catch((e) => { sdkP = null; throw e; }));

  // Kernel's server (Cloudflare Worker in /worker) calls Claude with the owner's key. Signed-in accounts
  // (Free or Premium, with limits) and beta invite codes use it, so nobody needs their own API key.
  const aiHeaders = () => ({ "Content-Type": "application/json", ...(S.inviteCode ? { "X-Kernel-Invite": S.inviteCode } : {}), ...(ACC?.token ? { Authorization: "Bearer " + ACC.token } : {}) });
  const aiReady = () => IN_CLAUDE || !!S.apiKey || (!!BETA_SERVER && (!!S.inviteCode || !!ACC));

  async function runViaBeta(prompt, signal, kind) {
    let res;
    try {
      res = await fetch(BETA_SERVER.replace(/\/$/, "") + "/v1/claude", {
        method: "POST", signal,
        headers: aiHeaders(),
        body: JSON.stringify({ kind, prompt })
      });
    } catch (e) {
      if (signal.aborted || e?.name === "AbortError") throw { code: "cancelled" };
      throw { code: "network" };
    }
    let data = null;
    try { data = await res.json(); } catch (e) {}
    if (!res.ok || data?.error) throw { code: data?.error?.code || (res.status === 401 ? (ACC ? "signed_out" : "invite_invalid") : res.status === 429 ? "beta_limit" : "upstream"), message: data?.error?.message };
    if (typeof data?.text !== "string" || !data.text.trim()) throw { code: "empty_completion" };
    setTimeout(loadUsage, 500);
    return parseJsonLoose(data.text);
  }

  // One Claude call that returns parsed JSON. Inside Claude: the viewer's account.
  // Installed: the owner's own API key if saved, otherwise the beta server with an invite code.
  async function runClaude(prompt, signal, kind = "extract") {
    if (IN_CLAUDE) {
      const sample = await getSample();
      if (!sample) throw { code: "unavailable" };
      return await sample.json(prompt, { signal });
    }
    if (!S.apiKey && BETA_SERVER && (S.inviteCode || ACC)) return runViaBeta(prompt, signal, kind);
    if (!S.apiKey) throw { code: "no_key" };
    let mod;
    try { mod = await getSdk(); } catch (e) { throw { code: "network" }; }
    const Anthropic = mod.default || mod.Anthropic;
    const client = new Anthropic({ apiKey: S.apiKey, dangerouslyAllowBrowser: true });
    let res;
    try {
      res = await client.beta.messages.create({
        model: MODEL,
        max_tokens: 16000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "medium" },
        messages: [{ role: "user", content: prompt }]
      }, { signal });
    } catch (e) {
      if (signal.aborted || e?.name === "AbortError" || (mod.APIUserAbortError && e instanceof mod.APIUserAbortError)) throw { code: "cancelled" };
      if (mod.AuthenticationError && e instanceof mod.AuthenticationError) throw { code: "auth" };
      if (mod.PermissionDeniedError && e instanceof mod.PermissionDeniedError) throw { code: "auth" };
      if (mod.RateLimitError && e instanceof mod.RateLimitError) throw { code: "rate_limited" };
      if (mod.BadRequestError && e instanceof mod.BadRequestError && /credit|balance|billing/i.test(String(e.message))) throw { code: "credit" };
      if (mod.APIConnectionError && e instanceof mod.APIConnectionError) throw { code: "network" };
      throw { code: "upstream", message: String(e?.message || e) };
    }
    if (res.stop_reason === "refusal") throw { code: "refused" };
    const text = res.content.filter(b => b.type === "text").map(b => b.text).join("");
    if (!text.trim()) throw { code: "empty_completion" };
    return parseJsonLoose(text);
  }

  // ---------- views ----------
  let topicFilter = "All", subFilter = "All", query = "";
  let allTopicsOpen = false;
  function viewFeed() {
    const q = query.trim().toLowerCase();
    const pool = allIdeas().filter(i =>
      (topicFilter === "All" || (topicFilter === "Yours" ? i.mine : topicFilter === "From books" ? i.book : i.topic === topicFilter)) &&
      (subFilter === "All" || i.sub === subFilter) &&
      (!q || (i.title + " " + i.body + " " + i.topic + " " + (i.source || "")).toLowerCase().includes(q)));
    const ideas = orderedIdeas(pool);
    const unread = ideas.filter(i => !S.read[i.id]);
    const done = Math.min(readToday(), S.goal);
    const mineCount = S.mine.filter(i => i.mine).length;
    const liked = TOPICS.filter(t => (S.interests || []).includes(t)), others = TOPICS.filter(t => !liked.includes(t));
    const chips = ["All", ...liked, ...(allBooks().length ? ["From books"] : []), ...(mineCount ? ["Yours"] : []), ...others];
    if (!chips.includes(topicFilter)) topicFilter = "All";
    // Show the first few topics, plus the selected one; the rest sit behind "More topics".
    const FIRST = 6;
    const shownChips = allTopicsOpen ? chips : chips.filter((t, i) => i < FIRST || t === topicFilter);
    const hiddenCount = chips.length - chips.filter((t, i) => i < FIRST || t === topicFilter).length;
    const subChips = subsOf(topicFilter).filter(s => allIdeas().some(i => i.topic === topicFilter && i.sub === s));
    if (subFilter !== "All" && !subChips.includes(subFilter)) subFilter = "All";
    const searchIn = h("input", { id: "search", type: "search", placeholder: "Search ideas", value: query, autocomplete: "off", "aria-label": "Search ideas",
      oninput: (e) => { query = e.target.value; renderKeepFocus("search"); } });
    return [
      movedBanner(),
      nudgeBar() || accountNudge(),
      installBanner(),
      h("div", { class: "home-head" }, h("h1", { class: "view-title" }, greeting()), h("p", { class: "home-sub" }, homeSub())),
      homeHero(),
      reviewCard(),
      newsChoiceCard(),
      h("label", { class: "search", for: "search" }, icon("search"), searchIn),
      h("div", { class: "chips", role: "toolbar", "aria-label": "Filter by topic" },
        shownChips.map(t => h("button", { class: "chip", "aria-pressed": String(topicFilter === t), onclick: () => { topicFilter = t; subFilter = "All"; render(); } }, t === "All" ? "For you" : t)),
        hiddenCount ? h("button", { class: "chip more-topics", "aria-expanded": String(allTopicsOpen), onclick: () => { allTopicsOpen = !allTopicsOpen; render(); } }, allTopicsOpen ? "Fewer topics" : `More topics`, icon("chevDown")) : null),
      subChips.length ? h("div", { class: "chips sub-row", role: "toolbar", "aria-label": `Filter ${topicFilter} by subtopic` },
        ["All", ...subChips].map(s => h("button", { class: "chip sub-chip", "aria-pressed": String(subFilter === s), onclick: () => { subFilter = s; render(); } }, s === "All" ? `All ${topicFilter}` : s))) : null,
      ideas.length ? h("div", { class: "cards" }, ideas.map(i => card(i)))
        : h("div", { class: "empty" }, q ? `No ideas match “${query.trim()}”.` : "No ideas in this topic yet. Extract some from an article on the Extract tab.")
    ];
  }
  // One-time question for people who joined before the news brief was optional.
  function newsChoiceCard() {
    if (S.newsChoiceMade || !S.onboarded || !allBriefStories().length) return null;
    return h("section", { class: "notice news-choice", "aria-label": "Daily news brief" },
      h("strong", null, "Keep the daily news brief?"),
      h("span", null, "Kernel includes the 6 biggest stories each morning as 30-second reads, on their own card on the home screen. It's your choice, and you can pick sections in Settings."),
      h("div", { class: "row" },
        h("button", { class: "btn", onclick: () => { setNews(true); toast("News brief kept"); render(); } }, "Keep it"),
        h("button", { class: "btn ghost", onclick: () => { setNews(false); toast("News is off. Turn it back on in Settings."); render(); } }, "Turn off")));
  }

  // Home screen: the person chooses what to read. "Today's news" opens a news-only reader that ends with
  // Back to home / Continue with ideas; "Ideas for you" opens the endless ideas feed (no news in it).
  function openNews() {
    const news = briefStories(); if (!news.length) return;
    const unreadNews = news.filter(n => !S.read[n.id]);
    S.lastChoice = "news"; save(); track("homeNews");
    openReader(unreadNews.length ? unreadNews : news, "Today's news", { mode: "news" });
  }
  function openIdeas() {
    S.lastChoice = "ideas"; save(); track("homeIdeas");
    startReading(null, "Ideas for you");
  }
  // The home screen's start: a dark "Ideas for you" panel with Start reading, and today's news beside it.
  function homeHero() {
    const news = briefStories();
    const unreadNews = news.filter(n => !S.read[n.id]);
    const unreadIdeas = unreadPool(new Set()).length;
    const done = readToday();
    const SHORT = { "Investing & Money": "investing", "Brain & Habits": "habits", "Time management": "time management", "Self-help": "self-help" };
    const tops = (S.interests || []).filter(t => t !== "Current Affairs").slice(0, 3).map(t => SHORT[t] || t.toLowerCase());
    const line = !unreadIdeas ? "You're all caught up. New ideas arrive every week."
      : tops.length ? `Pick up where you left off: ${tops.length > 1 ? tops.slice(0, -1).join(", ") + " and " + tops[tops.length - 1] : tops[0]}.` : "Short reads from great books and articles, picked for you.";
    const ideas = h("section", { class: "hero-ideas", "aria-label": "Ideas for you" },
      h("span", { class: "hero-kicker" }, `Ideas for you · ${unreadIdeas} unread`),
      h("h2", null, line),
      h("div", { class: "hero-go" },
        h("button", { class: "btn yellow", onclick: openIdeas, disabled: !unreadIdeas }, done >= S.goal ? "Keep reading" : "Start reading", icon("arrowRight")),
        h("span", { class: "hint" }, "About 30 seconds each")));
    if (!news.length) return h("div", { class: "home-hero" }, ideas);
    const mins = Math.max(1, Math.round(unreadNews.length / 3));
    const newsBtn = h("button", { class: "hero-news" + (unreadNews.length ? "" : " done"), onclick: openNews },
      h("span", { class: "k" }, icon("news"), h("span", null, "Today's news")),
      h("b", null, unreadNews.length ? `${unreadNews.length} ${unreadNews.length === 1 ? "story" : "stories"} in plain words, and why they matter` : "You're up to date with today's news"),
      h("span", { class: "go" }, unreadNews.length ? `Read the brief · ${mins} min` : "Read again"),
      h("span", { class: "news-short" }, h("b", null, "Today's news"), h("span", null, unreadNews.length ? `${unreadNews.length} ${unreadNews.length === 1 ? "story" : "stories"} · ${mins} min` : "Up to date")),
      h("span", { class: "news-chev", "aria-hidden": "true" }, icon("right")));
    return h("div", { class: "home-hero two" }, S.lastChoice === "news" ? [newsBtn, ideas] : [ideas, newsBtn]);
  }
  function homeChoices(done) {
    const news = briefStories();
    const unreadNews = news.filter(n => !S.read[n.id]);
    const unreadIdeas = unreadPool(new Set()).length;
    const goal = h("div", { class: "today-row home-goal" },
      h("strong", null, "Daily goal"),
      h("div", { class: "goal-bar", role: "progressbar", "aria-label": "Reads today", "aria-valuemin": "0", "aria-valuemax": String(S.goal), "aria-valuenow": String(done) }, h("span", { style: `width:${done / S.goal * 100}%` })),
      h("small", null, `${done} / ${S.goal}`));
    const ideasTile = h("button", { class: "choice-tile ideas", onclick: openIdeas, disabled: !unreadIdeas },
      h("span", { class: "choice-icon", "aria-hidden": "true" }, "💡"),
      h("b", null, "Ideas for you"),
      h("span", { class: "choice-meta" }, unreadIdeas ? "Swipe through 30-second reads" : "All caught up for today"),
      h("span", { class: "choice-go" }, done >= S.goal ? "Keep reading" : "Start", icon("right")));
    if (!news.length) {
      return h("section", { class: "home-choices single", "aria-label": "Start reading" }, ideasTile, goal);
    }
    const updated = new Date(S.brief.generatedAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    const newsTile = h("button", { class: "choice-tile news" + (unreadNews.length ? "" : " done"), onclick: openNews },
      h("span", { class: "choice-icon", "aria-hidden": "true" }, "📰"),
      h("b", null, "Today's news"),
      h("span", { class: "choice-meta" }, unreadNews.length ? `${unreadNews.length} ${unreadNews.length === 1 ? "story" : "stories"} · about ${Math.max(1, Math.round(unreadNews.length / 3))} min` : "Up to date ✓"),
      h("span", { class: "choice-meta small" }, `Updated ${updated}`));
    const tiles = S.lastChoice === "ideas" ? [ideasTile, newsTile] : [newsTile, ideasTile];
    return h("section", { class: "home-choices", "aria-label": "What would you like to read?" },
      h("p", { class: "home-ask" }, "What do you feel like reading?"),
      h("div", { class: "choice-grid" }, tiles),
      goal);
  }

  function greeting() {
    const hr = new Date().getHours();
    const g = hr < 12 ? "Good morning" : hr < 18 ? "Good afternoon" : "Good evening";
    const name = (typeof ACC !== "undefined" && ACC?.name) ? ACC.name.split(" ")[0] : "";
    return name ? `${g}, ${name}` : g;
  }
  function homeSub() {
    const done = readToday();
    if (done >= S.goal) return `Daily goal met: ${done} ideas today.`;
    const left = S.goal - done;
    return `${done} of ${S.goal} ideas today. ${left === 1 ? "One more" : left + " more"} ${liveStreak() > 0 ? "keeps your streak going." : "starts a streak."}`;
  }

  let draft = { title: "", text: "" }, preview = [], busy = false, ctl = null, statusMsg = "", statusErr = false;
  async function extract() {
    const text = draft.text.trim();
    if (text.length < 200) { statusMsg = "Paste at least a paragraph or two (200+ characters)."; statusErr = true; render(); return; }
    busy = true; statusErr = false; statusMsg = "Reading and pulling out the key ideas. This can take up to a minute."; preview = []; render();
    ctl = new AbortController();
    try {
      const out = await runClaude(buildPrompt(draft.title.trim(), text.slice(0, 20000)), ctl.signal, "extract");
      const arr = Array.isArray(out) ? out : (Array.isArray(out?.ideas) ? out.ideas : []);
      const stamp = Date.now();
      preview = arr.filter(x => x && typeof x.title === "string" && typeof x.body === "string").slice(0, 8).map((x, i) => ({
        id: "m" + stamp + "-" + i,
        title: x.title.trim().slice(0, 120),
        body: x.body.trim().slice(0, 700),
        topic: TOPICS.includes(x.topic) ? x.topic : "Learning",
        sub: validSub(TOPICS.includes(x.topic) ? x.topic : "Learning", x.sub),
        source: "From · " + (draft.title.trim() || "Pasted text"),
        mine: true, added: today()
      }));
      statusMsg = preview.length ? `${preview.length} ideas ready. Review them, then add them to your feed.` : "No ideas came back. Try a longer or clearer text.";
      statusErr = !preview.length;
      if (preview.length) buzz(15);
    } catch (e) {
      statusErr = e?.code !== "cancelled";
      statusMsg = e?.code === "cancelled" ? "Stopped." : (ERR[e?.code] || ("Something went wrong reaching Claude. " + (e?.message ? "(" + e.message.slice(0, 140) + ")" : "Try again.")));
    } finally { busy = false; ctl = null; render(); }
  }

  function viewCreate() {
    const titleIn = h("input", { id: "srcTitle", value: draft.title, placeholder: "e.g. Article or book chapter name", maxlength: "120", oninput: (e) => draft.title = e.target.value });
    const counter = h("span", { class: "hint" }, `${draft.text.length.toLocaleString()} characters · up to 20,000 are read`);
    const textIn = h("textarea", { id: "srcText", placeholder: "Paste an article, transcript or your reading notes…", oninput: (e) => { draft.text = e.target.value; counter.textContent = `${draft.text.length.toLocaleString()} characters · up to 20,000 are read`; } });
    textIn.value = draft.text;
    const needsKey = !aiReady();
    return [
      h("h1", { class: "view-title" }, "Extract ideas"),
      h("p", { class: "lede" }, "Paste something you read. Claude pulls out the key ideas as short cards you can keep."),
      needsKey ? signInNotice("To extract ideas from what you read, sign in with your email. It's free.") : allowanceLine("extracts"),
      h("label", { class: "field", for: "srcTitle" }, "Source title", titleIn),
      h("label", { class: "field", for: "srcText" }, "Text", textIn, counter),
      h("div", { class: "row" },
        h("button", { class: "btn", disabled: busy || needsKey, onclick: extract }, busy ? "Extracting…" : "Extract ideas"),
        busy ? h("button", { class: "btn ghost", onclick: () => ctl?.abort() }, "Stop")
             : h("button", { class: "btn ghost", onclick: () => { draft = { title: "Designing habits that stick", text: EXAMPLE_TEXT }; statusMsg = "Example loaded. Press Extract ideas."; statusErr = false; render(); } }, "Use example text")),
      h("div", { class: "status" + (statusErr ? " err" : ""), role: "status" }, statusMsg),
      preview.length ? [
        h("div", { class: "cards" }, preview.map(p => card(p, { preview: true }))),
        h("div", { class: "row", style: "margin-top:14px" },
          h("button", { class: "btn", onclick: () => { S.mine = [...preview, ...S.mine]; save(); const n = preview.length; preview = []; statusMsg = ""; draft = { title: "", text: "" }; topicFilter = "Yours"; toast(`Added ${n} ideas to your feed`); location.hash = "#feed"; } }, icon("plus"), "Add all to feed"),
          h("button", { class: "btn ghost", onclick: () => { preview = []; statusMsg = ""; render(); } }, "Discard"))
      ] : null
    ];
  }

  let openColl = null, renaming = false;
  function viewStashes() {
    if (openColl && S.stash[openColl]) {
      const ideas = S.stash[openColl].map(ideaById).filter(Boolean);
      const unread = ideas.filter(i => !S.read[i.id]);
      let delArmed = false;
      return [
        h("button", { class: "back", onclick: () => { openColl = null; renaming = false; render(); } }, "← All stashes"),
        renaming
          ? h("form", { class: "row", style: "margin:6px 0 12px", onsubmit: (e) => {
              e.preventDefault();
              const nn = e.target.elements.rename.value.trim();
              if (nn && nn !== openColl && !S.stash[nn]) { S.stash[nn] = S.stash[openColl]; delete S.stash[openColl]; openColl = nn; save(); }
              renaming = false; render();
            } }, h("div", { class: "field", style: "flex:1;margin:0;min-width:0" }, h("input", { id: "rename", name: "rename", value: openColl, maxlength: "40" })), h("button", { class: "btn", type: "submit" }, "Save"))
          : h("h1", { class: "view-title" }, openColl),
        h("p", { class: "lede" }, `${ideas.length} idea${ideas.length === 1 ? "" : "s"}`),
        h("div", { class: "row", style: "margin-bottom:16px" },
          ideas.length ? h("button", { class: "btn", onclick: () => openReader(ideas, openColl) }, icon("play"), "Review all") : null,
          unread.length && unread.length !== ideas.length ? h("button", { class: "btn ghost", onclick: () => openReader(unread, openColl) }, `Unread (${unread.length})`) : null,
          renaming ? null : h("button", { class: "btn ghost", onclick: () => { renaming = true; render(); } }, "Rename"),
          openColl === "Saved" ? null : h("button", { class: "btn danger", onclick: (e) => {
            if (delArmed) { delete S.stash[openColl]; openColl = null; save(); toast("Stash deleted. Ideas are still in your feed."); render(); return; }
            delArmed = true; e.currentTarget.textContent = "Tap again to delete";
          } }, "Delete stash")),
        ideas.length ? h("div", { class: "cards" }, ideas.map(i => card(i))) : h("div", { class: "empty" }, "Nothing here yet. Tap Stash on any idea to add it.")
      ];
    }
    const names = Object.keys(S.stash);
    return [
      h("h1", { class: "view-title" }, "Your stashes"),
      h("p", { class: "lede" }, "Collections of ideas you want to keep. Make a new one from the Stash button on any card."),
      h("div", { class: "collections" }, names.map(n => h("button", { class: "coll", onclick: () => { openColl = n; render(); window.scrollTo(0, 0); } },
        h("span", { class: "swatch", "aria-hidden": "true" }, n.slice(0, 1).toUpperCase()),
        h("span", { class: "meta" }, h("b", null, n), h("span", null, `${S.stash[n].length} idea${S.stash[n].length === 1 ? "" : "s"}`)),
        h("span", { "aria-hidden": "true", style: "color:var(--muted)" }, icon("right")))))
    ];
  }

  // Heatmap cells: columns are weeks (Sun..Sat), ending this week.
  function heatCells(weeks = 12) {
    const end = new Date(); const start = new Date(); start.setDate(end.getDate() - end.getDay() - 7 * (weeks - 1));
    const cells = [];
    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      const k = ymd(d), n = S.days[k] || 0;
      const lvl = n === 0 ? "" : n < Math.ceil(S.goal / 2) ? "l1" : n < S.goal ? "l2" : "l3";
      cells.push(h("i", { class: lvl + (k === today() ? " now" : ""), title: `${k}: ${n} read` }));
    }
    return cells;
  }

  // ---------- wide screens: side panel and sidebar account ----------
  // Shown by CSS only on wide screens (see app.css "wide screens").
  function railContent() {
    const done = Math.min(readToday(), S.goal);
    const C = 2 * Math.PI * 27, frac = S.goal ? done / S.goal : 0;
    const NS = "http://www.w3.org/2000/svg";
    const ring = document.createElementNS(NS, "svg");
    ring.setAttribute("width", "64"); ring.setAttribute("height", "64"); ring.setAttribute("viewBox", "0 0 64 64");
    ring.setAttribute("role", "img"); ring.setAttribute("aria-label", `${done} of ${S.goal} ideas read today`);
    const mk = (tag, attrs) => { const el = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); return el; };
    ring.append(
      mk("circle", { cx: 32, cy: 32, r: 27, fill: "none", stroke: "var(--chip)", "stroke-width": 7 }),
      mk("circle", { cx: 32, cy: 32, r: 27, fill: "none", stroke: "var(--good)", "stroke-width": 7, "stroke-linecap": "round", "stroke-dasharray": `${(frac * C).toFixed(1)} ${C.toFixed(1)}`, transform: "rotate(-90 32 32)" }));
    const label = mk("text", { x: 32, y: 37, "text-anchor": "middle", "font-size": 15, "font-weight": 700, fill: "var(--ink)", "font-family": "var(--f-display)" });
    label.textContent = `${done}/${S.goal}`; ring.append(label);
    const stashNames = Object.keys(S.stash).sort((a, b) => S.stash[b].length - S.stash[a].length).slice(0, 5);
    const inbox = (typeof INBOX !== "undefined" ? INBOX : []).slice(0, 2);
    return [
      h("section", { class: "rail-card" },
        h("h2", { class: "rail-h" }, "Today"),
        h("div", { class: "rail-goal" }, ring, h("div", null, h("b", null, "Daily goal"), h("span", { class: "hint", style: "font-size:13.5px" }, done >= S.goal ? "Goal met. Nice work." : `${S.goal - done} to go`))),
        h("button", { class: "btn block", onclick: openIdeas }, done >= S.goal ? "Keep reading" : "Start reading")),
      inbox.length ? h("section", { class: "rail-card" },
        h("h2", { class: "rail-h" }, "From your inbox"),
        h("div", { class: "rail-mini" }, inbox.map(x => h("a", { href: "#inbox" }, h("b", null, x.idea?.title || "An idea"), h("span", null, `From ${x.from?.name || x.from?.email || "a friend"}${x.note ? ` · “${x.note.slice(0, 40)}${x.note.length > 40 ? "…" : ""}”` : ""}`))))) : null,
      h("section", { class: "rail-card" },
        h("h2", { class: "rail-h" }, "Your stashes"),
        stashNames.length ? h("div", { class: "rail-list" }, stashNames.map(n => h("button", { class: "rail-row", onclick: () => { openColl = n; renaming = false; if (location.hash === "#stashes") render(); else location.hash = "#stashes"; } },
          h("span", { class: "rail-row-name" }, n), h("span", { class: "rail-small" }, String(S.stash[n].length))))) : h("span", { class: "hint" }, "Stash ideas you like to find them here."),
        h("a", { class: "rail-link", href: "#progress" }, "See your progress", icon("right")))
    ];
  }
  function sideFootContent() {
    if (!accountsOn()) return [];
    if (!ACC) return [h("p", { class: "hint", style: "margin:0 0 8px" }, "Back up your reading and use Kernel on all your devices."), h("button", { class: "btn block", onclick: openSignIn }, "Sign in")];
    return [h("a", { class: "side-account", href: "#settings" }, h("span", { class: "side-avatar", "aria-hidden": "true" }, (ACC.name || ACC.email || "?").slice(0, 1).toUpperCase()),
      h("span", { class: "side-account-meta" }, h("b", null, ACC.name || "Your account", isPremium() ? h("span", { class: "plan-badge small" }, "Premium") : null), h("span", null, ACC.email)))];
  }

  function viewProgress() {
    const totalRead = Object.keys(S.read).length;
    const cells = heatCells(12);
    const byTopic = TOPICS.map(t => ({ t, n: Object.keys(S.read).filter(id => ideaById(id)?.topic === t).length }));
    const max = Math.max(1, ...byTopic.map(x => x.n));
    const best = Math.max(0, ...Object.values(S.days));
    return [
      h("h1", { class: "view-title" }, "Progress"),
      h("div", { class: "stats four" },
        h("div", { class: "stat" }, h("b", null, String(liveStreak())), h("span", null, "day streak")),
        h("div", { class: "stat" }, h("b", null, String(totalRead)), h("span", null, "ideas read")),
        h("div", { class: "stat" }, h("b", null, String(rememberedCount())), h("span", null, "remembered")),
        h("div", { class: "stat" }, h("b", null, String(Object.keys(S.booksDone).length)), h("span", null, "books finished"))),
      reviewCard(),
      badgeSection(),
      h("h2", { class: "sub" }, "Last 12 weeks"),
      h("div", { class: "heat" },
        h("div", { class: "heat-grid", role: "img", "aria-label": "Reading activity over the last 12 weeks" }, cells),
        h("div", { class: "heat-legend" }, "Less", h("span", { class: "heat-grid", style: "display:flex;gap:4px" }, h("i", { style: "width:12px;height:12px" }), h("i", { class: "l1", style: "width:12px;height:12px" }), h("i", { class: "l2", style: "width:12px;height:12px" }), h("i", { class: "l3", style: "width:12px;height:12px" })), `Goal (${S.goal})`, h("span", { style: "margin-left:auto" }, `Best day: ${best}`))),
      h("h2", { class: "sub" }, "Read by topic"),
      h("div", { class: "topic-bars" }, byTopic.map(x => h("div", { class: "tb" }, h("span", null, x.t), h("div", { class: "track" }, h("span", { style: `width:${x.n / max * 100}%` })), h("em", null, String(x.n))))),
      intoSection()
    ];
  }

  // What the feed has learned (subtopics only; topic scores are a coarser copy of the same signals).
  function intoSection() {
    decayAffinity();
    const entries = Object.entries(S.affinity || {}).filter(([k]) => k.includes("›"));
    const likes = entries.filter(([, v]) => v >= 1).sort((a, b) => b[1] - a[1]).slice(0, 6);
    const dislikes = entries.filter(([, v]) => v <= -1).sort((a, b) => a[1] - b[1]).slice(0, 4);
    const nice = (k) => { const [t, s] = k.split("›"); return t === "Current Affairs" ? `${s} news` : s; };
    const top = Math.max(1, ...likes.map(([, v]) => v));
    let armed = false;
    return [
      h("h2", { class: "sub" }, "What you're into"),
      h("div", { class: "group", style: "gap:10px" },
        h("span", { class: "hint" }, "Kernel learns from what you read, stash, share and skip, and from More / Less like this. It's kept only on this phone."),
        likes.length ? h("div", { class: "topic-bars", style: "border:0;padding:0" }, likes.map(([k, v]) =>
          h("div", { class: "tb" }, h("span", null, nice(k)), h("div", { class: "track" }, h("span", { style: `width:${Math.round(v / top * 100)}%` })), h("em", null, "")))) :
          h("span", { class: "hint" }, "Nothing yet. Read a few ideas in Start reading and this fills in."),
        dislikes.length ? h("span", { class: "hint" }, "Showing less: " + dislikes.map(([k]) => nice(k)).join(", ")) : null,
        Object.keys(S.affinity || {}).length ? h("div", null, h("button", { class: "btn ghost", onclick: (e) => {
          if (!armed) { armed = true; e.currentTarget.textContent = "Tap again to reset what Kernel has learned"; return; }
          S.affinity = {}; S.affinityDay = today(); save(); toast("Personalization reset"); render();
        } }, "Reset what Kernel has learned")) : null)
    ];
  }

  // ---------- books: 5-minute summaries ----------
  const bookForm = { title: "", author: "", category: "auto", notes: "" };
  let bookBusy = false, bookCtl = null, bookStatus = "", bookErr = false, bookTimer = null, bookStart = 0;
  let suggestCat = null, suggestions = [], suggestBusy = false, suggestStatus = "", shelfFilter = "All", libFilter = "All";
  const bookById = (id) => allBooks().find(b => b.id === id);
  const wordCount = (b) => [b.overview, ...(b.ideas || []).flatMap(x => [x.title, x.body]), ...(b.actions || []), b.whoFor, b.critique].join(" ").split(/\s+/).filter(Boolean).length;
  const bookMinutes = (b) => Math.max(1, Math.round(wordCount(b) / 220));
  const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

  function bookPrompt(f) {
    const notes = f.notes.trim().slice(0, 20000);
    return `You write "5-minute summaries" of nonfiction books for a reading app.

Book requested: "${f.title.trim()}"${f.author.trim() ? ` by ${f.author.trim()}` : ""}.
${notes ? `The reader added their own notes or excerpts from the book. Treat them as the main source and fill gaps from what you know:\n"""\n${notes}\n"""\n` : ""}
If you are not confident you know this specific book's actual content${notes ? " and the notes are too thin to summarize" : ""}, reply with only {"known": false, "reason": "<one short sentence>"}. Never guess or invent what a book says.

Otherwise reply with only one JSON object:
{
  "known": true,
  "title": "<the book's exact title>",
  "author": "<author name(s)>",
  "year": <first publication year as a number, or null>,
  "category": "<the best fit from: ${TOPICS.join(", ")}>",
  "oneLiner": "<the book's core message in one sentence, at most 25 words>",
  "overview": "<120-160 words: what the book argues, how, and why it matters>",
  "ideas": [ { "title": "<a claim, at most 10 words>", "body": "<80-120 words in plain language, with one concrete example or a way to apply it>", "sub": "<the best subtopic for this idea within the book's category, from the list below, or empty>" } ],
  "actions": [ "<one specific thing to try this week>" ],
  "whoFor": "<one sentence on who gets the most out of this book>",
  "critique": "<one or two sentences on the book's main limits or common criticisms>"
}
Give 6 to 8 ideas in the order the book presents them, and 3 to 5 actions.
Write entirely in your own words. Do not quote the book except for a few words at a time.
Aim for 1,000 to 1,200 words in total so it reads in about 5 minutes.

STUDY GUIDES: if this is a certification exam guide or a technical reference (for example CISSP, AWS, PMP, CompTIA, a programming manual), it is still fine to summarize it. Then also add:
  "kind": "study",
  "exam": "<the exam or field it prepares for, e.g. CISSP>",
  "domains": [ { "label": "<e.g. Domain 1>", "title": "<the domain or major part's name>", "gist": "<what it covers, at most 15 words>" } ]
List the official exam domains (or the book's major parts) in order. In that case the "overview" explains the exam and how the book is organized, the "ideas" are the 6 to 8 most important concepts a candidate must understand, the "actions" are a short study plan, and "category" is "Learning".

Subtopics by category (use them for each idea's "sub"):
${subtopicGuide()}`;
  }

  function suggestPrompt(cat) {
    const have = allBooks().map(b => `${b.title} (${b.author})`).join("; ");
    return `Suggest 6 real, well-regarded nonfiction books for someone who wants to learn about "${cat}".
Mix classics with a couple of newer titles. Only suggest books you are sure exist, with the correct author.
${have ? `Leave out these, which the reader already has: ${have}.\n` : ""}Reply with only a JSON array of objects: [{"title": "...", "author": "...", "year": 2018, "why": "<what the reader will get from it, at most 20 words>"}]`;
  }

  const cleanStr = (v, max) => typeof v === "string" ? v.trim().slice(0, max) : "";
  async function summarizeBook() {
    if (bookBusy) return;
    if (bookForm.title.trim().length < 2) { bookStatus = "Type the book's title first."; bookErr = true; render(); return; }
    const dup = allBooks().find(b => norm(b.title) === norm(bookForm.title) && !bookForm.notes.trim());
    if (dup) { location.hash = "#book-" + dup.id; toast("You already have this book"); return; }
    bookBusy = true; bookErr = false; bookStart = Date.now();
    const tick = () => { bookStatus = `Claude is reading up on “${bookForm.title.trim()}” and writing your summary… ${Math.round((Date.now() - bookStart) / 1000)}s`; const el = document.getElementById("bookStatus"); if (el) el.textContent = bookStatus; };
    tick(); render(); bookTimer = setInterval(tick, 1000);
    bookCtl = new AbortController();
    try {
      const out = await runClaude(bookPrompt(bookForm), bookCtl.signal, "book");
      if (!out || out.known === false) {
        bookErr = true; track("bookUnknown");
        bookStatus = `Claude couldn't find reliable information on this exact book${out?.reason ? ` (${String(out.reason).slice(0, 160)})` : ""}. Try the full title with the edition (e.g. “CISSP Official Study Guide, 10th edition”), add the author, or paste some notes or a chapter under “Add your own notes”.`;
        return;
      }
      const ideas = (Array.isArray(out.ideas) ? out.ideas : []).filter(x => x && typeof x.title === "string" && typeof x.body === "string").slice(0, 10)
        .map(x => ({ title: cleanStr(x.title, 140), body: cleanStr(x.body, 1200), sub: cleanStr(x.sub, 60) }));
      if (ideas.length < 3) throw { code: "invalid_json" };
      const cat = bookForm.category !== "auto" ? bookForm.category : (TOPICS.includes(out.category) ? out.category : "Self-help");
      const book = {
        id: "b" + Date.now().toString(36),
        title: cleanStr(out.title, 160) || bookForm.title.trim(),
        author: cleanStr(out.author, 120) || bookForm.author.trim(),
        year: Number.isFinite(out.year) ? out.year : null,
        category: cat,
        oneLiner: cleanStr(out.oneLiner, 300),
        overview: cleanStr(out.overview, 2000),
        ideas,
        actions: (Array.isArray(out.actions) ? out.actions : []).filter(a => typeof a === "string").slice(0, 6).map(a => a.trim().slice(0, 300)),
        whoFor: cleanStr(out.whoFor, 300),
        critique: cleanStr(out.critique, 500),
        fromNotes: !!bookForm.notes.trim(),
        added: today()
      };
      // Study guides: keep the exam name and use the exam domains as the book's "chapters".
      const domains = (Array.isArray(out.domains) ? out.domains : []).filter(d => d && typeof d.title === "string" && d.title.trim()).slice(0, 30)
        .map(d => ({ label: cleanStr(d.label, 40), title: cleanStr(d.title, 160), gist: cleanStr(d.gist, 200) }));
      if (out.kind === "study" || domains.length) {
        book.kind = "study"; book.exam = cleanStr(out.exam, 80);
        if (domains.length) { book.chapters = { edition: book.exam ? `${book.exam} exam domains` : "Exam domains", list: domains }; book.chapterSums = {}; }
      }
      S.books.unshift(book); save(); track("bookOk");
      Object.assign(bookForm, { title: "", author: "", category: "auto", notes: "" });
      bookStatus = ""; buzz([15, 30, 15]);
      location.hash = "#book-" + book.id;
    } catch (e) {
      bookErr = e?.code !== "cancelled";
      if (bookErr) track(e?.code === "refused" ? "bookRefused" : ["beta_limit", "beta_busy", "rate_limited"].includes(e?.code) ? "bookLimit" : ["invite_invalid", "no_key"].includes(e?.code) ? "bookNoInvite" : "bookFailed");
      bookStatus = e?.code === "cancelled" ? "Stopped."
        : e?.code === "refused" ? "Claude declined this one. Security and medical topics sometimes get extra caution. Try the full title with the edition, or paste a chapter under “Add your own notes”."
        : (ERR[e?.code] || ("Something went wrong reaching Claude. " + (e?.message ? "(" + e.message.slice(0, 140) + ")" : "Try again.")));
    } finally { clearInterval(bookTimer); bookBusy = false; bookCtl = null; render(); }
  }

  async function suggestBooks(cat) {
    suggestCat = cat; suggestions = []; suggestBusy = true; suggestStatus = `Finding books on ${cat}…`; render();
    try {
      const out = await runClaude(suggestPrompt(cat), new AbortController().signal, "suggest");
      suggestions = (Array.isArray(out) ? out : []).filter(x => x && typeof x.title === "string").slice(0, 8)
        .map(x => ({ title: cleanStr(x.title, 160), author: cleanStr(x.author, 120), year: Number.isFinite(x.year) ? x.year : null, why: cleanStr(x.why, 200) }));
      suggestStatus = suggestions.length ? "" : "No suggestions came back. Try again.";
    } catch (e) {
      suggestStatus = ERR[e?.code] || "Couldn't get suggestions. Try again.";
    } finally { suggestBusy = false; render(); }
  }

  function cover(b, big, tile) {
    const hue = hash(b.title) % 360;
    return h("div", { class: "cover" + (big ? " big" : "") + (tile ? " tile" : ""), style: `--h:${hue}`, "aria-hidden": "true" },
      h("span", { class: "cover-title" }, b.title), big && b.author ? h("span", { class: "cover-author" }, b.author) : null);
  }

  function viewBooks() {
    const titleIn = h("input", { id: "bookTitle", value: bookForm.title, placeholder: "e.g. The Psychology of Money", maxlength: "160", autocomplete: "off", oninput: (e) => bookForm.title = e.target.value });
    const authorIn = h("input", { id: "bookAuthor", value: bookForm.author, placeholder: "Optional, helps Claude find the right book", maxlength: "120", autocomplete: "off", oninput: (e) => bookForm.author = e.target.value });
    const catSel = h("select", { id: "bookCat", onchange: (e) => bookForm.category = e.target.value },
      h("option", { value: "auto" }, "Let Claude choose"), TOPICS.map(t => h("option", { value: t }, t)));
    catSel.value = bookForm.category;
    const notesIn = h("textarea", { id: "bookNotes", placeholder: "Paste your highlights, notes or a chapter. Claude will base the summary on them.", style: "min-height:120px", oninput: (e) => bookForm.notes = e.target.value });
    notesIn.value = bookForm.notes;
    const needsKey = !aiReady();
    const cats = ["All", ...TOPICS.filter(t => S.books.some(b => b.category === t))];
    if (!cats.includes(shelfFilter)) shelfFilter = "All";
    const shelf = S.books.filter(b => shelfFilter === "All" || b.category === shelfFilter);
    return [
      h("h1", { class: "view-title" }, "Books"),
      h("p", { class: "lede" }, "Get the key ideas of any nonfiction book in about 5 minutes."),
      needsKey ? signInNotice("The Kernel library below is free to read. To summarize any other book, sign in with your email. It's free.") : allowanceLine("books"),
      h("section", { class: "group", "aria-label": "Summarize a book" },
        h("h3", null, "Summarize a book"),
        h("label", { class: "field", for: "bookTitle", style: "margin:0" }, "Title", titleIn),
        h("label", { class: "field", for: "bookAuthor", style: "margin:0" }, "Author", authorIn),
        h("label", { class: "field", for: "bookCat", style: "margin:0" }, "Category", catSel),
        h("details", { class: "more", open: bookForm.notes ? true : null }, h("summary", null, "Add your own notes (optional)"),
          h("label", { class: "field", for: "bookNotes", style: "margin:10px 0 0" }, notesIn, h("span", { class: "hint" }, "Useful for less famous books, or to focus on the parts you read."))),
        h("div", { class: "row" },
          h("button", { class: "btn", disabled: bookBusy || needsKey, onclick: summarizeBook }, bookBusy ? "Writing summary…" : "Summarize in 5 min"),
          bookBusy ? h("button", { class: "btn ghost", onclick: () => bookCtl?.abort() }, "Stop") : null),
        h("div", { class: "status" + (bookErr ? " err" : ""), id: "bookStatus", role: "status", style: "margin:0" }, bookStatus)),

      h("h2", { class: "sub" }, "Find something to read"),
      h("div", { class: "chips", role: "toolbar", "aria-label": "Suggest books by category" },
        TOPICS.map(t => h("button", { class: "chip", "aria-pressed": String(suggestCat === t), disabled: suggestBusy || needsKey, onclick: () => suggestBooks(t) }, t))),
      suggestStatus ? h("div", { class: "status", role: "status" }, suggestStatus) : null,
      suggestions.length ? h("div", { class: "suggest-list" }, suggestions.map(s => {
        const have = allBooks().find(b => norm(b.title) === norm(s.title));
        return h("div", { class: "suggest" },
          h("div", { class: "suggest-meta" }, h("b", null, s.title), h("span", { class: "hint" }, [s.author, s.year].filter(Boolean).join(" · ")), s.why ? h("span", { class: "hint" }, s.why) : null),
          have ? h("a", { class: "btn ghost", href: "#book-" + have.id }, "Open")
               : h("button", { class: "btn ghost", disabled: bookBusy, onclick: () => { Object.assign(bookForm, { title: s.title, author: s.author, category: suggestCat || "auto", notes: "" }); window.scrollTo(0, 0); summarizeBook(); } }, "Summarize"));
      })) : null,

      LIB.length ? [
        h("h2", { class: "sub" }, `Kernel library (${LIB.length})`),
        h("p", { class: "hint", style: "margin:-4px 0 10px" }, "Ready-made summaries of popular books. No API key needed."),
        h("div", { class: "chips", role: "toolbar", "aria-label": "Filter Kernel library" },
          ["All", ...TOPICS.filter(t => LIB.some(b => b.category === t))].map(t => h("button", { class: "chip", "aria-pressed": String(libFilter === t), onclick: () => { libFilter = t; render(); } }, t))),
        h("div", { class: "lib-grid" }, LIB.filter(b => libFilter === "All" || b.category === libFilter).map(b => h("a", { class: "lib-tile", href: "#book-" + b.id },
          cover(b, false, true),
          h("b", null, b.title), h("span", { class: "hint" }, b.author),
          S.booksDone[b.id] ? h("span", { class: "done-tag", style: "justify-self:start" }, "Finished") : (b.chapters?.list?.length ? h("span", { class: "shelf-tags" }, "Chapters") : null))))
      ] : (libLoaded ? null : h("p", { class: "hint" }, "Loading the Kernel library…")),

      h("h2", { class: "sub" }, `Your summaries${S.books.length ? ` (${S.books.length})` : ""}`),
      S.books.length > 1 ? h("div", { class: "chips", role: "toolbar", "aria-label": "Filter library" },
        cats.map(t => h("button", { class: "chip", "aria-pressed": String(shelfFilter === t), onclick: () => { shelfFilter = t; render(); } }, t))) : null,
      shelf.length ? h("div", { class: "shelf" }, shelf.map(b => h("a", { class: "shelf-row", href: "#book-" + b.id },
        cover(b),
        h("span", { class: "meta" }, h("b", null, b.title), h("span", { class: "hint" }, b.author || ""),
          h("span", { class: "shelf-tags" }, `${b.category} · ${bookMinutes(b)} min`, S.booksDone[b.id] ? h("span", { class: "done-tag" }, "Finished") : null)),
        icon("right"))))
        : h("div", { class: "empty" }, "Books you summarize with Claude appear here. Type a title above, or tap a category to get suggestions.")
    ];
  }

  // ---------- chapters: list, quick summary, deep dive ----------
  // Stored on the book: b.chapters = {edition, list:[{label,title,gist}]}, b.chapterSums = {idx: {quick, deep}}.
  // Chapter reads live in S.read under "<bookId>-ch<idx>" so they count toward the daily goal.
  const CH = { bookId: null, idx: 0, depth: "quick", busy: false, status: "", err: false, ctl: null, timer: null, ownText: "" };
  const chKey = (b, i) => `${b.id}-ch${i}`;
  const DEPTHS = { quick: { label: "Quick summary", short: "Quick", mins: "2 min" }, deep: { label: "Deep dive", short: "Deep dive", mins: "10 min" } };
  const chName = (c) => (c.label && !/^\d+$/.test(c.label) ? c.label + ": " : "") + c.title;

  function chapterListPrompt(b) {
    return `List the chapters of the nonfiction book "${b.title}"${b.author ? ` by ${b.author}` : ""}.
Use the most widely read edition and say which edition that is.
Only list chapters if you are confident of the book's actual table of contents. If you are not, reply with only {"known": false, "reason": "<one short sentence>"}. Never invent chapter titles.
Reply with only one JSON object:
{"known": true, "edition": "<edition and year>", "chapters": [{"label": "<e.g. Chapter 1, Introduction, Postscript>", "title": "<chapter title as printed>", "gist": "<what the chapter covers, at most 15 words>"}]}
Keep the book's order. Include an introduction, postscript or appendix only if it is a substantial part of the book.`;
  }

  function chapterPrompt(b, c, depth, ownText) {
    const src = ownText.trim().slice(0, 80000);
    const head = `You write chapter summaries for a reading app.
Book: "${b.title}"${b.author ? ` by ${b.author}` : ""}${b.chapters?.edition ? ` (${b.chapters.edition})` : ""}.
Chapter: ${chName(c)}.
${src ? `The reader pasted this chapter's text from their own copy. Base the summary on it:\n"""\n${src}\n"""\n` : ""}
If you are not confident what this specific chapter says${src ? " and the pasted text is too thin to work from" : ""}, reply with only {"known": false, "reason": "<one short sentence>"}. Never invent content.
Write entirely in your own words. Do not quote the book except for a few words at a time.
${b.kind === "study" ? `This is an exam study guide${b.exam ? ` for ${b.exam}` : ""} and "${c.title}" is an exam domain or major part. Focus on what a candidate must know for the exam: the key concepts, the terms that get tested, and common exam traps. Put exam tips in "keyPoints". For this kind of book it's fine to explain the domain from your knowledge of the exam's official outline when you're unsure of the book's exact wording, as long as everything you say is accurate.\n` : ""}`;
    if (depth === "quick") return head + `Reply with only one JSON object:
{"known": true, "summary": "<180-250 words: the chapter's argument and main points>", "keyPoints": ["<3 to 5 short points>"], "takeaway": "<one sentence on what to do or remember>"}`;
    return head + `This is a detailed guided walkthrough of the chapter, about a 10-minute read (1,500 to 2,000 words in total). It explains the chapter section by section; it is not a reproduction of the text.
Reply with only one JSON object:
{"known": true, "intro": "<80-120 words: what the chapter sets out to show>", "sections": [{"heading": "<short heading>", "body": "<200-320 words>"}], "example": "<60-140 words: a worked example applying the chapter's main idea today, or an empty string>", "keyPoints": ["<5 to 7 short points>"], "takeaway": "<one sentence on what to do or remember>"}
Give 4 to 6 sections that follow the order of the chapter.`;
  }

  function chStartTimer(msg) {
    const t0 = Date.now();
    const tick = () => { CH.status = `${msg} ${Math.round((Date.now() - t0) / 1000)}s`; const el = document.getElementById("chStatus"); if (el) el.textContent = CH.status; };
    tick(); CH.timer = setInterval(tick, 1000);
  }
  function chFail(e) {
    CH.err = e?.code !== "cancelled";
    CH.status = e?.code === "cancelled" ? "Stopped." : (ERR[e?.code] || ("Something went wrong reaching Claude. " + (e?.message ? "(" + e.message.slice(0, 140) + ")" : "Try again.")));
  }
  const strList = (v, n, max) => (Array.isArray(v) ? v : []).filter(x => typeof x === "string" && x.trim()).slice(0, n).map(x => x.trim().slice(0, max));

  async function findChapters(b) {
    if (CH.busy) return;
    Object.assign(CH, { bookId: b.id, busy: true, err: false, ctl: new AbortController() });
    chStartTimer("Looking up the chapters…"); render();
    try {
      const out = await runClaude(chapterListPrompt(b), CH.ctl.signal, "chapters");
      if (!out || out.known === false) { CH.err = true; CH.status = `Claude isn't sure of this book's chapters${out?.reason ? ` (${String(out.reason).slice(0, 160)})` : ""}.`; return; }
      const list = (Array.isArray(out.chapters) ? out.chapters : []).filter(c => c && typeof c.title === "string" && c.title.trim()).slice(0, 80)
        .map(c => ({ label: cleanStr(c.label, 40), title: cleanStr(c.title, 160), gist: cleanStr(c.gist, 200) }));
      if (!list.length) throw { code: "invalid_json" };
      b.chapters = { edition: cleanStr(out.edition, 160), list };
      b.chapterSums = b.chapterSums || {};
      CH.idx = 0; CH.status = ""; save(); buzz(15);
    } catch (e) { chFail(e); }
    finally { clearInterval(CH.timer); CH.busy = false; CH.ctl = null; render(); }
  }

  async function summarizeChapter(b, idx, depth) {
    if (CH.busy) return;
    const c = b.chapters.list[idx];
    Object.assign(CH, { bookId: b.id, idx, depth, busy: true, err: false, ctl: new AbortController() });
    chStartTimer(depth === "deep" ? "Writing a deep dive of this chapter. This can take a minute or two…" : "Summarizing this chapter…"); render();
    try {
      const out = await runClaude(chapterPrompt(b, c, depth, CH.ownText), CH.ctl.signal, depth === "deep" ? "deep" : "chapter");
      if (!out || out.known === false) {
        CH.err = true;
        CH.status = `Claude doesn't know this chapter well enough${out?.reason ? ` (${String(out.reason).slice(0, 160)})` : ""}. Paste the chapter text from your copy under “Use my own copy” and try again.`;
        return;
      }
      let sum;
      if (depth === "quick") {
        sum = { summary: cleanStr(out.summary, 3000), keyPoints: strList(out.keyPoints, 6, 300), takeaway: cleanStr(out.takeaway, 400) };
        if (!sum.summary) throw { code: "invalid_json" };
      } else {
        sum = {
          intro: cleanStr(out.intro, 1500),
          sections: (Array.isArray(out.sections) ? out.sections : []).filter(s => s && typeof s.body === "string").slice(0, 8).map(s => ({ heading: cleanStr(s.heading, 120), body: cleanStr(s.body, 4000) })),
          example: cleanStr(out.example, 1500), keyPoints: strList(out.keyPoints, 8, 300), takeaway: cleanStr(out.takeaway, 400)
        };
        if (!sum.sections.length) throw { code: "invalid_json" };
      }
      sum.fromText = !!CH.ownText.trim(); sum.at = today();
      b.chapterSums = b.chapterSums || {};
      b.chapterSums[idx] = { ...(b.chapterSums[idx] || {}), [depth]: sum };
      CH.status = ""; CH.ownText = ""; save(); buzz(15);
    } catch (e) { chFail(e); }
    finally { clearInterval(CH.timer); CH.busy = false; CH.ctl = null; render(); }
  }

  function chapterReading(b, idx, depth, sum) {
    const c = b.chapters.list[idx];
    const key = chKey(b, idx);
    const read = !!S.read[key];
    const n = b.chapters.list.length;
    const words = [sum.summary, sum.intro, ...(sum.sections || []).map(s => s.body), sum.example, ...(sum.keyPoints || []), sum.takeaway].join(" ").split(/\s+/).filter(Boolean).length;
    const go = (d) => { CH.idx = idx + d; CH.status = ""; CH.err = false; render(); document.getElementById("chapters")?.scrollIntoView({ behavior: "smooth", block: "start" }); };
    return h("article", { class: "chapter-read" },
      h("div", { class: "eyebrow" }, c.label || `Chapter ${idx + 1}`, h("span", { "aria-hidden": "true" }, "·"), DEPTHS[depth].label, h("span", { "aria-hidden": "true" }, "·"), `${Math.max(1, Math.round(words / 220))} min read`),
      h("h3", null, c.title),
      depth === "quick" ? h("p", { class: "prose" }, sum.summary) : [
        sum.intro ? h("p", { class: "prose" }, sum.intro) : null,
        sum.sections.map(s => [s.heading ? h("h4", null, s.heading) : null, h("p", { class: "prose" }, s.body)]),
        sum.example ? [h("h4", null, "Putting it to work"), h("p", { class: "prose" }, sum.example)] : null
      ],
      sum.keyPoints?.length ? [h("h4", null, "Key points"), h("ul", { class: "points" }, sum.keyPoints.map(p => h("li", null, p)))] : null,
      sum.takeaway ? h("p", { class: "takeaway" }, h("span", { class: "hl" }, sum.takeaway)) : null,
      h("p", { class: "hint" }, sum.fromText ? "Written by Claude from the chapter text you pasted." : "Written by Claude from its knowledge of the book. Chapter details can differ between editions."),
      h("div", { class: "chapter-foot" },
        h("button", { class: "icon-btn" + (read ? " done" : ""), "aria-pressed": String(read), onclick: () => { markRead(key); buzz(10); render(); } }, icon("check"), read ? "Read" : "Mark read"),
        h("span", { style: "flex:1" }),
        idx > 0 ? h("button", { class: "icon-btn", "aria-label": "Previous chapter", onclick: () => go(-1) }, icon("left"), "Prev") : null,
        idx < n - 1 ? h("button", { class: "icon-btn", "aria-label": "Next chapter", onclick: () => { if (!read) markRead(key, { onlyAdd: true }); go(1); } }, "Next", icon("right")) : null));
  }

  function chapterSection(b) {
    const mine = CH.bookId === b.id;
    const busyHere = mine && CH.busy;
    const statusEl = h("div", { class: "status" + (mine && CH.err ? " err" : ""), id: "chStatus", role: "status", style: "margin:0" }, mine ? CH.status : "");
    const needsKey = !aiReady();
    if (!b.chapters?.list?.length) {
      return h("section", { class: "group chapters", id: "chapters", "aria-label": "Chapters" },
        h("h3", null, b.kind === "study" ? "Exam domains" : "Chapters"),
        h("span", { class: "hint" }, "Find this book's chapters, then read a quick summary or a deep dive of any chapter you choose."),
        h("div", { class: "row" },
          h("button", { class: "btn ghost", disabled: CH.busy || needsKey, onclick: () => findChapters(b) }, busyHere ? "Finding chapters…" : "Find chapters"),
          busyHere ? h("button", { class: "btn ghost", onclick: () => CH.ctl?.abort() }, "Stop") : null),
        needsKey ? h("span", { class: "hint" }, "Sign in with your email first (Settings → Account).") : USAGE_INFO?.tier === "free" ? h("span", { class: "hint" }, "Chapter summaries are part of Premium.") : null,
        statusEl);
    }
    if (!mine) Object.assign(CH, { bookId: b.id, idx: 0, status: "", err: false, ownText: "" });
    const list = b.chapters.list;
    const idx = Math.min(CH.idx, list.length - 1);
    const c = list[idx];
    const sums = (b.chapterSums || {})[idx] || {};
    const sum = sums[CH.depth];
    const readCount = list.filter((_, i) => S.read[chKey(b, i)]).length;
    const sel = h("select", { id: "chSelect", "aria-label": "Choose a chapter", disabled: CH.busy, onchange: (e) => { CH.idx = Number(e.target.value); CH.status = ""; CH.err = false; CH.ownText = ""; render(); } },
      list.map((ch, i) => {
        const have = (b.chapterSums || {})[i];
        const mark = S.read[chKey(b, i)] ? " ✓" : have ? " •" : "";
        const num = /^chapter\s+(\d+)/i.exec(ch.label || "");
        const name = num ? `${num[1]}. ${ch.title}` : !ch.label ? `${i + 1}. ${ch.title}` : ch.label === ch.title ? ch.label : `${ch.label}: ${ch.title}`;
        return h("option", { value: String(i) }, name + mark);
      }));
    sel.value = String(idx);
    const ownIn = h("textarea", { id: "chOwn", placeholder: "Paste the chapter text from your own ebook or notes. It stays on this device and is only sent to Claude for this summary.", style: "min-height:110px", oninput: (e) => CH.ownText = e.target.value });
    ownIn.value = CH.ownText;
    return h("section", { class: "group chapters", id: "chapters", "aria-label": "Chapters" },
      h("div", { class: "row", style: "justify-content:space-between" },
        h("h3", null, `${b.kind === "study" ? "Exam domains" : "Chapters"} (${list.length})`),
        h("span", { class: "key-state", style: "color:var(--muted)" }, `${readCount}/${list.length} read`)),
      b.chapters.edition ? h("span", { class: "hint" }, `Based on: ${b.chapters.edition}`) : null,
      h("label", { class: "field", for: "chSelect", style: "margin:0" }, "Chapter", sel),
      c.gist ? h("span", { class: "hint" }, c.gist) : null,
      h("div", { class: "seg", role: "group", "aria-label": "Summary length" }, Object.entries(DEPTHS).map(([k, d]) =>
        h("button", { "aria-pressed": String(CH.depth === k), disabled: CH.busy, onclick: () => { CH.depth = k; CH.status = ""; CH.err = false; render(); } }, `${d.short} · ${d.mins}`, sums[k] ? " ✓" : ""))),
      sum ? null : [
        h("details", { class: "more", open: CH.ownText ? true : null }, h("summary", null, "Use my own copy (optional)"),
          h("label", { class: "field", for: "chOwn", style: "margin:10px 0 0" }, ownIn)),
        h("div", { class: "row" },
          h("button", { class: "btn", disabled: CH.busy || needsKey, onclick: () => summarizeChapter(b, idx, CH.depth) },
            busyHere ? "Writing…" : (CH.depth === "deep" ? "Write deep dive" : "Summarize chapter")),
          busyHere ? h("button", { class: "btn ghost", onclick: () => CH.ctl?.abort() }, "Stop") : null)
      ],
      statusEl,
      sum ? chapterReading(b, idx, CH.depth, sum) : null,
      sum ? h("div", { class: "row" },
        h("button", { class: "btn ghost", disabled: CH.busy, onclick: () => {
          b.chapterSums[idx] = { ...sums }; delete b.chapterSums[idx][CH.depth]; save(); CH.status = ""; render();
        } }, "Rewrite this summary")) : null,
      h("details", { class: "more" }, h("summary", null, "Wrong chapter list?"),
        h("div", { class: "row", style: "margin-top:10px" },
          h("span", { class: "hint", style: "flex:1;min-width:0" }, "Chapter titles come from Claude's knowledge and may differ from your edition."),
          h("button", { class: "btn ghost", disabled: CH.busy, onclick: () => { b.chapters = undefined; b.chapterSums = {}; save(); CH.idx = 0; findChapters(b); } }, "Look up again"))));
  }

  function viewBook(id) {
    const b = bookById(id);
    if (!b && id.startsWith("lib-") && !libLoaded) return [h("a", { class: "back", href: "#books" }, "← Books"), h("p", { class: "hint" }, "Loading…")];
    if (!b) return [h("a", { class: "back", href: "#books" }, "← Books"), h("div", { class: "empty" }, "This book isn't in your library any more.")];
    const ideas = bookIdeas(b);
    const done = !!S.booksDone[b.id];
    const checks = S.bookChecks[b.id] || {};
    let delArmed = false;
    const shareBook = async () => {
      const text = `${b.title}${b.author ? " by " + b.author : ""}\n\n${b.oneLiner}\n\nKey ideas:\n${b.ideas.map((x, i) => `${i + 1}. ${x.title}`).join("\n")}`;
      if (!IN_CLAUDE && navigator.share) { try { await navigator.share({ title: b.title, text }); return; } catch (e) { if (e?.name === "AbortError") return; } }
      try { await navigator.clipboard.writeText(text); toast("Copied to clipboard"); } catch (e) { toast("Couldn't copy."); }
    };
    return [
      h("a", { class: "back", href: "#books" }, "← Books"),
      h("div", { class: "book-head" },
        cover(b, true),
        h("div", { class: "book-meta" },
          h("div", { class: "eyebrow" }, b.category, h("span", { "aria-hidden": "true" }, "·"), `${bookMinutes(b)} min read`, b.year ? [h("span", { "aria-hidden": "true" }, "·"), String(b.year)] : null),
          h("h1", { class: "view-title", style: "margin:4px 0 2px" }, b.title),
          b.author ? h("div", { class: "hint", style: "font-size:15px" }, "by " + b.author) : null)),
      b.oneLiner ? h("p", { class: "one-liner" }, h("span", { class: "hl" }, b.oneLiner)) : null,
      h("div", { class: "book-actions" },
        h("button", { class: "btn", onclick: () => openReader(ideas, b.title) }, icon("play"), "Read as cards"),
        h("button", { class: "btn ghost" + (done ? " done-btn" : ""), "aria-pressed": String(done), onclick: () => {
          if (done) delete S.booksDone[b.id]; else { S.booksDone[b.id] = today(); track("booksFinished"); toast("Marked as finished"); buzz([15, 30, 15]); }
          save(); render(); checkBadges();
        } }, icon("check"), done ? "Finished" : "Mark finished"),
        h("button", { class: "icon-btn only", style: "height:46px;width:46px", "aria-label": "Share book summary", onclick: shareBook }, icon("share"))),

      chapterSection(b),

      h("h2", { class: "sub" }, "The big picture"),
      h("p", { class: "prose" }, b.overview),

      h("h2", { class: "sub" }, `${b.ideas.length} key ideas`),
      h("ol", { class: "idea-list" }, ideas.map((idea, i) => {
        const stashed = isStashed(idea.id);
        const read = !!S.read[idea.id];
        return h("li", { class: "idea-item" },
          h("span", { class: "idea-num", "aria-hidden": "true" }, String(i + 1)),
          h("div", { class: "idea-main" },
            h("h3", null, stashed ? h("span", { class: "hl" }, idea.title) : idea.title),
            h("p", null, idea.body),
            deeperLink(idea),
            h("div", { class: "row", style: "gap:8px" },
              h("button", { class: "icon-btn" + (read ? " done" : ""), "aria-pressed": String(read), onclick: () => { markRead(idea.id); render(); } }, icon("check"), read ? "Read" : "Mark read"),
              h("button", { class: "icon-btn" + (stashed ? " on" : ""), onclick: () => openStashSheet(idea.id) }, icon("stash"), stashed ? "Stashed" : "Stash"))));
      })),

      b.actions?.length ? [
        h("h2", { class: "sub" }, "Try this week"),
        h("div", { class: "group", style: "gap:4px" }, b.actions.map((a, i) => h("label", { class: "check-row", for: `act-${i}`, style: i === b.actions.length - 1 ? "border:0" : null },
          h("input", { type: "checkbox", id: `act-${i}`, checked: !!checks[i], onchange: (e) => { S.bookChecks[b.id] = { ...(S.bookChecks[b.id] || {}), [i]: e.target.checked }; save(); if (e.target.checked) buzz(10); } }),
          h("span", null, a))))
      ] : null,

      b.whoFor ? [h("h2", { class: "sub" }, "Who it's for"), h("p", { class: "prose" }, b.whoFor)] : null,
      b.critique ? [h("h2", { class: "sub" }, "Where it falls short"), h("p", { class: "prose" }, b.critique)] : null,

      h("p", { class: "hint", style: "margin-top:22px" }, b.fromNotes
        ? "Summary written by Claude from your notes and its knowledge of the book. It may contain mistakes."
        : "Summary written by Claude from its knowledge of the book. It may contain mistakes, so check anything important against the book."),
      b.library ? null : h("div", { class: "row", style: "margin-top:8px" },
        h("button", { class: "btn danger", onclick: (e) => {
          if (!delArmed) { delArmed = true; e.currentTarget.textContent = "Tap again to remove this book"; return; }
          S.books = S.books.filter(x => x.id !== b.id);
          delete S.booksDone[b.id]; delete S.bookChecks[b.id];
          for (const k of Object.keys(S.stash)) S.stash[k] = S.stash[k].filter(x => !x.startsWith(b.id + "-"));
          for (const k of Object.keys(S.read)) if (k.startsWith(b.id + "-")) delete S.read[k];
          save(); toast("Book removed"); location.hash = "#books";
        } }, icon("trash"), "Remove book"))
    ];
  }

  // ---------- share an idea as an image ----------
  function wrapLines(ctx, text, maxW) {
    const words = String(text).split(/\s+/); const lines = []; let line = "";
    for (const w of words) {
      const test = line ? line + " " + w : w;
      if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = w; } else line = test;
    }
    if (line) lines.push(line);
    return lines;
  }
  async function ideaImage(idea) {
    const W = 1080, H = 1350, P = 96;
    try {
      await Promise.all(['800 72px "Bricolage Grotesque"', '400 40px "Source Serif 4"', '500 28px "IBM Plex Mono"'].map(f => document.fonts.load(f)));
    } catch (e) {}
    const c = document.createElement("canvas"); c.width = W; c.height = H;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#18223a"; ctx.fillRect(0, 0, W, H);
    // brand mark
    ctx.save(); ctx.translate(P + 18, P + 14); ctx.rotate(-Math.PI / 4);
    ctx.fillStyle = "#ffe15a"; ctx.beginPath(); ctx.arc(0, 0, 16, 0, Math.PI * 2); ctx.fill(); ctx.fillRect(-16, 0, 16, 16); ctx.restore();
    ctx.fillStyle = "#ffffff"; ctx.font = '800 40px "Bricolage Grotesque", "Segoe UI", sans-serif'; ctx.textBaseline = "middle";
    ctx.fillText("Kernel", P + 50, P + 16);
    // topic
    ctx.fillStyle = "#9aa3ba"; ctx.font = '500 26px "IBM Plex Mono", Consolas, monospace';
    ctx.fillText(String(idea.topic || "").toUpperCase(), P, P + 110);
    // title with highlighter
    ctx.textBaseline = "alphabetic";
    let size = 76, titleLines;
    do { ctx.font = `800 ${size}px "Bricolage Grotesque", "Segoe UI", sans-serif`; titleLines = wrapLines(ctx, idea.title, W - 2 * P); size -= 4; } while (titleLines.length > 4 && size > 48);
    const lh = (size + 4) * 1.18; let y = P + 200;
    for (const l of titleLines) {
      const w = ctx.measureText(l).width;
      const fs = size + 4;
      ctx.fillStyle = "#ffe15a"; ctx.globalAlpha = .9; ctx.fillRect(P - 6, y - fs * .32, w + 12, fs * .42); ctx.globalAlpha = 1;
      ctx.fillStyle = "#ffffff"; ctx.fillText(l, P, y); y += lh;
    }
    // body
    y += 30;
    ctx.fillStyle = "#e8ebf3"; let bs = 40, bodyLines;
    do { ctx.font = `400 ${bs}px "Source Serif 4", Georgia, serif`; bodyLines = wrapLines(ctx, idea.body, W - 2 * P); bs -= 2; } while (bodyLines.length * bs * 1.5 > H - y - 230 && bs > 28);
    const blh = (bs + 2) * 1.5;
    const maxLines = Math.floor((H - y - 220) / blh);
    if (bodyLines.length > maxLines) { bodyLines = bodyLines.slice(0, maxLines); bodyLines[maxLines - 1] = bodyLines[maxLines - 1].replace(/\s*\S*$/, "") + "…"; }
    for (const l of bodyLines) { ctx.fillText(l, P, y + blh * .7); y += blh; }
    // footer
    ctx.fillStyle = "#9aa3ba"; ctx.font = '500 26px "IBM Plex Mono", Consolas, monospace';
    const src = String(idea.source || "").replace(/^Concept · /, "");
    const srcLines = wrapLines(ctx, src, W - 2 * P).slice(0, 2);
    srcLines.forEach((l, i) => ctx.fillText(l, P, H - P - 70 + i * 36));
    ctx.strokeStyle = "#2a3042"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(P, H - P - 120); ctx.lineTo(W - P, H - P - 120); ctx.stroke();
    if (!IN_CLAUDE) { ctx.fillStyle = "#ffe15a"; ctx.fillText(APP_URL.replace(/^https:\/\//, "").replace(/\/$/, ""), P, H - P); }
    return await new Promise(r => c.toBlob(r, "image/png"));
  }

  async function openShareSheet(idea) {
    learn(idea, 3);
    track("shares");
    const close = () => { scrim.remove(); if (url) URL.revokeObjectURL(url); document.removeEventListener("keydown", esc); };
    const esc = (e) => { if (e.key === "Escape") close(); };
    let url = null, file = null;
    const preview = h("div", { class: "share-preview" }, h("span", { class: "hint" }, "Making your image…"));
    const actions = h("div", { class: "share-actions" });
    const linkRow = IN_CLAUDE || !BETA_SERVER ? null : h("div", { class: "share-actions" },
      h("button", { class: "btn", onclick: async () => {
        try {
          const u = await shareLink(idea);
          if (navigator.share) {
            try { await navigator.share({ title: idea.title, text: `${idea.title} (via Kernel)`, url: u }); return; }
            catch (e) { if (e?.name === "AbortError") return; }
          }
          await copyText(u, "Link copied. Paste it anywhere.");
        } catch (e) { toast(e?.message || "Couldn't make a link. Check your connection."); }
      } }, icon("share"), "Share link"),
      h("button", { class: "btn ghost", onclick: async () => {
        try { await copyText(await shareLink(idea), "Link copied. Paste it anywhere."); }
        catch (e) { toast(e?.message || "Couldn't make a link. Check your connection."); }
      } }, "Copy link"),
      h("button", { class: "btn ghost", onclick: () => { close(); openSendSheet(idea); } }, "Send to a Kernel friend"));
    const scrim = h("div", { class: "scrim", onclick: (e) => { if (e.target === scrim) close(); } },
      h("div", { class: "sheet", role: "dialog", "aria-modal": "true", "aria-label": "Share idea" },
        h("h4", null, "Share this idea"),
        linkRow ? h("p", { class: "hint", style: "margin:0;font-size:14px" }, "Anyone can open the link, with or without Kernel. It shows a preview in WhatsApp, LinkedIn and messages.") : null,
        linkRow,
        linkRow ? h("p", { class: "share-or" }, "Or share it as an image") : null,
        preview, actions, h("button", { class: "btn ghost block", onclick: close }, "Close")));
    document.body.append(scrim); document.addEventListener("keydown", esc);
    const blob = await ideaImage(idea).catch(() => null);
    const copyBtn = h("button", { class: "btn ghost", onclick: () => shareIdea(idea, true) }, "Copy text");
    if (!blob) { preview.replaceChildren(h("span", { class: "hint" }, "Couldn't make an image on this device.")); actions.replaceChildren(copyBtn); return; }
    url = URL.createObjectURL(blob);
    const name = "kernel-" + norm(idea.title).replace(/\s+/g, "-").slice(0, 40) + ".png";
    file = new File([blob], name, { type: "image/png" });
    preview.replaceChildren(h("img", { src: url, alt: `Image of the idea: ${idea.title}` }));
    const canShareFile = !IN_CLAUDE && navigator.canShare?.({ files: [file] });
    actions.replaceChildren(...[
      canShareFile ? h("button", { class: "btn", onclick: async () => {
        try { await navigator.share({ files: [file], title: idea.title, text: `${idea.title} (via Kernel)` }); }
        catch (e) { if (e?.name !== "AbortError") toast("Couldn't open sharing. Try Save image."); }
      } }, icon("share"), "Share image") : null,
      IN_CLAUDE ? h("span", { class: "hint" }, "Press and hold the image (or right-click) to save it.")
        : h("a", { class: "btn" + (canShareFile ? " ghost" : ""), href: url, download: name }, icon("download"), "Save image"),
      copyBtn].filter(Boolean));
  }

  // ---------- links, sending to friends, inbox ----------
  // Links: kernelreads.com/i/<id> for library, weekly and news ideas; /s/<code> for anything else (a saved copy).
  const SHARE_API = () => BETA_SERVER.replace(/\/$/, "");
  const linkCache = {};
  const sharePayload = (idea) => ({ id: idea.id, title: idea.title, body: idea.body, topic: idea.topic || "", sub: idea.sub || "", source: idea.source || "", kind: idea.kind === "news" ? "news" : "idea", url: idea.url || "" });
  async function shareLink(idea) {
    if (linkCache[idea.id]) return linkCache[idea.id];
    const r = await fetch(SHARE_API() + "/v1/share", { method: "POST", headers: aiHeaders(), body: JSON.stringify(sharePayload(idea)) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.url) throw new Error(j?.error?.message || "Couldn't make a link.");
    track("shares");
    return (linkCache[idea.id] = j.url);
  }
  async function copyText(text, done) {
    try { await navigator.clipboard.writeText(text); toast(done); }
    catch (e) { window.prompt("Copy this link:", text); }
  }
  // Makes sure an idea someone shared is in this device's pool, so it can be read and stashed.
  function adoptIdea(x, from) {
    const have = ideaById(x.id);
    if (have) return have;
    const it = { id: x.id, title: x.title, body: x.body, topic: x.topic || "Learning", sub: x.sub || "", source: x.source || "", url: x.url || "",
      shared: { from: from || x.from || "" }, added: today() };
    if (x.kind === "news" || x.id.startsWith("news-")) { it.kind = "news"; S.newsKept[x.id] = it; }
    else S.mine = [it, ...S.mine];
    save();
    return it;
  }
  function openSendSheet(idea) {
    if (!ACC) { toast("Sign in to send ideas to friends."); if (accountsOn()) openSignIn(); return; }
    let busy = false, err = "", to = "", note = "";
    const box = h("div", { class: "sheet", role: "dialog", "aria-modal": "true", "aria-label": "Send to a Kernel friend" });
    const scrim = h("div", { class: "scrim", onclick: (e) => { if (e.target === scrim) close(); } }, box);
    const close = () => { scrim.remove(); document.removeEventListener("keydown", esc); };
    const esc = (e) => { if (e.key === "Escape") close(); };
    const recent = (S.recentTo || []).slice(0, 8);
    async function send() {
      if (busy) return;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(to)) { err = "Enter your friend's email address."; return draw(); }
      busy = true; err = ""; draw();
      try {
        await api("/v1/send", { method: "POST", body: JSON.stringify({ to, note, idea: sharePayload(idea) }) });
        S.recentTo = [to, ...(S.recentTo || []).filter(x => x !== to)].slice(0, 8); save();
        track("shares"); close();
        toast(`Sent to ${to}. It's in their Kernel inbox.`);
      } catch (e) { busy = false; err = e?.message || "Couldn't send. Try again."; draw(); }
    }
    function draw() {
      const toIn = h("input", { id: "sendTo", type: "email", inputmode: "email", autocomplete: "email", list: recent.length ? "sendRecent" : null, placeholder: "friend@example.com", value: to, oninput: (e) => { to = e.target.value.trim().toLowerCase(); } });
      const noteIn = h("textarea", { id: "sendNote", maxlength: "280", rows: "3", placeholder: "Thought of you when I read this", style: "min-height:80px", oninput: (e) => { note = e.target.value; } });
      noteIn.value = note;
      box.replaceChildren(
        h("h4", null, "Send to a Kernel friend"),
        h("p", { class: "hint", style: "margin:0;font-size:14px" }, `“${idea.title}”`),
        h("form", { style: "display:grid;gap:12px", onsubmit: (e) => { e.preventDefault(); send(); } },
          h("label", { class: "field", for: "sendTo", style: "margin:0" }, "Their email", toIn),
          recent.length ? h("datalist", { id: "sendRecent" }, recent.map(r => h("option", { value: r }))) : null,
          h("label", { class: "field", for: "sendNote", style: "margin:0" }, "A note (optional)", noteIn),
          err ? h("p", { class: "hint", role: "alert", style: "margin:0;color:var(--warn);font-size:14px" }, err) : null,
          h("button", { class: "btn block", type: "submit", disabled: busy }, busy ? "Sending…" : "Send")),
        h("p", { class: "hint", style: "margin:0" }, "It lands in their Kernel inbox when they sign in with that email, now or later. They'll see your name and email. Not on Kernel yet? Share a link instead."),
        h("button", { class: "btn ghost block", onclick: close }, "Cancel"));
    }
    draw();
    document.body.append(scrim); document.addEventListener("keydown", esc);
    setTimeout(() => document.getElementById("sendTo")?.focus(), 50);
  }

  let INBOX = [];
  function updateInboxBadges() {
    const show = !!ACC && !IN_CLAUDE;
    const unread = show ? INBOX.filter(x => !x.read).length : 0;
    for (const [linkId, badgeId] of [["inboxBtn", "inboxBadge"], ["sideInbox", "sideInboxBadge"]]) {
      const l = document.getElementById(linkId), b = document.getElementById(badgeId);
      if (l) l.hidden = !show;
      if (b) { b.hidden = !unread; b.textContent = unread > 9 ? "9+" : String(unread); }
      if (l) l.setAttribute("aria-label", unread ? `Inbox, ${unread} new` : "Inbox");
    }
  }
  async function loadInbox() {
    if (!ACC || IN_CLAUDE) { INBOX = []; updateInboxBadges(); return; }
    try {
      const before = JSON.stringify(INBOX);
      INBOX = (await api("/v1/inbox")).body.items || [];
      updateInboxBadges();
      if (before !== JSON.stringify(INBOX) && current() === "inbox" && !document.querySelector(".scrim, .focus, .deeper")) render();
    } catch (e) {}
  }
  const agoShort = (iso) => { const m = Math.round((Date.now() - new Date(iso)) / 60000); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" }); };
  function viewInbox() {
    const head = [h("h1", { class: "view-title" }, "Inbox"), h("p", { class: "lede" }, "Ideas your friends send you. To send one, tap Share on any idea, then Send to a Kernel friend.")];
    if (!ACC) return [...head, signInNotice("Sign in with your email to receive ideas from friends.")];
    if (INBOX.some(x => !x.read)) {
      INBOX.forEach(x => { x.read = true; });
      api("/v1/inbox/read", { method: "POST", body: "{}" }).catch(() => {});
      setTimeout(updateInboxBadges, 0);
    }
    if (!INBOX.length) return [...head, h("div", { class: "empty" }, "Nothing here yet. When a friend sends you an idea, it lands here.")];
    return [...head, h("div", { class: "inbox-list" }, INBOX.map(x => h("section", { class: "inbox-item" },
      h("div", { class: "inbox-from" },
        h("span", { class: "side-avatar", "aria-hidden": "true" }, (x.from?.name || x.from?.email || "?").slice(0, 1).toUpperCase()),
        h("span", { class: "inbox-who" }, h("b", null, x.from?.name || x.from?.email), h("span", { class: "hint" }, `${x.from?.name ? x.from.email + " · " : ""}${agoShort(x.at)}`)),
        h("button", { class: "icon-btn only", "aria-label": "Remove from inbox", title: "Remove", onclick: async () => {
          INBOX = INBOX.filter(y => y.mid !== x.mid); render();
          try { await api("/v1/inbox/" + x.mid, { method: "DELETE" }); } catch (e) {}
        } }, icon("trash"))),
      x.note ? h("p", { class: "inbox-note" }, `“${x.note}”`) : null,
      card(adoptIdea(x.idea, x.from?.name || ""))))) ];
  }

  // Opening a shared link: kernelreads.com/#open-i-<id> or #open-s-<code> (from the idea pages).
  function takeOpenFromHash() {
    const m = location.hash.match(/^#open-(i|s)-([A-Za-z0-9._-]{1,80})$/);
    if (!m || IN_CLAUDE) return null;
    history.replaceState(null, "", location.pathname + location.search + "#feed");
    return { type: m[1], id: m[2] };
  }
  async function openShared(o, after) {
    try {
      await libReady;
      let idea = ideaById(o.type === "i" ? o.id : "shared-" + o.id);
      if (!idea) {
        const r = await fetch(SHARE_API() + (o.type === "i" ? "/v1/idea/" : "/v1/shared/") + o.id);
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.idea) throw new Error(j?.error?.message || "That idea isn't available any more.");
        idea = adoptIdea(j.idea, j.idea.from);
      }
      openReader([idea], "Shared idea", { endless: true, onClose: after });
    } catch (e) { toast(e?.message || "Couldn't open that idea."); after?.(); }
  }

  // ---------- daily reminder (calendar event) ----------
  function reminderIcs(time) {
    const [hh, mm] = time.split(":").map(Number);
    const d = new Date(); d.setDate(d.getDate() + (d.getHours() * 60 + d.getMinutes() >= hh * 60 + mm ? 1 : 0)); d.setHours(hh, mm, 0, 0);
    const pad = (n) => String(n).padStart(2, "0");
    const local = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(hh)}${pad(mm)}00`;
    const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
    return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Kernel//Daily reminder//EN", "BEGIN:VEVENT",
      `UID:kernel-daily-${Date.now()}@kernel`, `DTSTAMP:${stamp}`, `DTSTART:${local}`, "DURATION:PT5M", "RRULE:FREQ=DAILY",
      "SUMMARY:Kernel: today's ideas", `DESCRIPTION:A few minutes with today's ideas keeps your streak going. ${APP_URL}`, `URL:${APP_URL}`,
      "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Time for today's ideas in Kernel", "TRIGGER:PT0M", "END:VALARM",
      "END:VEVENT", "END:VCALENDAR"].join("\r\n");
  }

  // ---------- feedback ----------
  function openFeedback(where) {
    let rating = "", sending = false;
    const canSend = !IN_CLAUDE && !!BETA_SERVER; // no invite code or account needed
    const close = () => { scrim.remove(); document.removeEventListener("keydown", esc); };
    const esc = (e) => { if (e.key === "Escape") close(); };
    const status = h("div", { class: "status", role: "status", style: "margin:0" });
    const ratings = h("div", { class: "seg", role: "group", "aria-label": "How is Kernel so far?" });
    const drawRatings = () => ratings.replaceChildren(...["Love it", "Good", "Okay", "Confusing"].map(r =>
      h("button", { "aria-pressed": String(rating === r), onclick: () => { rating = r; drawRatings(); } }, r)));
    drawRatings();
    const text = h("textarea", { id: "fbText", placeholder: "What did you like? What was confusing? What would you pay for?", style: "min-height:120px", maxlength: "4000" });
    const send = async () => {
      if (sending) return;
      const body = { rating, text: text.value.trim(), where, view: current(), at: new Date().toISOString(), books: S.books.length, read: Object.keys(S.read).length, streak: liveStreak() };
      if (!body.text && !body.rating) { status.textContent = "Pick a rating or write a note first."; status.className = "status err"; return; }
      if (canSend) {
        sending = true; status.className = "status"; status.textContent = "Sending…";
        try {
          const r = await fetch(BETA_SERVER.replace(/\/$/, "") + "/feedback", { method: "POST", headers: aiHeaders(), body: JSON.stringify(body) });
          if (!r.ok) { const j = await r.json().catch(() => ({})); throw Object.assign(new Error(), { say: j?.error?.message }); }
          close(); toast("Thanks! Your feedback was sent."); return;
        } catch (e) { status.className = "status err"; status.textContent = (e.say || "Couldn't reach the server. Check your connection.") + " Your note is still here, so you can try again."; return; }
        finally { sending = false; }
      }
      const plain = `Kernel feedback\nRating: ${body.rating || "-"}\n${body.text}`;
      try { await navigator.clipboard.writeText(plain); status.className = "status"; status.textContent = "Copied. Paste it into a message to the person who invited you."; }
      catch (e) { status.className = "status err"; status.textContent = "Select your note above and copy it into a message."; }
    };
    const scrim = h("div", { class: "scrim", onclick: (e) => { if (e.target === scrim) close(); } },
      h("div", { class: "sheet", role: "dialog", "aria-modal": "true", "aria-label": "Send feedback" },
        h("h4", null, "How is Kernel so far?"), ratings,
        h("label", { class: "field", for: "fbText", style: "margin:0" }, "Your thoughts", text),
        status,
        h("button", { class: "btn block", onclick: send }, canSend ? "Send feedback" : "Copy feedback"),
        h("button", { class: "btn ghost block", onclick: close }, "Cancel")));
    document.body.append(scrim); document.addEventListener("keydown", esc);
    setTimeout(() => text.focus(), 50);
  }

  // ---------- visit totals ----------
  // Adds 1 to a daily total on the server ("someone read an idea today"), at most once a day per browser.
  // No id is sent, so totals can't be linked to anyone. Off when usage counts are off in Settings.
  function hit(e) {
    if (IN_CLAUDE || OLD_HOST || S.statsOn === false || navigator.webdriver || navigator.globalPrivacyControl) return;
    if (location.hostname !== "kernelreads.com" && location.hostname !== "www.kernelreads.com" && !DEV_SERVER) return;
    try {
      const seen = JSON.parse(localStorage.getItem("kernel-hits") || "{}"), now = seen.day === today() ? seen : { day: today(), sent: [] };
      if (now.sent.includes(e)) return;
      now.sent.push(e); localStorage.setItem("kernel-hits", JSON.stringify(now));
      navigator.sendBeacon(BETA_SERVER.replace(/\/$/, "") + "/v1/hit", JSON.stringify({ e, from: localStorage.getItem("kernel-from") || "" }));
    } catch (err) {}
  }
  function hitOpen() { hit("open"); if (Object.keys(S.days || {}).some(d => d < today())) hit("back"); }

  // ---------- daily nudge (notifications) ----------
  // One notification a day at the reader's time. The server knows the device's push address, time and time zone,
  // and nothing about reading: sw.js writes the words from the note saved below.
  const NUDGE_API = () => BETA_SERVER.replace(/\/$/, "") + "/v1/nudge";
  const NUDGE_TIMES = Array.from({ length: 37 }, (_, i) => `${String(5 + Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`); // 5:00 to 23:00
  const clock = (t) => { const [a, b] = t.split(":"); return new Date(2026, 0, 1, a, b).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }); };
  const myZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch (e) { return "UTC"; } };
  // "ok", "install" (iPhone: only works from the home screen), "readd" (an iPhone icon made by the old installer),
  // "moved" (the old address), "blocked" or "no"
  function nudgeSupport() {
    if (OLD_HOST) return "moved";
    if (IN_CLAUDE || !BETA_SERVER || location.protocol === "file:") return "no";
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return !isIOS() ? "no" : isStandalone() ? "readd" : "install";
    return Notification.permission === "denied" ? "blocked" : "ok";
  }
  // Each step has a time limit and a code, so a phone that gets stuck says where.
  const within = (secs, code, text, job) => Promise.race([Promise.resolve(job).catch(e => { throw new Error(`${text} (${code}: ${e?.name || "Error"}${e?.message ? ", " + String(e.message).slice(0, 120) : ""})`); }),
    new Promise((_, no) => setTimeout(() => no(new Error(`${text} (${code}: no answer)`)), secs * 1000))]);
  const swReady = () => within(10, "N2", "Kernel isn't ready for notifications yet. Close and reopen it, then try again.", navigator.serviceWorker.ready);
  async function subscribeNudge(time) {
    const reg = await swReady();
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const key = (await within(15, "N3", "Couldn't reach Kernel's server. Check your connection and try again.", fetch(NUDGE_API() + "/key").then(r => r.json()))).key;
      const raw = Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
      sub = await within(25, "N4", "Your device didn't let Kernel set up notifications.", reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw }));
    }
    const tz = myZone();
    const r = await within(20, "N5", "Couldn't reach Kernel's server. Check your connection and try again.", fetch(NUDGE_API(), { method: "POST", body: JSON.stringify({ sub: sub.toJSON(), time, tz }) }));
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error((j?.error?.message || "Couldn't turn on the nudge. Try again.") + ` (N6: ${r.status})`); }
    S.nudge = { time, tz }; save(); saveNudgeNote();
  }
  let nudgeBusy = false, nudgeNote = null; // the note stays under the setting until the next try
  async function turnOnNudge(time) {
    if (nudgeBusy) return; nudgeBusy = true;
    const say = (text, err) => { nudgeNote = { text, err }; if (current() === "settings") render(); };
    try {
      const asked = Notification.requestPermission(); // must be the first thing after the tap, or iPhones ignore it
      say("If your phone asks, tap Allow.");
      const answer = await within(90, "N1", "Your phone didn't ask about notifications.", asked);
      if (answer !== "granted") { const t = `Notifications aren't allowed for Kernel. Allow them in your phone's Settings, under Notifications, then Kernel. (N1: ${answer})`; say(t, true); toast(t); return; }
      say("Turning on…");
      const changed = !!S.nudge;
      await subscribeNudge(time);
      nudgeNote = { text: changed ? "Time saved." : "Done. A \"Daily nudge is on\" notification should arrive now. If it doesn't, check that Focus and Do Not Disturb are off." };
      toast(changed ? `Nudge moved to ${clock(time)}` : `You'll get one nudge a day at ${clock(time)}`);
    } catch (e) { const t = e?.message || "Couldn't turn on the nudge. Try again."; nudgeNote = { text: t, err: true }; toast(t); }
    finally { nudgeBusy = false; render(); }
  }
  async function turnOffNudge() {
    S.nudge = null; S.nudgeDismissed = true; nudgeNote = null; save(); render();
    try {
      const sub = await (await swReady()).pushManager.getSubscription();
      if (sub) { await sub.unsubscribe(); await fetch(NUDGE_API() + "/off", { method: "POST", body: JSON.stringify({ endpoint: sub.endpoint }) }); }
    } catch (e) { /* once unsubscribed, the server removes it at the next nudge */ }
    toast("Daily nudge is off");
  }
  // What the next nudge should say. Stays on this device.
  async function saveNudgeNote() {
    if (!S.nudge || !("caches" in window)) return;
    try {
      const ideas = unreadPool(new Set()).slice(0, 14).map(x => ({ id: x.id, title: x.title }));
      const note = { day: today(), goalMet: readToday() >= S.goal, streak: liveStreak(), lastDay: S.lastDay || "", ideas };
      await (await caches.open("kernel-nudge")).put("./nudge-note", new Response(JSON.stringify(note), { headers: { "Content-Type": "application/json" } }));
    } catch (e) {}
  }
  // On opening: put the nudge back if the browser dropped it, and follow the reader to a new time zone.
  async function checkNudge() {
    if (!S.nudge || nudgeSupport() !== "ok") return;
    try {
      await libReady; saveNudgeNote();
      const sub = await (await swReady()).pushManager.getSubscription();
      if (sub && S.nudge.tz === myZone()) return;
      if (Notification.permission === "granted") await subscribeNudge(S.nudge.time);
      else { S.nudge = null; save(); render(); }
    } catch (e) { /* try again next time */ }
  }
  // Opening a nudge starts the reader on the idea it named.
  async function openFromNudge(id) {
    hit("nudge");
    await libReady;
    if (document.querySelector(".focus")) return;
    const first = id && id !== "next" ? ideaById(id) : null;
    if (first) openReader([first, ...unreadPool(new Set([first.id])).slice(0, 9)], "Ideas for you", { endless: true });
    else startReading(null, "Ideas for you");
  }
  function nudgeBar() {
    if (S.nudge || S.nudgeDismissed || !S.topicsAsked || readToday() < 3 || nudgeSupport() !== "ok") return null;
    return h("div", { class: "slim-bar", role: "region", "aria-label": "Daily nudge" },
      h("span", null, h("b", null, "Want a nudge tomorrow? "), `One notification a day at ${clock("08:00")}, with an idea to read. Change the time in Settings.`),
      h("button", { class: "btn", onclick: () => turnOnNudge("08:00") }, "Turn on"),
      h("button", { class: "x-btn", "aria-label": "Dismiss", title: "Not now", onclick: () => { S.nudgeDismissed = true; save(); render(); toast("You can turn it on any time in Settings."); } }, icon("close")));
  }
  function nudgeSettings() {
    const can = nudgeSupport(), time = S.nudge?.time || "08:00";
    const pick = h("select", { id: "nudgeAt", onchange: (e) => { if (S.nudge) turnOnNudge(e.target.value); } }, NUDGE_TIMES.map(t => h("option", { value: t, selected: t === time }, clock(t))));
    if (can === "install") return h("span", { class: "hint" }, "On iPhone, notifications work once Kernel is on your home screen. Add it (see Install below), open it from there, then come back to this setting.");
    if (can === "moved") return h("span", { class: "hint" }, "This icon opens Kernel's old address, which can't send nudges. Tap Move my data below, then add kernelreads.com to your home screen and turn the nudge on there.");
    if (can === "readd") return h("span", { class: "hint" }, "This Kernel icon can't receive notifications. First sign in under Account, or tap Back up, so you keep your reading. Then open kernelreads.com in Safari, tap Share, then “Add to Home Screen”, and turn the nudge on from the new icon. It needs iOS 16.4 or later.");
    if (can === "blocked") return h("span", { class: "hint" }, "Notifications are blocked for Kernel on this device. Allow them in your browser or phone settings, then come back here.");
    if (can === "no") return h("span", { class: "hint" }, "This browser can't show notifications from Kernel. You can add a calendar reminder instead.");
    return [
      h("span", { class: "hint" }, S.nudge ? `On: one notification a day at ${clock(time)}.` : "One notification a day with an idea to read. Pick a time that suits you."),
      h("div", { class: "row" },
        h("label", { class: "field", for: "nudgeAt", style: "margin:0;flex:1;min-width:0" }, "Time", pick),
        S.nudge ? h("button", { class: "btn ghost", style: "align-self:end", onclick: turnOffNudge }, "Turn off")
          : h("button", { class: "btn", style: "align-self:end", disabled: nudgeBusy, onclick: () => turnOnNudge(pick.value) }, nudgeBusy ? "Turning on…" : "Turn on")),
      nudgeNote ? h("div", { class: "status" + (nudgeNote.err ? " err" : ""), role: "status", style: "margin:0;overflow-wrap:anywhere" }, nudgeNote.text) : null
    ];
  }

  // ---------- beta usage counts ----------
  // Counts only (no titles, text or names), linked to the invite code or, without one, the signed-in account.
  // Kept on the device until sent. Never sent if switched off in Settings, or with neither a code nor an account.
  const statsActive = () => !IN_CLAUDE && !!BETA_SERVER && (!!S.inviteCode || !!ACC?.token) && S.statsOn !== false;
  // People are told first: nothing is sent until they've seen the notice.
  const statsMaySend = () => statsActive() && !!S.statsNoticeSeen;
  function track(key, n = 1) {
    if (IN_CLAUDE || S.statsOn === false) return;
    const d = today();
    const day = (S.statsPending[d] ||= {});
    day[key] = (day[key] || 0) + n;
    const keys = Object.keys(S.statsPending).sort();
    while (keys.length > 14) delete S.statsPending[keys.shift()]; // keep at most two weeks unsent
    save();
  }
  function trackOpen() {
    const now = Date.now();
    if (now - (S.lastOpenAt || 0) < 15 * 60 * 1000) return; // a return within 15 minutes is the same visit
    S.lastOpenAt = now; track("opens");
  }
  function trackBookView(route) {
    if (!route || !route.startsWith("book-")) return;
    track(route.startsWith("book-lib-") ? "libBookViews" : "ownBookViews");
  }
  let flushing = false;
  async function flushStats(onHide) {
    if (!statsMaySend() || flushing) return;
    const days = Object.entries(S.statsPending || {}).filter(([, c]) => Object.keys(c).length);
    if (!days.length) { S.statsPending = {}; return; }
    if (!onHide && Date.now() - (S.statsLastSent || 0) < 5 * 60 * 1000) return;
    flushing = true;
    const sent = JSON.parse(JSON.stringify(S.statsPending));
    try {
      const r = await fetch(BETA_SERVER.replace(/\/$/, "") + "/stats", {
        method: "POST", keepalive: true,
        headers: aiHeaders(),
        body: JSON.stringify({ days: days.slice(-14).map(([day, counts]) => ({ day, counts })), streak: liveStreak(), goal: S.goal, installed: isStandalone() })
      });
      if (r.ok) {
        // Remove what was sent, keep anything counted while the request was in flight.
        for (const [d, c] of Object.entries(sent)) {
          const cur = S.statsPending[d]; if (!cur) continue;
          for (const k of Object.keys(c)) { cur[k] = (cur[k] || 0) - c[k]; if (cur[k] <= 0) delete cur[k]; }
          if (!Object.keys(cur).length) delete S.statsPending[d];
        }
        S.statsLastSent = Date.now(); save();
      }
    } catch (e) { /* offline: try again next time */ }
    finally { flushing = false; }
  }
  function showStatsNotice() {
    if (S.statsNoticeSeen || !statsActive()) return false;
    if (!S.inviteCode) { S.statsPending = {}; save(); } // count from now on, not from before they were told
    const close = () => { S.statsNoticeSeen = true; save(); scrim.remove(); };
    const scrim = h("div", { class: "scrim", onclick: (e) => { if (e.target === scrim) close(); } },
      h("div", { class: "sheet", role: "dialog", "aria-modal": "true", "aria-label": "About usage stats" },
        h("span", { class: "beta-pill", style: "justify-self:start" }, "Beta"),
        h("h4", null, "Helping improve Kernel"),
        h("p", { class: "hint", style: "margin:0;font-size:14px" }, "During the beta, Kernel sends its developer simple counts, linked to your invite code or account: how often you open the app, how many ideas and chapters you read, and how many books you open or finish. They never include titles, your notes or anything you type. You can turn this off any time in Settings."),
        h("button", { class: "btn block", onclick: close }, "Sounds good"),
        h("button", { class: "btn ghost block", onclick: () => { S.statsOn = false; S.statsPending = {}; save(); close(); toast("Usage stats are off"); } }, "Turn off")));
    document.body.append(scrim);
    return true;
  }

  // ---------- invite links: …/kernel/#invite-CODE ----------
  function takeInviteFromHash() {
    const m = location.hash.match(/^#invite-([A-Za-z0-9-]{4,40})$/);
    if (!m) return;
    S.inviteCode = m[1]; save();
    history.replaceState(null, "", location.pathname + location.search + "#feed");
    setTimeout(() => toast("Beta invite added. Book summaries are switched on."), 300);
  }

  // ---------- moving to kernelreads.com ----------
  // Old address: upload this device's data (never the API key) to the beta server and get an 8-letter code.
  // New address: open kernelreads.com/#move-CODE, or type the code in Settings, to bring the data across.
  // An icon can't change the address it opens, so the old one remembers that its owner has moved and stops asking.
  const MOVED_KEY = "kernel-moved"; // "yes" once a code was made, "hidden" once the note was closed
  const movedState = () => { try { return localStorage.getItem(MOVED_KEY) || ""; } catch (e) { return ""; } };
  const setMoved = (v) => { try { localStorage.setItem(MOVED_KEY, v); } catch (e) {} render(); };
  const MOVE_URL = BETA_SERVER.replace(/\/$/, "") + "/v1/move";
  async function moveOut() {
    const { apiKey, ...rest } = S;
    let data = JSON.stringify(rest);
    if (data.length > 2.8e6) { const { deepCache, brief, drops, ...slim } = rest; data = JSON.stringify(slim); }
    toast("Preparing your move code…");
    try {
      const r = await fetch(MOVE_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ data }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.code) throw new Error(j?.error?.message || "Couldn't make a move code.");
      if (movedState() !== "hidden") setMoved("yes");
      showMoveCode(j.code);
    } catch (e) { toast(e.message && e.message.length < 120 ? e.message : "Couldn't reach the server. Check your connection and try again."); }
  }
  function showMoveCode(code) {
    document.querySelector(".toast")?.remove(); clearTimeout(toastTimer);
    const close = () => scrim.remove();
    const link = `${APP_URL}#move-${code}`;
    const scrim = h("div", { class: "scrim", onclick: (e) => { if (e.target === scrim) close(); } },
      h("div", { class: "sheet", role: "dialog", "aria-modal": "true", "aria-label": "Move to kernelreads.com" },
        h("h4", null, "Your move code"),
        h("p", { style: "margin:0;font-family:var(--f-mono);font-size:28px;letter-spacing:.12em;text-align:center" }, code),
        isIOS() ? [
          h("p", { class: "hint", style: "margin:0;font-size:14px" }, "This icon always opens the old address, so you need a new one:"),
          h("ol", { class: "points", style: "font-family:var(--f-display);font-size:15px" },
            h("li", null, "Copy the code above."),
            h("li", null, "Open Safari and go to kernelreads.com."),
            h("li", null, "Tap Share, then Add to Home Screen."),
            h("li", null, "Open the new icon. In Settings, find “Moving from the old address?” and paste the code."),
            h("li", null, "Once you see your stashes and streak there, delete this old icon.")),
          h("p", { class: "hint", style: "margin:0;font-size:14px" }, "The code works for 7 days.")
        ] : [
          h("p", { class: "hint", style: "margin:0;font-size:14px" }, "Tap the button to open Kernel at its new address with your stashes, streak, books and invite code. Add that page to your home screen and delete this old icon. The code works for 7 days."),
          h("a", { class: "btn block", href: link, target: "_blank", rel: "noopener" }, "Open kernelreads.com")
        ],
        h("button", { class: "btn block" + (isIOS() ? "" : " ghost"), onclick: async () => { try { await navigator.clipboard.writeText(code); toast("Code copied"); } catch (e) { toast(code); } } }, "Copy code"),
        h("button", { class: "btn ghost block", onclick: close }, "Close")));
    document.body.append(scrim);
  }
  async function moveIn(raw) {
    const code = String(raw || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (code.length !== 8) { toast("Move codes have 8 letters and numbers."); return false; }
    try {
      const r = await fetch(`${MOVE_URL}/${code}`);
      const j = await r.json().catch(() => ({}));
      if (!r.ok || typeof j.data !== "string") throw new Error(j?.error?.message || "That move code didn't work.");
      const data = JSON.parse(j.data);
      if (!data || typeof data !== "object" || !data.stash || !data.read) throw new Error("That move code didn't hold Kernel data.");
      const hasOwn = S.onboarded && Object.keys(S.read).length > 0;
      if (hasOwn && !confirm("Replace the Kernel data on this device with the data you're moving?")) return false;
      const keepKey = S.apiKey;
      S = Object.assign(defaults(), data, { apiKey: keepKey || "" });
      migrate(); refreshTopics(); save(); applyTheme();
      document.querySelectorAll(".scrim").forEach(n => n.remove());
      toast("Welcome to kernelreads.com. Your data has moved."); render();
      return true;
    } catch (e) { toast(e.message && e.message.length < 120 ? e.message : "Couldn't reach the server. Try again."); return false; }
  }
  function takeMoveFromHash() {
    const m = location.hash.match(/^#move-([A-Za-z0-9]{8})$/);
    if (!m || OLD_HOST || IN_CLAUDE) return null;
    history.replaceState(null, "", location.pathname + location.search + "#feed");
    return m[1];
  }
  function movedBanner() {
    if (!OLD_HOST || IN_CLAUDE || movedState() === "hidden") return null;
    if (movedState()) return h("div", { class: "notice", style: "display:grid;gap:10px;margin-bottom:14px" },
      h("b", null, "This is the old Kernel icon"),
      h("span", null, "It can't get daily nudges. Add kernelreads.com to your home screen, then delete this one."),
      h("div", { class: "row" },
        h("button", { class: "btn", onclick: moveOut }, "Show me how"),
        h("button", { class: "btn ghost", onclick: () => setMoved("hidden") }, "Don't show again")));
    return h("div", { class: "notice", style: "display:grid;gap:10px;margin-bottom:14px" },
      h("b", null, "Kernel has a new home: kernelreads.com"),
      h("span", null, "This address will stop working soon. Move your stashes, streak and books across in one tap."),
      h("div", { class: "row" },
        h("button", { class: "btn", onclick: moveOut }, "Move my data"),
        h("button", { class: "btn ghost", onclick: () => setMoved("yes") }, "I've already moved")));
  }
  function moveSettings() {
    if (IN_CLAUDE) return null;
    if (OLD_HOST) return h("section", { class: "group" },
      h("h3", null, "Kernel has moved"),
      h("span", { class: "hint" }, "Kernel now lives at kernelreads.com. Get a code that carries your data there."),
      h("div", { class: "row" }, h("button", { class: "btn", onclick: moveOut }, "Move my data")));
    return h("section", { class: "group" },
      h("h3", null, "Moving from the old address?"),
      h("span", { class: "hint" }, "If you used Kernel at ankurmarwaha.github.io, tap Move my data there to get a code, then type it here."),
      h("form", { class: "row", onsubmit: (e) => { e.preventDefault(); moveIn(e.target.elements.movecode.value); } },
        h("div", { class: "field", style: "flex:1;margin:0;min-width:0" }, h("input", { id: "movecode", name: "movecode", placeholder: "8-letter move code", autocomplete: "off", spellcheck: "false", "aria-label": "Move code" })),
        h("button", { class: "btn", type: "submit" }, "Bring my data")));
  }

  // ---------- accounts: email + one-time code, and sync ----------
  // Optional. Signed in, a device saves its reading to the account (never the API key) and picks up
  // changes from other devices. The session token is kept apart from S, so backups and moves never carry it.
  const ACC_KEY = "kernel-account-v1";
  const ACC_API = BETA_SERVER.replace(/\/$/, "");
  let ACC = null;
  try { ACC = JSON.parse(localStorage.getItem(ACC_KEY) || "null"); } catch (e) {}
  const saveAcc = () => { try { ACC ? localStorage.setItem(ACC_KEY, JSON.stringify(ACC)) : localStorage.removeItem(ACC_KEY); } catch (e) {} };
  let accountsOpen = false;
  const accountsPreview = () => { try { return localStorage.getItem("kernel-accounts-preview") === "1"; } catch (e) { return false; } };
  const accountsOn = () => !IN_CLAUDE && (accountsOpen || accountsPreview() || !!ACC);
  // Kept on this device only: secrets, caches and beta counters.
  const LOCAL_ONLY = ["quick", "nudge", "nudgeDismissed", "apiKey", "statsPending", "statsLastSent", "statsNoticeSeen", "deepCache", "brief", "drops", "lastOpenAt", "installDismissed"];
  const syncable = () => { const o = { ...S }; LOCAL_ONLY.forEach(k => delete o[k]); return o; };
  const withLocal = (remote) => { const keep = {}; LOCAL_ONLY.forEach(k => { if (k in S) keep[k] = S[k]; }); return Object.assign(defaults(), remote, keep); };
  const unionArr = (a = [], b = []) => [...new Set([...(a || []), ...(b || [])])];
  const unionById = (a = [], b = []) => { const seen = new Set(), out = []; for (const x of [...(a || []), ...(b || [])]) { const k = x?.id ?? JSON.stringify(x); if (!seen.has(k)) { seen.add(k); out.push(x); } } return out; };
  // Joins this device's data (a) with the account's (b): nothing read, stashed or added is lost.
  function mergeStates(a, b) {
    if (!a.onboarded) return b;
    const out = Object.assign({}, b, a);
    out.onboarded = true;
    out.topicsAsked = a.topicsAsked !== false || b.topicsAsked !== false;
    // Started here without any setup, then signed in: settings never touched on this device don't replace the account's.
    if (S.quick && !ACC?.base) {
      const d = defaults();
      for (const k of ["goal", "theme", "statsOn", "newsOn", "newsChoiceMade", "newsPlace"]) if (k in b && a[k] === d[k]) out[k] = b[k];
    }
    out.read = { ...(b.read || {}), ...(a.read || {}) };
    out.days = { ...(b.days || {}) };
    for (const [d, n] of Object.entries(a.days || {})) out.days[d] = Math.max(n || 0, out.days[d] || 0);
    // Reviews: the latest answer for each idea wins. Badges: keep them all, with the first day earned.
    out.review = { ...(b.review || {}) };
    for (const [id, x] of Object.entries(a.review || {})) {
      const y = out.review[id], ok = !!(x.ok || y?.ok);
      out.review[id] = { ...(!y || x.last > y.last || (x.last === y.last && x.n >= y.n) ? x : y), ok };
    }
    out.reviewDays = { ...(b.reviewDays || {}) };
    for (const [d, n] of Object.entries(a.reviewDays || {})) out.reviewDays[d] = Math.max(n || 0, out.reviewDays[d] || 0);
    out.badges = { ...(b.badges || {}) };
    for (const [id, d] of Object.entries(a.badges || {})) if (!out.badges[id] || d < out.badges[id]) out.badges[id] = d;
    out.stash = { ...(b.stash || {}) };
    for (const [k, arr] of Object.entries(a.stash || {})) out.stash[k] = unionArr(arr, out.stash[k]);
    out.mine = unionById(a.mine, b.mine);
    out.books = unionById(a.books, b.books);
    for (const k of ["categories", "interests", "subMuted", "newsMuted"]) out[k] = unionArr(a[k], b[k]);
    for (const k of ["booksDone", "bookChecks", "libState", "newsKept", "affinity"]) out[k] = { ...(b[k] || {}), ...(a[k] || {}) };
    if ((b.lastDay || "") > (a.lastDay || "")) { out.lastDay = b.lastDay; out.streak = b.streak; }
    else if (b.lastDay === a.lastDay) out.streak = Math.max(a.streak || 0, b.streak || 0);
    if (!out.inviteCode) out.inviteCode = b.inviteCode || "";
    return out;
  }
  async function api(path, opts = {}) {
    const r = await fetch(ACC_API + path, { ...opts, headers: { "Content-Type": "application/json", ...(ACC?.token ? { Authorization: "Bearer " + ACC.token } : {}) } });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401 && ACC && path !== "/v1/auth/verify") { ACC = null; saveAcc(); toast("You've been signed out. Sign in again to keep syncing."); render(); }
    if (!r.ok && r.status !== 409) throw { status: r.status, code: j?.error?.code, message: j?.error?.message || "Something went wrong. Try again." };
    return { status: r.status, body: j };
  }
  let syncTimer = null, syncing = false, applyingRemote = false;
  afterSave = () => {
    if (!ACC || applyingRemote) return;
    ACC.dirty = true; saveAcc();
    clearTimeout(syncTimer); syncTimer = setTimeout(() => syncNow(), 4000);
  };
  function applyRemote(remoteData, merge) {
    const r = JSON.parse(remoteData);
    applyingRemote = true;
    try { S = withLocal(merge ? mergeStates(syncable(), r) : r); migrate(); refreshTopics(); save(); applyTheme(); }
    finally { applyingRemote = false; }
  }
  // Pull, join or replace, then push. Another device saving first gives a 409 with its copy; join and retry.
  async function syncNow(opts = {}) {
    if (!ACC || syncing) return false;
    syncing = true; clearTimeout(syncTimer);
    let changed = false;
    try {
      let remote = (await api("/v1/sync")).body;
      for (let attempt = 0; attempt < 3; attempt++) {
        if (remote.data && remote.updatedAt !== ACC.base) { applyRemote(remote.data, ACC.dirty); ACC.base = remote.updatedAt; changed = true; }
        if (!ACC.dirty && remote.data) break;
        const put = await api("/v1/sync", { method: "PUT", body: JSON.stringify({ data: JSON.stringify(syncable()), base: ACC.base || 0 }) });
        if (put.status === 409) { remote = put.body; continue; }
        ACC.base = put.body.updatedAt; ACC.dirty = false; break;
      }
      ACC.lastSync = Date.now(); saveAcc();
      if (opts.loud) toast("Synced");
      return true;
    } catch (e) { if (opts.loud) toast(e?.message || "Couldn't sync. Check your connection."); return false; }
    finally { syncing = false; if (changed && !document.querySelector(".scrim")) render(); }
  }
  // Picks up changes made elsewhere, such as a new plan or name.
  async function refreshMe() {
    if (!ACC) return;
    try {
      const u = (await api("/v1/me")).body.user;
      if (!u || !ACC) return;
      const changed = u.plan !== ACC.plan || u.name !== ACC.name || (u.planNote || "") !== (ACC.planNote || "");
      Object.assign(ACC, { name: u.name, weekly: u.weekly, plan: u.plan || "free", planNote: u.planNote || "" }); saveAcc();
      if (changed) { loadUsage(); if (!document.querySelector(".scrim")) render(); }
    } catch (e) {}
  }
  const isPremium = () => ACC?.plan === "premium";
  async function loadAccountsStatus() {
    if (IN_CLAUDE) return;
    try { const r = await fetch(ACC_API + "/v1/auth/status"); const j = await r.json(); if (!!j.open !== accountsOpen) { accountsOpen = !!j.open; if (!document.querySelector(".scrim")) render(); } } catch (e) {}
  }
  // after(): runs once when the sheet is done (signed in and synced, or closed), e.g. to show onboarding next.
  function openSignIn(after) {
    let step = "email", email = "", name = "", weekly = false, busy = false, resendAt = 0, err = "", finished = false;
    const box = h("div", { class: "sheet", role: "dialog", "aria-modal": "true", "aria-label": "Sign in to Kernel" });
    const scrim = h("div", { class: "scrim", onclick: (e) => { if (e.target === scrim) close(); } }, box);
    const finish = () => { if (finished) return; finished = true; if (typeof after === "function") after(); };
    const close = (signedIn) => { scrim.remove(); document.removeEventListener("keydown", esc); if (!signedIn) finish(); };
    const esc = (e) => { if (e.key === "Escape") close(); };
    const errLine = () => err ? h("p", { class: "hint", role: "alert", style: "margin:0;color:var(--warn);font-size:14px" }, err) : null;
    async function send() {
      if (busy) return;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { err = "That doesn't look like an email address."; return draw(); }
      busy = true; err = ""; draw();
      try {
        await api("/v1/auth/start", { method: "POST", body: JSON.stringify({ email, name, weekly }) });
        step = "code"; resendAt = Date.now() + 30000;
      } catch (e) { err = e.code === "accounts_closed" ? "Accounts are coming soon. Your reading stays safe on this device until then." : e.message; }
      busy = false; draw();
      if (step === "code") setTimeout(() => document.getElementById("accCode")?.focus(), 50);
    }
    async function verify(code) {
      if (busy) return;
      code = String(code || "").replace(/\D/g, "");
      if (code.length !== 6) { err = "Enter the 6 digits from the email."; return draw(); }
      busy = true; err = ""; draw();
      try {
        const r = await api("/v1/auth/verify", { method: "POST", body: JSON.stringify({ email, code, name, weekly }) });
        ACC = { token: r.body.token, email: r.body.user.email, name: r.body.user.name, weekly: r.body.user.weekly, plan: r.body.user.plan || "free", planNote: r.body.user.planNote || "", dirty: true };
        saveAcc(); close(true);
        toast(r.body.isNew ? "Account created. Your reading is now backed up." : "Signed in. Syncing your reading…");
        await syncNow(); await loadUsage(); loadInbox(); render(); finish();
      } catch (e) { busy = false; err = e.message; draw(); }
    }
    function draw() {
      if (step === "email") {
        const emailIn = h("input", { id: "accEmail", type: "email", autocomplete: "email", inputmode: "email", placeholder: "you@example.com", value: email, oninput: (e) => { email = e.target.value.trim().toLowerCase(); } });
        const nameIn = h("input", { id: "accName", type: "text", autocomplete: "given-name", placeholder: "What should we call you?", value: name, oninput: (e) => { name = e.target.value; } });
        box.replaceChildren(
          h("h4", null, "Sign in or create an account"),
          h("p", { class: "hint", style: "margin:0;font-size:14px" }, "Just your email. We'll send you a 6-digit code. No password and no phone number. Your reading is backed up and kept in sync on all your devices."),
          h("form", { style: "display:grid;gap:12px", onsubmit: (e) => { e.preventDefault(); send(); } },
            h("label", { class: "field", for: "accEmail", style: "margin:0" }, "Email", emailIn),
            h("label", { class: "field", for: "accName", style: "margin:0" }, "First name (optional)", nameIn),
            h("label", { class: "check-row", for: "accWeekly", style: "border:0;padding:4px 0" }, h("input", { type: "checkbox", id: "accWeekly", checked: weekly, onchange: (e) => { weekly = e.target.checked; } }), h("span", { class: "hint", style: "font-size:14px" }, "Email me the weekly idea drop (optional)")),
            errLine(),
            h("button", { class: "btn block", type: "submit", disabled: busy }, busy ? "Sending…" : "Send me a code")),
          h("button", { class: "btn ghost block", onclick: () => close() }, "Not now"));
      } else {
        const codeIn = h("input", { id: "accCode", type: "text", inputmode: "numeric", autocomplete: "one-time-code", maxlength: "6", placeholder: "6-digit code", style: "font-family:var(--f-mono);font-size:24px;letter-spacing:.3em;text-align:center",
          oninput: (e) => { const v = e.target.value.replace(/\D/g, "").slice(0, 6); e.target.value = v; if (v.length === 6) verify(v); } });
        box.replaceChildren(
          h("h4", null, "Check your email"),
          h("p", { class: "hint", style: "margin:0;font-size:14px" }, `We sent a 6-digit code to ${email}. It works for 10 minutes. Can't find it? Check your spam folder.`),
          h("form", { style: "display:grid;gap:12px", onsubmit: (e) => { e.preventDefault(); verify(codeIn.value); } },
            h("label", { class: "field", for: "accCode", style: "margin:0" }, "Your code", codeIn),
            errLine(),
            h("button", { class: "btn block", type: "submit", disabled: busy }, busy ? "Checking…" : "Verify and continue")),
          h("div", { class: "row", style: "justify-content:space-between" },
            h("button", { class: "btn ghost", onclick: () => { step = "email"; err = ""; draw(); } }, "Use a different email"),
            h("button", { class: "btn ghost", onclick: () => { if (Date.now() < resendAt) { err = `You can ask for a new code in ${Math.ceil((resendAt - Date.now()) / 1000)} seconds.`; return draw(); } send(); } }, "Send a new code")));
      }
    }
    draw();
    document.body.append(scrim);
    document.addEventListener("keydown", esc);
    setTimeout(() => document.getElementById("accEmail")?.focus(), 50);
  }
  // What a signed-in person has left this month (Free) or today. Loaded from the server.
  let USAGE_INFO = null;
  async function loadUsage() {
    if (IN_CLAUDE || !BETA_SERVER || (!ACC && !S.inviteCode) || S.apiKey) { USAGE_INFO = null; return; }
    try {
      const r = await fetch(ACC_API + "/v1/usage", { headers: aiHeaders() });
      if (!r.ok) return;
      const j = await r.json();
      const before = JSON.stringify(USAGE_INFO); USAGE_INFO = j;
      if (before !== JSON.stringify(j) && ["books", "create"].includes(current().replace(/^book-.*/, "books")) && !document.querySelector(".scrim, .focus")) render();
    } catch (e) {}
  }
  function allowanceLine(which) {
    const u = USAGE_INFO;
    if (!u) return null;
    if (u.tier === "premium") return h("p", { class: "hint allowance" }, h("span", { class: "plan-badge small" }, "Premium"), " Unlimited summaries and extracts, up to a fair-use limit each day.");
    if (u.tier !== "free") return null;
    const x = which === "books" ? u.books : u.extracts;
    if (!x) return null;
    const left = Math.max(0, x.limit - x.used);
    const noun = which === "books" ? (x.limit === 1 ? "book summary" : "book summaries") : (x.limit === 1 ? "article extract" : "article extracts");
    return h("p", { class: "hint allowance" + (left ? "" : " out") }, `${left} of ${x.limit} free ${noun} left this month.`,
      which === "books" ? " Books already in the library are always free." : "", " Premium is unlimited.");
  }
  function signInNotice(text) {
    return h("div", { class: "notice" }, h("span", null, text),
      h("div", { class: "row" }, accountsOn() ? h("button", { class: "btn", onclick: openSignIn }, "Sign in or create account") : h("a", { class: "btn", href: "#settings" }, "Add invite code")));
  }

  // Home-screen card for people without an account, once sign-in is open.
  function accountNudge() {
    if (!accountsOn() || ACC || S.accountNudgeOff || OLD_HOST) return null;
    return h("div", { class: "slim-bar", role: "region", "aria-label": "Create an account" },
      h("span", null, h("b", null, "Keep your reading safe. "), "A free account backs up your stashes and streak on every device."),
      h("button", { class: "btn", onclick: openSignIn }, "Sign in"),
      h("button", { class: "x-btn", "aria-label": "Dismiss", title: "Not now", onclick: () => { S.accountNudgeOff = true; save(); render(); toast("You can sign in any time in Settings."); } }, icon("close")));
  }
  function accountSettings() {
    if (!accountsOn()) return null;
    if (!ACC) return h("section", { class: "group" },
      h("h3", null, "Account"),
      h("span", { class: "hint" }, "Create a free account to back up your reading and keep it in sync on your phone, tablet and computer. Just your email and a one-time code: no password, no phone number."),
      h("div", { class: "row" }, h("button", { class: "btn", onclick: openSignIn }, "Sign in or create account")));
    let delArmed = false;
    const when = ACC.lastSync ? new Date(ACC.lastSync).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "not yet";
    return h("section", { class: "group" },
      h("h3", null, "Account"),
      h("div", { class: "key-state", style: "color:var(--good)" }, `Signed in as ${ACC.email}`),
      h("div", { class: "plan-line" }, isPremium() ? h("span", { class: "plan-badge" }, "Premium") : h("span", { class: "plan-badge free" }, "Free plan"),
        h("span", { class: "hint" }, isPremium() ? (ACC.planNote ? `${ACC.planNote} · all Premium features` : "All Premium features") : "Premium is coming soon. Everything is unlocked during the beta.")),
      h("span", { class: "hint" }, `Your reading syncs across your devices. Last synced: ${when}${ACC.dirty ? " · changes waiting" : ""}.`),
      h("div", { class: "row" },
        h("button", { class: "btn ghost", onclick: async () => { await syncNow({ loud: true }); render(); } }, "Sync now"),
        h("button", { class: "btn ghost", onclick: async () => {
          await syncNow();
          try { await api("/v1/auth/logout", { method: "POST" }); } catch (e) {}
          ACC = null; saveAcc(); USAGE_INFO = null; loadUsage(); loadInbox(); toast("Signed out. Your reading stays on this device."); render();
        } }, "Sign out"),
        h("button", { class: "btn danger", onclick: async (e) => {
          if (!delArmed) { delArmed = true; e.currentTarget.textContent = "Tap again to delete your account"; return; }
          try { await api("/v1/me", { method: "DELETE" }); ACC = null; saveAcc(); loadInbox(); toast("Account deleted. Your reading stays on this device."); render(); }
          catch (err) { toast(err.message); }
        } }, "Delete account")),
      h("span", { class: "hint" }, "Deleting your account removes your email and synced reading from our server. What's on this device stays."));
  }

  // ---------- install (PWA) ----------
  let deferredInstall = null;
  const isStandalone = () => window.matchMedia?.("(display-mode: standalone)").matches || navigator.standalone === true;
  const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferredInstall = e; render(); });
  window.addEventListener("appinstalled", () => { deferredInstall = null; toast("Kernel installed"); render(); });

  function installHelp() {
    if (IN_CLAUDE || isStandalone()) return null;
    if (deferredInstall) return h("button", { class: "btn", onclick: async () => { deferredInstall.prompt(); try { await deferredInstall.userChoice; } catch (e) {} deferredInstall = null; render(); } }, icon("download"), "Install Kernel");
    if (isIOS() && BETA_SERVER && S.inviteCode) return h("div", { style: "display:grid;gap:8px" },
      h("a", { class: "btn", href: `${BETA_SERVER.replace(/\/$/, "")}/install/${encodeURIComponent(S.inviteCode)}` }, icon("download"), "Install on iPhone"),
      h("span", { class: "hint" }, "Opens a one-minute installer that adds Kernel to your Home Screen with your invite already set up. Or tap Share, then “Add to Home Screen”, and enter your invite code in Settings."));
    if (isIOS()) return h("span", { class: "hint" }, "In Safari, tap the Share button, then “Add to Home Screen”.");
    return h("span", { class: "hint" }, "In your browser menu, choose “Install app” or “Add to Home screen”.");
  }
  function installBanner() {
    if (IN_CLAUDE || isStandalone() || S.installDismissed) return null;
    if (!deferredInstall && !isIOS()) return null;
    return h("div", { class: "notice", style: "margin-top:4px" },
      h("strong", null, "Put Kernel on your home screen"),
      installHelp(),
      h("div", { class: "row" }, h("button", { class: "btn ghost", onclick: () => { S.installDismissed = true; save(); render(); } }, "Not now")));
  }

  // ---------- two-level topic picker (sign-up and Settings) ----------
  // Main topics as a grid; for each chosen topic, its subtopics as chips (all on by default).
  // With opts.news, "Current Affairs" appears too: its switch is the news brief, its subtopics are the news sections.
  function topicPicker(opts) {
    const NEWS = "Current Affairs";
    const mains = [...TOPICS, ...(opts.news ? [NEWS] : [])];
    const isOn = (t) => t === NEWS ? S.newsOn !== false : opts.isOn(t);
    const toggle = (t) => { if (t === NEWS) { setNews(S.newsOn === false); render(); } else opts.toggle(t); buzz(8); };
    const subsFor = (t) => t === NEWS ? NEWS_SECTIONS : subsOf(t);
    const subIsOn = (t, s) => t === NEWS ? !(S.newsMuted || []).includes(s) : opts.isSubOn(t, s);
    const toggleSub = (t, s) => {
      if (t === NEWS) { S.newsMuted = (S.newsMuted || []).includes(s) ? S.newsMuted.filter(x => x !== s) : [...(S.newsMuted || []), s]; S.newsChoiceMade = true; save(); render(); }
      else opts.toggleSub(t, s);
    };
    const chosen = mains.filter(t => isOn(t) && subsFor(t).length);
    const refine = chosen.length ? h("details", { class: "more refine", open: opts.openRefine ? true : null, ontoggle: (e) => opts.onRefineToggle?.(e.target.open) },
      h("summary", null, "Fine-tune subtopics" + (opts.openRefine ? "" : " (optional)")),
      h("div", { class: "refine-list" }, chosen.map(t => {
        const subs = subsFor(t), onCount = subs.filter(s => subIsOn(t, s)).length;
        return h("div", { class: "refine-row" },
          h("div", { class: "refine-head" }, h("b", null, t), h("span", { class: "hint" }, `${onCount} of ${subs.length}`)),
          h("div", { class: "sub-chips" }, subs.map(s => h("button", { class: "chip sub-chip", "aria-pressed": String(subIsOn(t, s)), onclick: () => { toggleSub(t, s); buzz(6); } }, s))));
      }))) : null;
    return [
      h("div", { class: "topic-grid" }, mains.map(t => h("button", { class: "topic-toggle" + (t === NEWS ? " news-topic" : ""), "aria-pressed": String(isOn(t)), onclick: () => toggle(t) }, t, isOn(t) ? icon("check") : null))),
      refine
    ];
  }

  // ---------- settings ----------
  function viewSettings() {
    const seg = (opts, cur, set) => h("div", { class: "seg", role: "group" }, opts.map(([v, label]) => h("button", { "aria-pressed": String(cur === v), onclick: () => { set(v); save(); applyTheme(); render(); } }, label)));
    let resetArmed = false;
    const keyIn = h("input", { id: "apiKey", type: "password", placeholder: S.apiKey ? "Key saved. Paste a new one to replace it" : "sk-ant-…", autocomplete: "off", spellcheck: "false" });
    const fileIn = h("input", { type: "file", accept: "application/json,.json", hidden: true, onchange: async (e) => {
      const f = e.target.files?.[0]; if (!f) return;
      try {
        const data = JSON.parse(await f.text());
        if (!data || typeof data !== "object" || !data.stash || !data.read) throw new Error("bad");
        const keepKey = S.apiKey;
        S = Object.assign(defaults(), data, { apiKey: keepKey });
        migrate(); refreshTopics(); save(); applyTheme(); toast("Backup restored"); render();
      } catch (err) { toast("That file isn't a Kernel backup."); }
    } });
    return [
      h("h1", { class: "view-title" }, "Settings"),
      accountSettings(),
      h("section", { class: "group" },
        h("h3", null, "Daily goal"),
        seg([[3, "3 ideas"], [5, "5 ideas"], [10, "10 ideas"]], S.goal, v => S.goal = v)),
      h("section", { class: "group" },
        h("h3", null, "Your interests"),
        h("span", { class: "hint" }, "Ideas from these topics come first in your feed. Fine-tune each one with its subtopics."),
        topicPicker({
          isOn: (t) => S.interests.includes(t),
          toggle: (t) => { S.interests = S.interests.includes(t) ? S.interests.filter(x => x !== t) : [...S.interests, t]; save(); render(); },
          isSubOn: (t, s) => subOn(t, s),
          toggleSub: (t, s) => { const k = subKey(t, s); S.subMuted = (S.subMuted || []).includes(k) ? S.subMuted.filter(x => x !== k) : [...(S.subMuted || []), k]; save(); render(); },
          news: !IN_CLAUDE && !!BETA_SERVER,
          openRefine: true
        })),
      h("section", { class: "group" },
        h("h3", null, "Categories"),
        h("span", { class: "hint" }, "Add your own topics, like Stoicism or Real estate. They show up in the feed, for book suggestions and when Claude sorts ideas."),
        S.categories.length ? h("div", { class: "row", style: "gap:8px" }, S.categories.map(c => h("span", { class: "chip cat-chip" }, c,
          h("button", { class: "cat-x", "aria-label": `Remove ${c}`, onclick: () => {
            S.categories = S.categories.filter(x => x !== c); S.interests = S.interests.filter(x => x !== c); refreshTopics(); save(); toast(`Removed ${c}. Books and ideas in it are kept.`); render();
          } }, icon("close"))))) : null,
        h("form", { class: "row", onsubmit: (e) => {
          e.preventDefault();
          const v = e.target.elements.newCat.value.trim().replace(/\s+/g, " ").slice(0, 30);
          if (!v) return;
          if (TOPICS.some(t => t.toLowerCase() === v.toLowerCase())) { toast(`${v} is already a category`); return; }
          S.categories.push(v); S.interests.push(v); refreshTopics(); save(); toast(`Added ${v}`); render();
        } }, h("div", { class: "field", style: "flex:1;margin:0;min-width:0" }, h("input", { id: "newCat", name: "newCat", placeholder: "New category", maxlength: "30", autocomplete: "off" })), h("button", { class: "btn ghost", type: "submit" }, icon("plus"), "Add"))),
      IN_CLAUDE || !BETA_SERVER ? null : h("section", { class: "group" },
        h("h3", null, "News brief"),
        h("label", { class: "check-row", for: "newsOn", style: "border:0;padding:0" },
          h("input", { type: "checkbox", id: "newsOn", checked: S.newsOn !== false, onchange: (e) => { setNews(e.target.checked); render(); } }),
          h("span", null, "Show the daily news brief", h("br"), h("span", { class: "hint" }, "6 top stories each morning as 30-second reads, with links to the full articles."))),
        S.newsOn === false ? null : [
          h("span", { class: "hint" }, `Sections: ${NEWS_SECTIONS.filter(s => !(S.newsMuted || []).includes(s)).join(", ") || "none"}. Change them under Your interests → Current Affairs.`),
          h("span", { class: "hint" }, "News has its own card on the home screen and is never mixed into your ideas.")
        ]),
      h("section", { class: "group" },
        h("h3", null, "Appearance"),
        seg([["system", "Auto"], ["light", "Light"], ["dark", "Dark"]], S.theme, v => S.theme = v)),
      h("section", { class: "group" },
        h("h3", null, "Feedback"),
        h("span", { class: "hint" }, "Kernel is in beta. Tell us what you like, what's confusing and what you'd pay for."),
        h("div", null, h("button", { class: "btn", onclick: () => openFeedback("settings") }, "Send feedback"))),
      IN_CLAUDE ? null : h("section", { class: "group" },
        h("h3", null, "Daily nudge"),
        nudgeSettings(),
        h("details", { class: "more" }, h("summary", null, "Use a calendar reminder instead"),
        h("span", { class: "hint", style: "display:block;margin:10px 0" }, "Open the file it saves and choose Add to Calendar."),
        h("div", { class: "row" },
          h("label", { class: "field", for: "remindAt", style: "margin:0;flex:1;min-width:0" }, "Time", h("input", { id: "remindAt", type: "time", value: S.remindAt || "08:00", onchange: (e) => { S.remindAt = e.target.value || "08:00"; save(); } })),
          h("button", { class: "btn ghost", style: "align-self:end", onclick: () => {
            const ics = reminderIcs(S.remindAt || "08:00");
            const a = h("a", { href: URL.createObjectURL(new Blob([ics], { type: "text/calendar" })), download: "kernel-daily-reminder.ics" });
            document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
            toast("Reminder file saved. Open it to add it to your calendar.");
          } }, icon("plus"), "Add to calendar")))),
      IN_CLAUDE ? null : h("section", { class: "group" },
        h("h3", null, "Beta invite"),
        h("span", { class: "hint" }, BETA_SERVER ? "With an invite code you can summarize any book and extract ideas with Claude, no API key needed." : "Invite codes switch on once the beta server is running."),
        h("div", { class: "key-state", style: `color:${S.inviteCode ? "var(--good)" : "var(--muted)"}` }, S.inviteCode ? `Invite code saved: ${S.inviteCode}` : "No invite code"),
        h("form", { class: "row", onsubmit: (e) => {
          e.preventDefault();
          const v = e.target.elements.invite.value.trim();
          if (!/^[A-Za-z0-9-]{4,40}$/.test(v)) { toast("Invite codes use letters, numbers and dashes."); return; }
          S.inviteCode = v; save(); toast("Invite code saved"); render();
        } }, h("div", { class: "field", style: "flex:1;margin:0;min-width:0" }, h("input", { id: "invite", name: "invite", placeholder: "Your invite code", autocomplete: "off", spellcheck: "false" })), h("button", { class: "btn", type: "submit" }, "Save")),
        S.inviteCode ? h("div", null, h("button", { class: "btn ghost", onclick: () => { S.inviteCode = ""; save(); render(); } }, "Remove code")) : null,
        h("label", { class: "check-row", for: "statsOn", style: "border:0;padding:4px 0" },
          h("input", { type: "checkbox", id: "statsOn", checked: S.statsOn !== false, onchange: (e) => {
            S.statsOn = e.target.checked; if (!S.statsOn) S.statsPending = {}; save(); toast(S.statsOn ? "Usage stats are on" : "Usage stats are off");
          } }),
          h("span", null, "Share usage counts", h("br"), h("span", { class: "hint" }, "Counts only, like app opens and ideas read, linked to your invite code or account. Kernel also adds to daily visit totals that aren't linked to anyone. Never titles or anything you type.")))),
      IN_CLAUDE ? null : h("section", { class: "group" }, h("details", { class: "more", open: !!S.apiKey }, h("summary", null, "Advanced: use your own Anthropic API key"),
        h("div", { style: "display:grid;gap:12px;margin-top:12px" },
        h("span", { class: "hint" }, "You don't need this: signed-in accounts use Kernel's own access to Claude. If you add your own key, Kernel uses it instead, with no limits. The key is stored only on this device and sent only to Anthropic, and Anthropic bills you for what you use."),
        h("div", { class: "key-state", style: `color:${S.apiKey ? "var(--good)" : "var(--muted)"}` }, S.apiKey ? `Key saved (ends in ${S.apiKey.slice(-4)})` : "No key saved"),
        h("form", { class: "row", onsubmit: (e) => {
          e.preventDefault();
          const v = keyIn.value.trim();
          if (!/^sk-ant-/.test(v)) { toast("That doesn't look like an Anthropic key (it starts with sk-ant-)."); return; }
          S.apiKey = v; save(); toast("API key saved"); render();
        } }, h("div", { class: "field", style: "flex:1;margin:0;min-width:0" }, keyIn), h("button", { class: "btn", type: "submit" }, "Save")),
        S.apiKey ? h("div", null, h("button", { class: "btn ghost", onclick: () => { S.apiKey = ""; save(); toast("API key removed"); render(); } }, "Remove key")) : null))),
      IN_CLAUDE ? null : h("section", { class: "group" },
        h("h3", null, "Install"),
        isStandalone() ? h("span", { class: "hint" }, "Kernel is installed on this device.") : installHelp()),
      moveSettings(),
      h("section", { class: "group" },
        h("h3", null, "Your data"),
        h("span", { class: "hint" }, "Everything is kept on this device. Make a backup before you switch phones or clear your browser."),
        h("div", { class: "row" },
          IN_CLAUDE ? null : h("button", { class: "btn ghost", onclick: () => {
            const { apiKey, ...rest } = S;
            const blob = new Blob([JSON.stringify(rest, null, 2)], { type: "application/json" });
            const a = h("a", { href: URL.createObjectURL(blob), download: `kernel-backup-${today()}.json` });
            document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
          } }, icon("download"), "Back up"),
          IN_CLAUDE ? null : h("button", { class: "btn ghost", onclick: () => fileIn.click() }, "Restore"),
          fileIn,
          h("button", { class: "btn danger", onclick: (e) => {
            if (resetArmed) {
              const { apiKey, books, categories, mine, interests, goal, theme, libState, inviteCode } = S;
              S = Object.assign(defaults(), { apiKey, books, categories, mine, interests, goal, theme, libState, inviteCode, onboarded: true, welcomeSeen: true });
              refreshTopics(); save(); applyTheme(); toast("Progress reset. Your books and ideas are kept."); render(); return;
            }
            resetArmed = true; e.currentTarget.textContent = "Tap again to clear streaks, reads and stashes";
          } }, "Reset progress"))),
      h("p", { class: "hint", style: "text-align:center;margin-top:20px" }, "Kernel · sample ideas are original summaries of well-known concepts."),
      IN_CLAUDE ? null : h("p", { class: "hint", style: "text-align:center;margin:0 0 4px" }, h("a", { href: "privacy.html" }, "Privacy policy")),
      h("p", { class: "hint version-line", style: "text-align:center;margin:0" }, `Version ${APP_VERSION}`)
    ];
  }

  // ---------- daily review: a minute of remembering ideas you read before ----------
  // S.review[id] = { n: times remembered in a row, due: day, last: day, ok: true once remembered }.
  // Remembered ideas come back after a longer and longer gap; forgotten ones come back tomorrow.
  const REVIEW_SIZE = 3, REVIEW_GAPS = [3, 7, 16, 35, 90, 180];
  const reviewedToday = () => S.reviewDays?.[today()] || 0;
  function reviewItems() {
    const room = REVIEW_SIZE - reviewedToday();
    if (room <= 0) return [];
    const t = today(), byId = new Map(allIdeas().map(i => [i.id, i])), kept = new Set(Object.values(S.stash).flat());
    const again = [], fresh = [];
    for (const [id, day] of Object.entries(S.read)) {
      const item = byId.get(id), r = S.review[id];
      if (!item || id.startsWith("news-")) continue;
      if (r) { if (r.due <= t) again.push({ item, k: r.due }); }
      else if (day !== t) fresh.push({ item, k: hash(id + t) + (kept.has(id) ? 0 : 5e9) }); // stashed ideas first
    }
    const pick = (list) => list.sort((a, b) => a.k < b.k ? -1 : a.k > b.k ? 1 : 0).map(x => x.item);
    return [...pick(again), ...pick(fresh)].slice(0, room);
  }
  function gradeReview(id, ok) {
    const t = today(), old = S.review[id] || { n: 0 }, n = ok ? old.n + 1 : 0;
    S.review[id] = { n, due: dayKey(ok ? REVIEW_GAPS[Math.min(n, REVIEW_GAPS.length) - 1] : 1), last: t, ok: ok || !!old.ok };
    S.reviewDays = { ...S.reviewDays, [t]: reviewedToday() + 1 };
    track("reviews"); if (ok) track("reviewsOk");
    save(); checkBadges();
  }
  function reviewCard() {
    const n = reviewItems().length;
    if (!n) return null;
    return h("button", { class: "review-card", onclick: openReview },
      h("span", { class: "review-ico" }, icon("recall")),
      h("span", { class: "review-text" }, h("b", null, "Do you still remember?"),
        h("span", null, `${n} ${n === 1 ? "idea" : "ideas"} you read before · 1 min`)),
      icon("right"));
  }
  function openReview() {
    const items = reviewItems();
    if (!items.length) { toast("Nothing to review yet. Ideas you read today come back tomorrow."); return; }
    let at = 0, shown = false, right = 0;
    const back = document.body.style.overflow;
    const root = h("div", { class: "focus review", role: "dialog", "aria-modal": "true", "aria-label": "Daily review" });
    const close = () => { root.remove(); document.removeEventListener("keydown", onKey); document.body.style.overflow = back; render(); celebrate(); };
    const onKey = (e) => { if (e.key === "Escape" && !document.querySelector(".scrim, .deeper")) close(); };
    const grade = (ok) => { if (!shown) return; gradeReview(items[at].id, ok); if (ok) right++; buzz(10); at++; shown = false; draw(); };
    const draw = () => {
      const item = items[at];
      const top = h("div", { class: "focus-top" },
        h("button", { class: "round-btn", "aria-label": "Close review", onclick: close }, icon("close")),
        h("div", { class: "focus-progress", role: "img", "aria-label": `${Math.min(at, items.length)} of ${items.length} reviewed` }, items.map((_, i) => h("i", { class: i < at ? "done" : null }))));
      if (!item) {
        const missed = items.length - right;
        root.replaceChildren(top, h("div", { class: "focus-stage" }, h("div", { class: "focus-done" },
          h("div", { class: "big", tabindex: "-1" }, `${right} of ${items.length}`),
          h("p", { class: "lede", style: "margin:0;text-align:center" }, missed
            ? `${right ? "Nice work. " : ""}${missed === 1 ? "The one you missed comes" : `The ${missed} you missed come`} back tomorrow. That's how ideas stick.`
            : "You remembered every one. They'll come back in a few days, then less and less often."),
          unreadPool(new Set()).length ? h("button", { class: "btn", onclick: () => { close(); if (!document.querySelector(".scrim")) openIdeas(); } }, "Read new ideas", icon("arrowRight")) : null,
          h("button", { class: "btn ghost", onclick: close }, "Back to home"))));
        root.querySelector(".big").focus();
        return;
      }
      root.replaceChildren(top,
        h("div", { class: "focus-stage" }, h("article", { class: "focus-card" },
          h("div", { class: "eyebrow" }, item.topic, item.sub ? h("span", { class: "sub-tag" }, "› " + item.sub) : null),
          h("h3", { tabindex: "-1" }, item.title),
          shown ? h("p", null, item.body) : h("p", { class: "review-ask" }, "What was the idea? Say it in your own words, then check."),
          shown && item.source ? h("div", { class: "source", style: "white-space:normal" }, item.source) : null)),
        h("div", { class: "review-actions" }, shown
          ? [h("button", { class: "btn ghost", onclick: () => grade(false) }, "I'd forgotten"), h("button", { class: "btn", onclick: () => grade(true) }, icon("check"), "I remembered")]
          : h("button", { class: "btn", onclick: () => { shown = true; draw(); } }, "Show the idea")));
      root.querySelector("h3").focus({ preventScroll: true });
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    document.body.append(root); draw();
  }

  // ---------- badges: for reading, finishing and remembering, never for just opening the app ----------
  // S.badges[id] = the day it was earned. Once earned, a badge stays.
  const TOPIC_GOAL = 25;
  const badge = (id, kind, need, name, what) => ({ id, kind, need, name, what });
  const BADGES = [
    badge("read-10", "read", 10, "Curious mind", "10 ideas read"), badge("read-50", "read", 50, "Regular reader", "50 ideas read"),
    badge("read-100", "read", 100, "Hundred club", "100 ideas read"), badge("read-250", "read", 250, "Deep reader", "250 ideas read"),
    badge("book-1", "book", 1, "First book", "1 book finished"), badge("book-5", "book", 5, "Bookshelf", "5 books finished"),
    badge("recall-5", "recall", 5, "It's sticking", "5 ideas remembered in review"), badge("recall-20", "recall", 20, "Sharp memory", "20 ideas remembered in review"),
    badge("recall-50", "recall", 50, "Never forgets", "50 ideas remembered in review")
  ];
  const topicBadge = (t) => badge("topic-" + t, "topic", TOPIC_GOAL, `${t} explorer`, `${TOPIC_GOAL} ideas read in ${t}`);
  const rememberedCount = () => Object.values(S.review).filter(r => r.ok).length;
  function badgeStatus() {
    const byId = new Map(allIdeas().map(i => [i.id, i])), topics = {}; let read = 0;
    for (const id of Object.keys(S.read)) {
      if (id.startsWith("news-")) continue;
      read++;
      const t = byId.get(id)?.topic; if (t) topics[t] = (topics[t] || 0) + 1;
    }
    const have = { read, book: Object.keys(S.booksDone).length, recall: rememberedCount() };
    const earnedTopics = Object.keys(S.badges).filter(k => k.startsWith("topic-")).map(k => k.slice(6));
    const all = [...BADGES, ...new Set([...Object.keys(topics), ...earnedTopics])].map(b => typeof b === "string" ? topicBadge(b) : b);
    return all.map(b => ({ ...b, have: b.kind === "topic" ? topics[b.id.slice(6)] || 0 : have[b.kind], day: S.badges[b.id] || null }));
  }
  let newBadges = []; // earned but not shown yet
  function checkBadges(quiet) {
    const got = badgeStatus().filter(b => !b.day && b.have >= b.need);
    if (!got.length) return 0;
    for (const b of got) { S.badges[b.id] = today(); track("badges"); }
    save();
    if (!quiet) { newBadges.push(...got); setTimeout(celebrate, 350); }
    return got.length;
  }
  const medal = (b, off) => h("span", { class: `medal ${b.kind}${off ? " off" : ""}`, "aria-hidden": "true" }, String(b.need));
  // Waits until the reader and any other sheet are closed, so it never interrupts reading.
  function celebrate() {
    if (!newBadges.length || document.querySelector(".focus, .scrim, .deeper")) return;
    const list = newBadges; newBadges = [];
    openBadges(list, list.length === 1 ? "You earned a badge" : `You earned ${list.length} badges`);
    buzz([15, 30, 15]);
  }
  function openBadges(list, title) {
    const close = () => { scrim.remove(); document.removeEventListener("keydown", esc); render(); };
    const esc = (e) => { if (e.key === "Escape") close(); };
    const scrim = h("div", { class: "scrim", onclick: (e) => { if (e.target === scrim) close(); } },
      h("div", { class: "sheet badge-sheet", role: "dialog", "aria-modal": "true", "aria-label": title },
        h("h4", null, title),
        list.map(b => h("div", { class: "badge-won" }, medal(b), h("div", null, h("b", null, b.name), h("span", null, b.what)),
          IN_CLAUDE ? null : h("button", { class: "icon-btn only", "aria-label": `Share the ${b.name} badge`, onclick: () => shareBadge(b) }, icon("share")))),
        h("button", { class: "btn block", onclick: close }, "Done")));
    document.body.append(scrim); document.addEventListener("keydown", esc);
    scrim.querySelector(".btn.block").focus({ preventScroll: true });
  }
  const MEDAL_COLOURS = { read: ["#ffe15a", "#2a2405"], book: ["#8ea2ff", "#0e1430"], recall: ["#5fd19c", "#08301e"], topic: ["#fb923c", "#331502"] };
  async function badgeImage(b) {
    try { await Promise.all(['800 72px "Bricolage Grotesque"', '400 40px "Source Serif 4"'].map(f => document.fonts.load(f))); } catch (e) {}
    const W = 1080, c = document.createElement("canvas"); c.width = c.height = W;
    const ctx = c.getContext("2d"), [fill, ink] = MEDAL_COLOURS[b.kind], sans = '"Bricolage Grotesque", "Segoe UI", sans-serif';
    ctx.fillStyle = "#18223a"; ctx.fillRect(0, 0, W, W);
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(W / 2, 390, 190, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = ink; ctx.globalAlpha = .25; ctx.lineWidth = 8; ctx.beginPath(); ctx.arc(W / 2, 390, 164, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1;
    ctx.fillStyle = ink; ctx.font = `800 150px ${sans}`; ctx.fillText(String(b.need), W / 2, 398);
    let size = 84; do { ctx.font = `800 ${size}px ${sans}`; size -= 4; } while (ctx.measureText(b.name).width > W - 160 && size > 40);
    ctx.fillStyle = "#ffffff"; ctx.fillText(b.name, W / 2, 700);
    ctx.fillStyle = "#e8ebf3"; ctx.font = '400 42px "Source Serif 4", Georgia, serif'; ctx.fillText(b.what, W / 2, 785);
    ctx.fillStyle = "#ffe15a"; ctx.font = `800 36px ${sans}`; ctx.fillText("kernelreads.com", W / 2, 960);
    return await new Promise(r => c.toBlob(r, "image/png"));
  }
  async function shareBadge(b) {
    const blob = await badgeImage(b).catch(() => null);
    if (!blob) { toast("Couldn't make an image on this device."); return; }
    const file = new File([blob], `kernel-badge-${b.kind}-${b.need}.png`, { type: "image/png" });
    track("shares");
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], text: `I earned "${b.name}" on Kernel: ${b.what}. ${APP_URL}` }); return; }
      catch (e) { if (e?.name === "AbortError") return; }
    }
    const url = URL.createObjectURL(blob);
    h("a", { href: url, download: file.name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    toast("Badge image saved");
  }
  // Progress page: everything earned, then the badges you're closest to.
  function badgeSection() {
    const all = badgeStatus(), won = all.filter(b => b.day).sort((a, b) => b.day.localeCompare(a.day));
    const seen = new Set(), next = all.filter(b => !b.day).sort((a, b) => b.have / b.need - a.have / a.need)
      .filter(b => { const k = b.kind; if (seen.has(k)) return false; seen.add(k); return true; }); // one of each kind
    return [
      h("h2", { class: "sub" }, "Badges", won.length ? h("span", { class: "hint badge-count" }, `${won.length} earned`) : null),
      won.length ? h("div", { class: "badge-grid" }, won.map(b => h("button", { class: "medal-tile", onclick: () => openBadges([b], "Your badge") }, medal(b), h("b", null, b.name), h("span", null, b.what)))) : null,
      next.length ? h("div", { class: "badge-next" }, h("span", { class: "hint" }, "Next up"), next.map(b => h("div", { class: "badge-row" }, medal(b, true),
        h("div", null, h("b", null, b.name), h("span", null, b.what), h("div", { class: "track" }, h("span", { style: `width:${Math.min(100, b.have / b.need * 100)}%` }))),
        h("em", null, `${Math.min(b.have, b.need)}/${b.need}`)))) : null
    ];
  }

  // ---------- first run ----------
  // New people go straight into reading: no setup screens. After 3 ideas (or when they close the reader) one
  // question asks which topics they'd like more of. The daily goal and news brief can be changed in Settings.
  function takeHomeReads() { // ideas already read in the reader on welcome.html
    try {
      const ids = JSON.parse(localStorage.getItem("kernel-home-reads") || "[]");
      localStorage.removeItem("kernel-home-reads");
      return Array.isArray(ids) ? ids.filter(x => typeof x === "string").slice(0, 10) : [];
    } catch (e) { return []; }
  }
  const startWithoutSetup = () => { S.onboarded = true; S.welcomeSeen = true; S.topicsAsked = false; S.quick = true; save(); render(); };
  async function quickStart() {
    hit("start");
    startWithoutSetup();
    await libReady;
    takeHomeReads().forEach(id => { if (ideaById(id)) markRead(id, { onlyAdd: true }); });
    if (document.querySelector(".focus") || !startReading(null, "Ideas for you")) render();
  }
  // done(changed): changed is true if they picked any topics.
  function askTopics(done) {
    if (S.topicsAsked) return;
    S.topicsAsked = true; save();
    const picks = new Set(S.interests), mutedSubs = new Set(S.subMuted || []); let refineOpen = false;
    const tellStats = statsActive() && !S.statsNoticeSeen;
    const sheet = h("div", { class: "sheet", role: "dialog", "aria-modal": "true", "aria-label": "Choose your topics" });
    const scrim = h("div", { class: "scrim" }, sheet);
    const finish = (keep) => {
      if (keep) { S.interests = [...picks]; S.subMuted = [...mutedSubs].filter(k => picks.has(k.split("›")[0])); }
      if (tellStats) { S.statsNoticeSeen = true; if (!S.inviteCode) S.statsPending = {}; }
      save(); document.removeEventListener("keydown", onKey, true); scrim.remove(); done?.(keep && picks.size > 0);
    };
    const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); finish(false); } };
    const draw = () => sheet.replaceChildren(...[
      h("h4", null, "Good start. What would you like more of?"),
      h("p", { class: "hint", style: "margin:0;font-size:14px" }, "Pick a few and your next ideas will match. You can change this any time in Settings."),
      ...topicPicker({
        isOn: (t) => picks.has(t),
        toggle: (t) => { picks.has(t) ? picks.delete(t) : picks.add(t); draw(); },
        isSubOn: (t, s) => !mutedSubs.has(subKey(t, s)),
        toggleSub: (t, s) => { const k = subKey(t, s); mutedSubs.has(k) ? mutedSubs.delete(k) : mutedSubs.add(k); draw(); },
        news: false, openRefine: refineOpen, onRefineToggle: (o) => { refineOpen = o; }
      }),
      tellStats ? h("p", { class: "hint", style: "margin:0" }, "To help improve Kernel, the app sends simple counts (like app opens and ideas read, never titles or anything you type), linked to your invite code or account. You can turn this off in Settings.") : null,
      picks.size ? h("button", { class: "btn block", onclick: () => finish(true) }, `Show me ${picks.size === 1 ? "this" : "these"}`) : null,
      h("button", { class: "btn ghost block", onclick: () => finish(false) }, "Keep a mix of everything")
    ].flat().filter(Boolean));
    draw();
    document.addEventListener("keydown", onKey, true);
    document.body.append(scrim);
  }

  // ---------- routing ----------
  const VIEWS = { feed: viewFeed, books: viewBooks, create: viewCreate, stashes: viewStashes, progress: viewProgress, settings: viewSettings, inbox: viewInbox };
  const current = () => { const v = location.hash.slice(1); return VIEWS[v] ? v : (/^book-[a-z0-9-]+$/.test(v) ? v : "feed"); };
  function render() {
    const route = current();
    const v = route.startsWith("book-") ? "books" : route;
    const s = liveStreak();
    const pill = document.getElementById("streakPill");
    pill.classList.toggle("live", S.lastDay === today());
    pill.hidden = s === 0;
    document.getElementById("streakNum").textContent = String(s);
    document.querySelectorAll("nav.tabs a").forEach(a => { if (a.dataset.view === v) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
    const viewFn = route.startsWith("book-") ? () => viewBook(route.slice(5)) : VIEWS[v];
    const main = document.getElementById("view");
    main.dataset.view = route.startsWith("book-") ? "book" : v;
    main.replaceChildren(...[viewFn()].flat(4).filter(Boolean));
    document.getElementById("rail")?.replaceChildren(...railContent().flat(4).filter(Boolean));
    document.getElementById("sideFoot")?.replaceChildren(...sideFootContent());
  }
  function renderKeepFocus(id) {
    const el = document.getElementById(id); const pos = el?.selectionStart;
    render();
    const n = document.getElementById(id); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) {} }
  }
  let lastView = current();
  window.addEventListener("hashchange", () => { const v = current(); if (v === "settings" && !accountsOpen) loadAccountsStatus(); if (v !== lastView) { lastView = v; openColl = null; renaming = false; window.scrollTo(0, 0); trackBookView(v); } render(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { trackOpen(); hitOpen(); render(); flushStats(); loadBrief(); loadDrops(); loadAccountsStatus(); syncNow(); refreshMe(); loadUsage(); loadInbox(); } else { flushStats(true); saveNudgeNote(); if (ACC?.dirty) syncNow(); } });

  applyTheme();
  render();
  const libReady = loadLibrary();
  function showWelcome() {
    if (S.welcomeSeen) return showStatsNotice();
    S.welcomeSeen = true; if (statsActive()) S.statsNoticeSeen = true; save();
    const close = () => scrim.remove();
    const scrim = h("div", { class: "scrim", onclick: (e) => { if (e.target === scrim) close(); } },
      h("div", { class: "sheet", role: "dialog", "aria-modal": "true", "aria-label": "Welcome to the beta" },
        h("span", { class: "beta-pill", style: "justify-self:start" }, "Beta"),
        h("h4", null, "Thanks for trying Kernel early"),
        h("ol", { class: "points", style: "font-family:var(--f-display);font-size:15px" },
          h("li", null, "Open Books and read one summary from the Kernel library. The Intelligent Investor and Atomic Habits also have chapter guides."),
          h("li", null, "Tap Read on the feed to swipe through today's ideas."),
          h("li", null, "Tap Feedback at the top any time to tell us what you think.")),
        h("p", { class: "hint", style: "margin:0" }, "Everything, including paid-to-be features like chapter deep dives, is unlocked during the beta."),
        statsActive() ? h("p", { class: "hint", style: "margin:0" }, "To help improve Kernel, the app sends simple counts (like app opens and ideas read, never titles or anything you type), linked to your invite code or account. You can turn this off in Settings.") : null,
        h("a", { class: "btn block", href: "#books", onclick: close }, "Explore the library"),
        h("button", { class: "btn ghost block", onclick: close }, "Maybe later")));
    document.body.append(scrim);
  }

  takeInviteFromHash();
  document.getElementById("betaBtn")?.addEventListener("click", () => openFeedback("header"));
  const moveCode = takeMoveFromHash();
  const openCode = takeOpenFromHash();
  const firstSheet = () => { if (!S.onboarded) quickStart(); else showWelcome(); };
  const readId = !IN_CLAUDE && (location.hash.match(/^#read-([A-Za-z0-9._-]{1,80})$/) || [])[1];
  if (readId) history.replaceState(null, "", location.pathname + location.search + "#feed");
  const entry = location.hash === "#start" || location.hash === "#signin" ? location.hash.slice(1) : null;
  if (entry) history.replaceState(null, "", location.pathname + location.search + "#feed");
  if (entry === "signin" && !IN_CLAUDE) openSignIn(firstSheet);
  else if (moveCode) moveIn(moveCode).then(firstSheet);
  else if (openCode) openShared(openCode, () => { if (!S.onboarded) startWithoutSetup(); else showWelcome(); }); // closing a shared idea lands on the home screen
  else if (readId && S.onboarded) openFromNudge(readId);
  else firstSheet();
  updateInboxBadges();
  // Badges for reading done before badges existed: a quiet note, not a pop-up.
  libReady.then(() => { const n = checkBadges(true); if (n) { render(); if (!document.querySelector(".scrim, .focus")) toast(`You've already earned ${n} ${n === 1 ? "badge" : "badges"}. See Progress.`); } });
  hitOpen(); checkNudge();
  navigator.serviceWorker?.addEventListener("message", (e) => { if (typeof e.data?.kernelRead === "string") openFromNudge(e.data.kernelRead); });
  trackOpen(); trackBookView(current()); loadBrief(); loadDrops(); loadAccountsStatus(); syncNow(); refreshMe(); loadUsage(); loadInbox();
  setTimeout(() => flushStats(), 3000);

  if (!IN_CLAUDE && "serviceWorker" in navigator && location.protocol !== "file:") {
    window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
    // Phones keep an installed app open in the background for days, so look for a new version each time it's
    // reopened, and switch to it then. Never while someone is reading, typing or partway through something.
    let hadWorker = !!navigator.serviceWorker.controller, updated = false, shownAt = Date.now();
    const inUse = () => document.querySelector(".focus, .scrim, .deeper") || busy || nudgeBusy || draft.text || preview.length || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || "");
    const switchOver = () => { if (updated && !document.hidden && Date.now() - shownAt < 15000 && !inUse()) { saveNudgeNote(); location.reload(); } };
    navigator.serviceWorker.addEventListener("controllerchange", () => { if (hadWorker) { updated = true; switchOver(); } hadWorker = true; });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) return;
      shownAt = Date.now(); switchOver();
      navigator.serviceWorker.getRegistration().then(reg => reg?.update()).catch(() => {});
    });
  }
})();
