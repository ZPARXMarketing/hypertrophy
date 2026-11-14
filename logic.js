// Pure training logic: no DOM, no storage. Tested in test/logic.test.js.

export const MUSCLES = ['Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps', 'Quads', 'Hamstrings', 'Glutes', 'Calves', 'Abs'];

// Epley estimate of a one-rep max. Past 12 reps it overstates, so cap the reps it trusts.
export const e1rm = (w, r) => (w > 0 && r > 0 ? w * (1 + Math.min(r, 12) / 30) : 0);

export const round = (n, step = 0.5) => Math.round(n / step) * step;

// Weight 0 is a bodyweight set (pull-ups, leg raises): it counts, and is ranked by reps.
export const workingSets = (entry) => (entry?.sets || []).filter((s) => s.done && s.r > 0 && s.w >= 0 && s.w !== null);

// Strength score for ranking sets: the 1RM estimate, plus a tiny rep term so bodyweight sets still order.
export const score = (s) => e1rm(s.w, s.r) + s.r / 1000;

export const bestE1rm = (entry) => Math.max(0, ...workingSets(entry).map(score));

export const volume = (entry) => workingSets(entry).reduce((t, s) => t + s.w * s.r, 0);

// Finished sessions that include this exercise, newest first, as { session, entry }.
export function exerciseHistory(sessions, exId, { before } = {}) {
  const out = [];
  for (const session of sessions) {
    if (before && session.date >= before) continue;
    const entry = session.entries.find((e) => e.exId === exId);
    if (!entry) continue;
    if (entry.cardio ? !(entry.cardio.done && entry.cardio.min > 0) : workingSets(entry).length === 0) continue;
    out.push({ session, entry });
  }
  return out.sort((a, b) => (a.session.date < b.session.date ? 1 : -1));
}

// Double progression: work up to the top of the rep range on every set, then add weight.
export function suggest(ex, lastEntry, setCount) {
  const n = Math.max(1, setCount);
  const last = workingSets(lastEntry);
  if (!last.length) {
    return { kind: 'new', w: null, reps: Array(n).fill(ex.repMin), text: `First time. Pick a weight you can do for ${ex.repMin}–${ex.repMax} reps with 1–3 reps left.` };
  }
  const top = Math.max(...last.map((s) => s.w));
  const atTop = last.filter((s) => s.w === top);
  if (atTop.length >= n && atTop.every((s) => s.r >= ex.repMax)) {
    return { kind: 'add', w: round(top + ex.inc, 0.25), reps: Array(n).fill(ex.repMin), text: `You hit ${ex.repMax} on every set. Add ${ex.inc}.` };
  }
  const reps = Array.from({ length: n }, (_, i) => Math.min(ex.repMax, (atTop[i]?.r ?? atTop[atTop.length - 1].r) + 1));
  return { kind: 'reps', w: top, reps, text: `Same weight. Add a rep to each set until all hit ${ex.repMax}.` };
}

// Cardio progression: one more minute, or the same time over more distance.
export function suggestCardio(lastEntry) {
  const c = lastEntry?.cardio;
  if (!c?.min) return { kind: 'new', text: 'First time. Log time, and distance if the machine shows it.' };
  return c.dist
    ? { kind: 'more', min: c.min + 1, dist: c.dist, text: `Beat ${c.min} min / ${c.dist}: go 1 min longer or cover more distance.` }
    : { kind: 'more', min: c.min + 1, text: `Beat ${c.min} min: go 1 min longer or harder.` };
}

// Compare a session's entry with the previous one for the same exercise.
export function compare(entry, prevEntry) {
  if (!prevEntry) return 'first';
  if (entry.cardio) {
    const a = entry.cardio, b = prevEntry.cardio || {};
    const am = a.min || 0, bm = b.min || 0, ad = a.dist || 0, bd = b.dist || 0;
    if (am > bm || ad > bd) return 'up';
    return am < bm || ad < bd ? 'down' : 'same';
  }
  const a = bestE1rm(entry), b = bestE1rm(prevEntry);
  const va = volume(entry), vb = volume(prevEntry);
  if (a > b + 0.0005 || (a >= b - 0.0005 && va > vb)) return 'up';
  if (a < b - 0.0005 && va <= vb) return 'down';
  return 'same';
}

// Sets in this session that beat every earlier session's best estimate or heaviest weight.
export function findPRs(sessions, session) {
  const prs = [];
  for (const entry of session.entries) {
    if (entry.cardio) continue;
    const prior = exerciseHistory(sessions, entry.exId, { before: session.date });
    if (!prior.length) continue;
    const priorBest = Math.max(...prior.map((h) => bestE1rm(h.entry)));
    const priorHeavy = Math.max(...prior.flatMap((h) => workingSets(h.entry).map((s) => s.w)));
    const sets = workingSets(entry);
    const best = sets.reduce((m, s) => (score(s) > score(m) ? s : m), sets[0]);
    if (!best) continue;
    const heavy = Math.max(...sets.map((s) => s.w));
    if (heavy > priorHeavy) prs.push({ exId: entry.exId, type: 'weight', set: best, value: heavy });
    else if (score(best) > priorBest + 0.0005) prs.push({ exId: entry.exId, type: best.w > 0 ? 'e1rm' : 'reps', set: best, value: best.w > 0 ? e1rm(best.w, best.r) : best.r });
  }
  return prs;
}

// Progressing, holding or stalled, from the best estimate of each session (newest first).
export function trend(history) {
  const vals = history.map((h) => bestE1rm(h.entry));
  if (vals.length < 2) return 'new';
  const recent = vals.slice(0, 3), before = vals.slice(3);
  if (vals.length >= 4 && Math.max(...recent) <= Math.max(...before) + 0.0005) return 'stalled';
  return vals[0] > vals[1] + 0.0005 ? 'up' : 'holding';
}

// Monday of the week containing `d`, as a local YYYY-MM-DD key.
export function weekStart(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return localDate(x);
}

export const localDate = (d) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};

// Completed working sets per muscle, plus cardio minutes, for the week starting `start`.
export function weekStats(sessions, exById, start) {
  const sets = Object.fromEntries(MUSCLES.map((m) => [m, 0]));
  let cardioMin = 0, count = 0, vol = 0, setCount = 0;
  for (const s of sessions) {
    if (weekStart(s.date) !== start) continue;
    count++;
    for (const e of s.entries) {
      const ex = exById[e.exId];
      if (!ex) continue;
      if (e.cardio) { if (e.cardio.done) cardioMin += Number(e.cardio.min) || 0; continue; }
      const n = workingSets(e).length;
      setCount += n;
      if (ex.muscle in sets) sets[ex.muscle] += n;
      vol += volume(e);
    }
  }
  return { sets, setCount, cardioMin, count, volume: vol };
}

// Daily weigh-ins smoothed with a trailing 7-day average.
export function bodyTrend(entries) {
  const sorted = [...entries].sort((a, b) => (a.date < b.date ? -1 : 1));
  return sorted.map((e) => {
    const from = new Date(e.date); from.setDate(from.getDate() - 6);
    const win = sorted.filter((x) => x.date <= e.date && x.date >= localDate(from));
    return { ...e, avg: win.reduce((t, x) => t + x.w, 0) / win.length };
  });
}
