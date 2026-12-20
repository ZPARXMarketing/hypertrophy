// The Plan tab's exercise browser and plan builder. Pure: no DOM, no storage.
// Tested in test/browse.test.js.

// ---------- filters ----------
// f: { q, muscles: [region ids], equip: [equipment ids] | null (any), level: 0-3 (0 = any), type: '' (any) }
export const NO_FILTER = { q: '', muscles: [], equip: null, level: 0, type: '' };

export function filterLib(lib, f = NO_FILTER) {
  const q = (f.q || '').trim().toLowerCase();
  const eq = f.equip ? new Set(f.equip) : null;
  return lib.filter((x) => (!q || x.n.toLowerCase().includes(q))
    && (!f.muscles?.length || f.muscles.some((r) => x.p.includes(r)))
    && (!eq || eq.has(x.e))
    && (!f.level || x.l === f.level)
    && (!f.type || x.c === f.type));
}

// How many filters are set (search text not counted). Equipment counts only when narrowed by hand.
export const filterCount = (f, mine = true) => (f.muscles?.length || 0) + (mine ? 0 : f.equip ? 1 : 0) + (f.level ? 1 : 0) + (f.type ? 1 : 0);

// Other moves for the same main muscle the equipment allows, closest level first.
export function similar(lib, x, allowed, n = 6) {
  const ok = allowed ? new Set(allowed) : null;
  return lib.filter((y) => y.id !== x.id && y.p[0] === x.p[0] && (!ok || ok.has(y.e)))
    .sort((a, b) => Math.abs(a.l - x.l) - Math.abs(b.l - x.l) || (b.img ? 1 : 0) - (a.img ? 1 : 0) || a.n.localeCompare(b.n))
    .slice(0, n);
}

// A few distinct exercises of a ready-made plan for its cover, taken from each session in turn
// so the cover shows the whole plan, not only day one.
export function coverRefs(plan, n = 4) {
  const out = [], longest = Math.max(0, ...plan.sessions.map((s) => s.items.length));
  for (let i = 0; i < longest && out.length < n; i++) {
    for (const ses of plan.sessions) {
      const ref = ses.items[i]?.ref;
      if (ref && !out.includes(ref) && out.length < n) out.push(ref);
    }
  }
  return out;
}

// ---------- the plan you're building ----------
const LETTERS = 'ABCDEFG';
export const workoutName = (i) => `Workout ${LETTERS[i] || i + 1}`;
export const newDraft = () => ({ name: 'My plan', cur: 0, workouts: [{ name: workoutName(0), items: [] }] });

export const inWorkout = (d, libId, w = d.cur) => !!d.workouts[w]?.items.some((it) => it.id === libId);
export const draftSize = (d) => d.workouts.reduce((t, w) => t + w.items.length, 0);

// Add to the current workout, or take it out again if it's already there.
export function toggleItem(d, libId, sets = 3) {
  const w = d.workouts[d.cur];
  const i = w.items.findIndex((it) => it.id === libId);
  if (i >= 0) { w.items.splice(i, 1); return false; }
  w.items.push({ id: libId, sets: clampSets(sets) });
  return true;
}
export const clampSets = (n) => Math.max(1, Math.min(10, Math.round(n) || 1));
export function stepSets(d, w, i, by) { const it = d.workouts[w]?.items[i]; if (it) it.sets = clampSets(it.sets + by); }
export function moveItem(d, w, i, by) {
  const items = d.workouts[w]?.items, j = i + by;
  if (!items || j < 0 || j >= items.length) return;
  [items[i], items[j]] = [items[j], items[i]];
}
export function removeItem(d, w, i) { d.workouts[w]?.items.splice(i, 1); }
export function addWorkout(d) {
  if (d.workouts.length >= LETTERS.length) return false;
  d.workouts.push({ name: workoutName(d.workouts.length), items: [] });
  d.cur = d.workouts.length - 1;
  return true;
}
// Removing one renames the rest so they stay A, B, C…
export function removeWorkout(d, w) {
  if (d.workouts.length <= 1) return;
  d.workouts.splice(w, 1);
  d.workouts.forEach((x, i) => { if (/^Workout [A-G]$/.test(x.name)) x.name = workoutName(i); });
  d.cur = Math.min(d.cur, d.workouts.length - 1);
}
// Workouts with at least one exercise, in order.
export const filledWorkouts = (d) => d.workouts.filter((w) => w.items.length);

// A logged workout as a one-workout draft, so it can be reviewed, added to and scheduled.
// pick(entry) returns { id, exId?, sets } for an entry worth keeping, or null to skip it.
export function draftFromSession(name, entries, pick) {
  const items = [];
  for (const e of entries) {
    const it = pick(e);
    if (it && !items.some((x) => x.id === it.id)) items.push({ ...it, sets: clampSets(it.sets) });
  }
  return { name, cur: 0, workouts: [{ name: workoutName(0), items }] };
}
