// Pure training logic: no DOM, no storage. Tested in test/logic.test.js.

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

// Average reps in reserve over sets that logged it, or null when none did.
export function avgRir(sets) {
  const xs = sets.filter((s) => s.rir != null && s.rir !== '');
  return xs.length ? xs.reduce((t, s) => t + Number(s.rir), 0) / xs.length : null;
}

const step = (ex) => (ex.inc >= 5 ? 5 : ex.inc > 0 ? ex.inc : 2.5);

// Double progression: work up to the top of the rep range on every set, then add weight.
// Effort tunes the step: easy sets (3+ reps left) move faster, all-out sets (0 left) hold.
// A long layoff or a stall eases the weight back first. opts: { daysOff, stalled }.
export function suggest(ex, lastEntry, setCount, { daysOff = 0, stalled = false } = {}) {
  const n = Math.max(1, setCount);
  const last = workingSets(lastEntry);
  if (!last.length) {
    return { kind: 'new', w: null, reps: Array(n).fill(ex.repMin), text: `First time. Pick a weight you can do for ${ex.repMin}–${ex.repMax} reps with 1–3 reps left.` };
  }
  const top = Math.max(...last.map((s) => s.w));
  const atTop = last.filter((s) => s.w === top);
  const repsAt = (i) => atTop[i]?.r ?? atTop[atTop.length - 1].r;
  // Back off: weighted lifts drop the weight, bodyweight lifts drop reps.
  const ease = (pct, kind, text) => {
    if (top > 0) return { kind, w: Math.max(0, round(top * pct, step(ex))), reps: Array.from({ length: n }, (_, i) => Math.min(ex.repMax, repsAt(i))), text };
    return { kind, w: 0, reps: Array.from({ length: n }, (_, i) => Math.max(ex.repMin, Math.round(repsAt(i) * pct))), text };
  };
  if (daysOff >= 14) {
    const pct = daysOff >= 28 ? 0.8 : 0.9;
    return ease(pct, 'layoff', `Back after ${daysOff} days. Start ${Math.round((1 - pct) * 100)}% lighter and build up again.`);
  }
  if (stalled) return ease(0.9, 'deload', 'Stalled 3 sessions. Lighter today (about 10% off), then build back past your best.');
  const rir = avgRir(atTop);
  if (atTop.length >= n && atTop.every((s) => s.r >= ex.repMax)) {
    const big = rir != null && rir >= 4;
    const inc = big ? ex.inc * 2 : ex.inc;
    return { kind: 'add', w: round(top + inc, 0.25), reps: Array(n).fill(ex.repMin), text: big ? `Every set hit ${ex.repMax} with reps to spare. Add ${inc}.` : `You hit ${ex.repMax} on every set. Add ${ex.inc}.` };
  }
  if (rir != null && rir < 0.5) {
    const reps = Array.from({ length: n }, (_, i) => Math.min(ex.repMax, repsAt(i)));
    return { kind: 'hold', w: top, reps, text: 'Last time was all-out. Match it cleanly before adding reps.' };
  }
  const plus = rir != null && rir >= 3 ? 2 : 1;
  const reps = Array.from({ length: n }, (_, i) => Math.min(ex.repMax, repsAt(i) + plus));
  return { kind: 'reps', w: top, reps, text: plus > 1 ? `That was easy. Same weight, 2 more reps a set, up to ${ex.repMax}.` : `Same weight. Add a rep to each set until all hit ${ex.repMax}.` };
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

// Workouts, working sets, volume and cardio minutes for the week starting `start`.
// Sets per muscle use the body-map regions instead: regionSets in body.js.
export function weekStats(sessions, exById, start) {
  let cardioMin = 0, count = 0, vol = 0, setCount = 0;
  for (const s of sessions) {
    if (weekStart(s.date) !== start) continue;
    count++;
    for (const e of s.entries) {
      const ex = exById[e.exId];
      if (!ex) continue;
      if (e.cardio) { if (e.cardio.done) cardioMin += Number(e.cardio.min) || 0; continue; }
      setCount += workingSets(e).length;
      vol += volume(e);
    }
  }
  return { setCount, cardioMin, count, volume: vol };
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

// Whole days between two dates (local calendar days).
export const daysBetween = (a, b) => Math.round((new Date(localDate(b) + 'T12:00') - new Date(localDate(a) + 'T12:00')) / 86400000);

// Stalled and not already eased off in the last 3 sessions: time for a lighter day.
export const needsDeload = (history) => trend(history) === 'stalled' && !history.slice(0, 3).some((h) => h.entry.deload);

// ---------- barbell helpers ----------
export const BAR = { lb: 45, kg: 20 };
const PLATES = { lb: [45, 35, 25, 10, 5, 2.5], kg: [25, 20, 15, 10, 5, 2.5, 1.25] };

// Plates per side to load `target` on a bar. `left` is what can't be made with the plates.
export function plates(target, unit = 'lb', bar = BAR[unit]) {
  let side = (target - bar) / 2;
  if (!(side > 0)) return { side: [], left: 0 };
  const out = [];
  for (const p of PLATES[unit]) while (side >= p - 1e-9) { out.push(p); side -= p; }
  return { side: out, left: Math.round(side * 2 * 100) / 100 };
}

// Warm-up ladder up to a working weight: empty bar, then about 50%, 70% and 85%.
export function warmups(work, unit = 'lb', bar = BAR[unit]) {
  if (!(work >= bar * 1.5)) return [];
  const st = unit === 'kg' ? 2.5 : 5;
  const out = [{ w: bar, r: 10 }];
  for (const [pct, r] of [[0.5, 5], [0.7, 3], [0.85, 1]]) {
    const w = round(work * pct, st);
    if (w > out[out.length - 1].w && w < work) out.push({ w, r });
  }
  return out;
}

// ---------- quick sets ----------
// "Do it now": log a set of any exercise without starting a workout. In a live workout the set goes
// into it. Otherwise it goes into a finished "Quick sets" session, so history, progress and the body
// map pick it up at once. Sets within QUICK_GAP of the last one join the same session; a later burst
// starts a new one, so the body map times each burst on its own.
export const QUICK_GAP = 2 * 3600e3;

export function addQuickSet(state, exId, item, { now = Date.now(), id, gap = QUICK_GAP } = {}) {
  const iso = new Date(now).toISOString();
  let session = state.active, created = false;
  if (!session) {
    session = state.sessions.filter((s) => s.quick && now - new Date(s.end || s.date).getTime() < gap && new Date(s.date).getTime() <= now)
      .sort((a, b) => (a.date < b.date ? 1 : -1))[0];
    if (!session) {
      session = { id: id(), name: 'Quick sets', quick: true, routineId: null, date: iso, end: iso, note: '', entries: [] };
      state.sessions.push(session); created = true;
    }
    session.end = iso;
  }
  const cardio = !!item.cardio;
  let entry = [...session.entries].reverse().find((e) => e.exId === exId && !e.slot && (cardio ? e.cardio && !e.cardio.done : !!e.sets));
  const newEntry = !entry;
  if (cardio) {
    if (!entry) { entry = { id: id(), exId, cardio: {} }; session.entries.push(entry); }
    entry.cardio = { hr: null, ...entry.cardio, ...item.cardio, done: true };
    return { session, entry, idx: -1, filled: false, created, newEntry };
  }
  if (!entry) { entry = { id: id(), exId, sets: [] }; session.entries.push(entry); }
  const set = { w: item.w, r: item.r, rir: item.rir ?? null, done: true, t: now };
  let idx = entry.sets.findIndex((s) => !s.done);
  const filled = idx >= 0;
  if (filled) Object.assign(entry.sets[idx], set);
  else idx = entry.sets.push(set) - 1;
  return { session, entry, idx, filled, created, newEntry };
}

// Take back the set addQuickSet just logged. Returns the id of a session it emptied and removed.
export function undoQuickSet(state, r) {
  const session = state.active?.id === r.session.id ? state.active : state.sessions.find((s) => s.id === r.session.id);
  const entry = session?.entries.find((e) => e.id === r.entry.id);
  if (!entry) return null;
  if (entry.cardio) entry.cardio.done = false;
  else if (r.filled) { const s = entry.sets[r.idx]; if (s) { s.done = false; delete s.t; } }
  else entry.sets.splice(r.idx, 1);
  if (r.newEntry && (entry.cardio || !entry.sets.length)) session.entries = session.entries.filter((e) => e !== entry);
  if (session.quick && !session.entries.length) { state.sessions = state.sessions.filter((s) => s !== session); return session.id; }
  return null;
}

// ---------- Rotation: work one exercise while another rests ----------
// Each exercise keeps its own rest clock (entry.restEnd, ms). After a set, the next pick is an exercise
// that is ready now, ideally for other muscles, so one group recovers while another works.
// At most `cap` exercises are on the go at once, so it rotates between a few machines, not the whole gym.
export const entryOpen = (e) => !e.slot && (e.cardio ? !e.cardio.done : e.sets.some((x) => !x.done));
const started = (e) => !e.cardio && e.sets.some((x) => x.done) && entryOpen(e);

// Returns { entry, wait } where wait is ms until it is ready (0 = go now), or null when every set is done.
export function nextUp(entries, { now = Date.now(), lastId = null, prim = () => [], cap = 3 } = {}) {
  const open = entries.filter(entryOpen);
  if (!open.length) return null;
  const last = entries.find((e) => e.id === lastId);
  const lastP = last ? prim(last) : [];
  const busy = open.filter(started).length;
  const pool = open.filter((e) => started(e) || e.id === lastId || busy < cap);
  const cands = pool.length ? pool : open;
  const wait = (e) => Math.max(0, (e.restEnd || 0) - now);
  // Muscles still recovering: the last exercise's most, then any other exercise that is resting.
  const restingP = open.filter((e) => e.id !== lastId && e.restEnd > now).flatMap(prim);
  const clash = (e) => (e.id === lastId ? 0 : (prim(e).some((r) => lastP.includes(r)) ? 2 : 0) + (prim(e).some((r) => restingP.includes(r)) ? 1 : 0));
  const order = (e) => entries.indexOf(e);
  const ready = cands.filter((e) => !wait(e));
  if (ready.length) {
    // Other muscles first, then exercises already under way (finish them), then the one that has waited longest.
    ready.sort((a, b) => clash(a) - clash(b) || started(b) - started(a) || (a.restEnd || 0) - (b.restEnd || 0) || order(a) - order(b));
    return { entry: ready[0], wait: 0 };
  }
  const soon = [...cands].sort((a, b) => wait(a) - wait(b) || order(a) - order(b))[0];
  return { entry: soon, wait: wait(soon) };
}
