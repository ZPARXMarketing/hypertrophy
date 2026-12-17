# Hypertrophy

A workout logger built to make progressive overload automatic, with an AI coach that builds workouts from a sentence. It's an installable web app (PWA) that works offline, with no build step and no dependencies. Open source under the MIT license: use the hosted app or run your own copy.

## What it does

- **AI coach.** Describe what you want ("3 days a week, full gym, bad left shoulder") and the AI builds a single workout or a weekly plan. It only picks exercises from the app's library that your equipment allows, so every pick has photos, muscles and automatic progression. Start it now, save it as sessions, or make it your plan. Runs on DeepSeek through OpenRouter by default (DeepSeek's own API and OpenAI are the other choices). The site owner's account uses the server's key; everyone else adds their own (Settings → AI coach).
- **Equipment switch.** Buttons at the top of every main screen pick No equipment, Dumbbells only or Full gym. The library, plan picks, the AI coach and every workout you start follow it: exercises it rules out are swapped for a move that works the same muscle (or left as a muscle slot to pick). It opens on Full gym unless Settings → Equipment sets another default; Settings also lists what your full gym has.
- **One button to start.** Today leads with what to train next (the plan's session or the next routine) and a big Start button. Other routines sit under "Other workouts".
- **How to do it, as you lift.** Each exercise in a workout shows its start and finish photos, alternating to show the movement, with its steps one tap away. Settings can turn it off.
- **Focus mode.** One exercise and one set at a time: big weight and rep steppers, optional "reps left in the tank", then Log set. The rest timer starts and the next exercise comes up when one is done. "List" in the header switches to every set at once (and back); Settings turns it off.
- **Progressive overload.** Each exercise shows what you did last time and a goal for today. This uses double progression: add a rep to each set until every set reaches the top of the rep range, then add weight (the jump size is set per exercise). Reps in reserve tune it: 3+ left adds 2 reps, 4+ left at the top doubles the weight jump, 0 left holds last time's target.
- **Deloads and layoffs.** A lift stalled for 3 sessions gets a lighter day (about 10% off), at most once every 3 sessions. Back after 14+ days: start 10% lighter; 28+ days: 20%. Bodyweight-only lifts drop reps instead.
- **Recovery-aware.** If the planned session's main muscles are still red-hot on the body map, Today offers the freshest other session. Doing one out of order doesn't skip the one it replaced.
- **Barbell help.** Barbell lifts show plates per side for the set's weight and a warm-up ladder (bar, ~50%, ~70%, ~85%).
- **Rest alert.** Optional notification when rest is over and the app is in the background. Works where the page keeps running (Android, desktop); a locked iPhone pauses web apps, so there it alerts on return.
- **Feedback.** Personal records are flagged as they happen. The workout summary marks each exercise Up, Same or Down against last time. Lifts with no gain in 3 sessions are marked Stalled.
- **Volume.** Weekly sets per body-map muscle (main target 1, helpers ½) against a target (10 by default, adjustable in Settings).
- **Cardio.** Logs minutes, distance and heart rate, compares each session with the last one, and shows weekly minutes for the past 8 weeks.
- **Bodyweight.** Daily weigh-ins with a 7-day average.
- **History.** Every workout can be edited or deleted. Each exercise has a chart of its estimated 1RM.
- **Backup.** Export and import a JSON file from Settings.
- **Body map.** A front and back view of 14 muscle groups, coloured by recovery. Each checked set heats the muscles an exercise works: one set of a main exercise is yellow, two orange, three red, and helper muscles get half. Heat falls in a straight line, so a red muscle turns blue after the recovery window (3 days by default, changeable in Settings and per muscle). Every muscle has a live cooldown timer, and the map lists the muscles that are ready and longest since trained.
- **Plans.** Four ready-made plans (full body 3 days and upper/lower 4 days, each for a full gym or no equipment) with every exercise picked: press Start and follow it. Or build your own long-term plan: goal, training days, 4–16 weeks and a session style (full body, upper/lower, push/pull/legs). Its sessions name muscle groups; starting one picks an exercise for each (the last one you used for that muscle, else a hand-picked move your equipment allows). Swap any from its Options. The Schedule shows every week; missed days don't skip a session.
- **Workout groups.** Group a few saved sessions (Plan tab → Workout groups), start any one of them, or schedule the whole group: pick the days and 4–16 weeks and its workouts take turns as your plan. A ready-made group, Floor only full body, adds three no-equipment workouts (Floor A, B, C) that need nothing but the floor; together they work every muscle except biceps and lats, which need something to pull on.
- **Intensity.** Light, Moderate or Hard sets the number of sets per plan exercise (2, 3 or 4) and how close to failure to go.
- **Bonus sets.** Finish with every set done and the app offers an extra set for each of the day's muscles that isn't red yet.
- **Accounts.** Start as a guest (data stays in the browser). Create an account at any time and everything the guest logged is saved to it, then synced across devices. Works offline and syncs when back online.
- **Exercise library.** Tap a muscle to see every exercise for it that your equipment allows, with start and finish photos that alternate to show the movement, the muscles it works and the steps. The equipment switch at the top sets what shows.
- **Do it now.** Every exercise (the library page, each row in a muscle's list, and its Progress page) has a one-tap Log button: weight and reps steppers prefilled from last time, then Log set. No workout needed: sets go into the live workout if one is running, else into a "Quick sets" entry in History (sets within 2 hours share one), so progression, the body map and volume count them straight away. Undo last takes one back.
- **Session builder.** Tap + on any library exercise and choose where it goes: the current workout, a saved session, or a new one you name. After the first add, that session is the one you're building: a bar at the top shows it, and every + adds straight to it until you press Done. Edit a session to set sets and order, browse or search for more, or start it. Any workout can be saved as a session to reuse.

The starter sessions are a 4-day upper/lower split (Upper A, Lower A, Upper B, Lower B) plus a Cardio session. The exercise library is preloaded, and everything can be edited.

## Design

The app uses the [Legible design system](https://github.com/ZPARXMarketing/Legible-DesignSystem), vendored in `vendor/legible/`. Every color comes from Legible's tokens. **Settings → Text and theme** opens the Legible reader panel, which offers six themes, fonts, text size, spacing, contrast levels and a color-vision mode. Changes apply to the whole app and are saved on the device.

## Data

Everything is stored in `localStorage` on the device (key `hypertrophy.v1`). Signed-in users also keep a copy in Cloudflare D1, synced by `worker.js`: one gzipped JSON copy per account with a revision number. When two devices both change data, the copies are merged: lists are joined by id, the device's own changes win, and deletions are kept as tombstones so they don't come back.

### Accounts server

`worker.js` handles `/api/*` (sign up, sign in, sign out, data, change password, delete account) and serves everything else as static files. Passwords are hashed with PBKDF2-SHA256 (100,000 iterations). Sessions use an HttpOnly cookie, and only a hash of the token is stored. Sign-in locks for 15 minutes after 10 wrong passwords. The tables are created on first use. The D1 database (`hypertrophy-accounts`) has no id in `wrangler.jsonc`, so wrangler creates it on the first deploy. There is no password reset by email yet.

### AI coach

`ai.js` builds the request and checks the reply; app.js and worker.js share it. Providers: **OpenRouter** (default, `deepseek/deepseek-v4.1-flash`, strict JSON schema), **DeepSeek** direct (`deepseek-chat`, JSON mode with the shape in the prompt) and **OpenAI** (`gpt-4.1-mini`, strict JSON schema). All use the Chat Completions format and accept calls straight from the browser.

- **Your own key:** Settings → AI coach. It's kept in this browser only (`localStorage` key `hypertrophy.ai`), never synced, exported or sent to the app's server; the browser calls the provider directly. Signing out removes it.
- **The server's key:** for the owner's account only. Set the key and the owner's sign-in email as Worker secrets; that account then uses the AI coach with no key on the device. Every other account (and every guest) must add its own key:

```bash
npx wrangler secret put OPENROUTER_API_KEY
npx wrangler secret put OWNER_EMAIL   # the owner's sign-in email; several may be listed, comma-separated
```

Or `DEEPSEEK_API_KEY` / `OPENAI_API_KEY`. With several set, the first of OpenRouter, DeepSeek, OpenAI is used unless `AI_PROVIDER` names one. Optional: `AI_MODEL` (the provider's model, defaults above). Without `OWNER_EMAIL` nobody can use the server's key.

The default model (DeepSeek V4.1 Flash) thinks before it answers unless told not to; the request turns that off (`reasoning: { enabled: false }`), since the thinking could use up the reply cap and leave the answer empty.

## Run your own copy

1. Fork or clone this repo.
2. `npx wrangler deploy` (needs a free Cloudflare account; the D1 database is created on the first deploy).
3. Optional: `npx wrangler secret put OPENROUTER_API_KEY` to give signed-in users the AI coach.

Any static host works for the app alone (no accounts or server AI); the AI coach then works with each user's own key.

## Run locally

```bash
npm start      # serves on http://localhost:8080
npm test       # unit tests for the training logic
npx wrangler dev   # app + accounts API with a local database, on http://localhost:8787
```

## Files

| File | What it is |
| --- | --- |
| `index.html` | Shell, tab bar, rest timer, Legible boot |
| `app.js` | Screens, state and events |
| `logic.js` | Pure training logic: progression (effort, deload, layoff), PRs, trends, weekly stats, plates, warm-ups |
| `data.js` | Starter exercises and routines |
| `plan.js` | Ready-made plans, custom splits, rotation and schedule, recovery-aware choice, intensity, bonus sets |
| `sync.js` | Account sync: merge and API calls |
| `ai.js` | AI coach: providers (OpenRouter, DeepSeek, OpenAI), candidate exercises, request and schema, reply checking |
| `worker.js` | Cloudflare Worker: accounts API on D1, and the AI coach with the server's key |
| `body.js` | Muscle regions, recovery heat, equipment, no-equipment extras |
| `bodymap.js` | Body outlines for the map |
| `library.json` | 750 exercises, built by `tools/build-library.py` |
| `app.css` | Layout on Legible tokens |
| `sw.js` | Offline cache (bump `VERSION` on every release) |

## Credits

- Exercise library and photos: [free-exercise-db](https://github.com/yuhonas/free-exercise-db), public domain. Photos load from jsDelivr at a pinned commit and are cached once viewed. Rebuild `library.json` with `python3 tools/build-library.py exercises.json > library.json`.
- Body outlines: [react-body-highlighter](https://github.com/GV79/react-body-highlighter), MIT License (`licenses/react-body-highlighter.txt`).

## License

MIT, see [LICENSE](LICENSE). Third-party parts keep their own licenses (see Credits; Legible's is in `vendor/legible/`).
