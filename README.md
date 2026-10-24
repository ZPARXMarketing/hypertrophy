# Hypertrophy

A workout logger built to make progressive overload automatic. It's an installable web app (PWA) that works offline, with no build step and no dependencies.

## What it does

- **Fast logging.** Start a routine and every set is pre-filled with today's target. Tap ✓ to log a set and the rest timer starts. Changing the weight on one set carries it to the unchecked sets below.
- **Progressive overload.** Each exercise shows what you did last time and a goal for today. This uses double progression: add a rep to each set until every set reaches the top of the rep range, then add weight (the jump size is set per exercise).
- **Feedback.** Personal records are flagged as they happen. The workout summary marks each exercise Up, Same or Down against last time. Lifts with no gain in 3 sessions are marked Stalled.
- **Volume.** Weekly sets per muscle are shown against a target (10 by default, adjustable in Settings).
- **Cardio.** Logs minutes, distance and heart rate, compares each session with the last one, and shows weekly minutes for the past 8 weeks.
- **Bodyweight.** Daily weigh-ins with a 7-day average.
- **History.** Every workout can be edited or deleted. Each exercise has a chart of its estimated 1RM.
- **Backup.** Export and import a JSON file from Settings.

The starter routine is a 4-day upper/lower split (Upper A, Lower A, Upper B, Lower B) plus a Cardio routine. The exercise library is preloaded, and everything can be edited.

## Design

The app uses the [Legible design system](https://github.com/ZPARXMarketing/Legible-DesignSystem), vendored in `vendor/legible/`. Every color comes from Legible's tokens. **Settings → Text and theme** opens the Legible reader panel, which offers six themes, fonts, text size, spacing, contrast levels and a color-vision mode. Changes apply to the whole app and are saved on the device.

## Data

Everything is stored in `localStorage` on the device (key `hypertrophy.v1`). There is no account and no sync, so export a backup now and then.

## Run locally

```bash
npm start      # serves on http://localhost:8080
npm test       # unit tests for the training logic
```

## Files

| File | What it is |
| --- | --- |
| `index.html` | Shell, tab bar, rest timer, Legible boot |
| `app.js` | Screens, state and events |
| `logic.js` | Pure training logic: progression, PRs, trends, weekly stats |
| `data.js` | Starter exercises and routines |
| `app.css` | Layout on Legible tokens |
| `sw.js` | Offline cache (bump `VERSION` on every release) |
