// Training plans, the long-term schedule, intensity and bonus sets. Pure: no DOM, no storage.
// Tested in test/plan.test.js.
import { localDate } from './logic.js';
import { hitsOf } from './body.js';

// ---------- intensity ----------
export const INTENSITY = {
  light: { name: 'Light', sets: 2, delta: -1, rir: 3, tip: 'Stop each set with about 3 reps left.' },
  moderate: { name: 'Moderate', sets: 3, delta: 0, rir: 2, tip: 'Stop each set with about 2 reps left.' },
  hard: { name: 'Hard', sets: 4, delta: 1, rir: 1, tip: 'Push each set to about 1 rep short of failure.' },
};
export const setsFor = (base, level = 'moderate') => Math.max(1, Math.min(8, base + (INTENSITY[level] || INTENSITY.moderate).delta));

export const GOALS = {
  muscle: { name: 'Build muscle', intensity: 'moderate', tip: 'Moderate weights, every muscle about twice a week.' },
  strength: { name: 'Get stronger', intensity: 'hard', tip: 'Heavier sets near the bottom of each rep range; rest longer.' },
  fitness: { name: 'General fitness', intensity: 'light', tip: 'Consistent, lighter sessions that hit the whole body.' },
};

// ---------- ready-made plans ----------
// An item is [exercise ref, base sets]. Refs are starter ids (data.js) or library ids (library.json / EXTRAS).
const S = (name, items) => ({ name, items: items.map(([ref, sets]) => ({ ref, sets })), focus: [] });
export const PLANS = [
  {
    id: 'gym-fb3', name: 'Full body, 3 days', equip: 'gym', days: [1, 3, 5],
    blurb: 'Every muscle three times a week. A good start in a full gym.',
    sessions: [
      S('Full body A', [['squat', 3], ['bench', 3], ['cable-row', 3], ['lateral', 2], ['leg-curl', 2], ['calf', 2]]),
      S('Full body B', [['rdl', 3], ['ohp', 3], ['pulldown', 3], ['leg-press', 2], ['incline-curl', 2], ['pushdown', 2]]),
      S('Full body C', [['split-squat', 3], ['incline-db', 3], ['cs-row', 3], ['hip-thrust', 2], ['face-pull', 2], ['cable-crunch', 2]]),
    ],
  },
  {
    id: 'gym-ul4', name: 'Upper / lower, 4 days', equip: 'gym', days: [1, 2, 4, 5],
    blurb: 'More sets per muscle, each muscle twice a week.',
    sessions: [
      S('Upper A', [['bench', 3], ['row', 3], ['ohp', 3], ['pulldown', 3], ['lateral', 3], ['pushdown', 2], ['curl', 2]]),
      S('Lower A', [['squat', 3], ['rdl', 3], ['leg-press', 3], ['leg-curl', 3], ['calf', 3], ['cable-crunch', 2]]),
      S('Upper B', [['incline-db', 3], ['cs-row', 3], ['db-press', 3], ['pullup', 3], ['cable-fly', 2], ['face-pull', 2], ['hammer', 2], ['oh-ext', 2]]),
      S('Lower B', [['split-squat', 3], ['hip-thrust', 3], ['leg-ext', 3], ['seated-curl', 3], ['seated-calf', 3], ['leg-raise', 2]]),
    ],
  },
  {
    id: 'bw-fb3', name: 'No-equipment full body, 3 days', equip: 'none', days: [1, 3, 5],
    blurb: 'Bodyweight only, at home or anywhere. Needs a sturdy table and a doorway.',
    sessions: [
      S('Full body A', [['Bodyweight_Squat', 3], ['Pushups', 3], ['x-table-row', 3], ['x-pike-push', 2], ['Butt_Lift_Bridge', 3], ['x-calf-raise', 2]]),
      S('Full body B', [['Bodyweight_Walking_Lunge', 3], ['Incline_Push-Up', 3], ['x-door-row', 3], ['x-superman', 2], ['x-towel-curl', 2], ['Reverse_Crunch', 2]]),
      S('Full body C', [['x-sumo-squat', 3], ['Decline_Push-Up', 3], ['x-table-row', 3], ['Single_Leg_Glute_Bridge', 3], ['Bench_Dips', 2], ['x-single-calf', 2]]),
    ],
  },
  {
    id: 'bw-ul4', name: 'No-equipment upper / lower, 4 days', equip: 'none', days: [1, 2, 4, 5],
    blurb: 'Bodyweight only, more work per muscle.',
    sessions: [
      S('Upper A', [['Pushups', 3], ['x-table-row', 3], ['x-pike-push', 3], ['x-door-row', 2], ['Bench_Dips', 2], ['x-towel-curl', 2]]),
      S('Lower A', [['Bodyweight_Squat', 3], ['Butt_Lift_Bridge', 3], ['Bodyweight_Walking_Lunge', 3], ['x-calf-raise', 3], ['Crunches', 2]]),
      S('Upper B', [['Decline_Push-Up', 3], ['x-door-row', 3], ['x-ytw', 3], ['Incline_Push-Up', 2], ['x-towel-curl', 2], ['x-towel-wring', 2]]),
      S('Lower B', [['x-sumo-squat', 3], ['Single_Leg_Glute_Bridge', 3], ['x-copenhagen', 2], ['x-single-calf', 3], ['x-superman', 2], ['Reverse_Crunch', 2]]),
    ],
  },
];
export const PLAN = Object.fromEntries(PLANS.map((p) => [p.id, p]));

// ---------- workout groups ----------
// A group is a named set of saved sessions that can be scheduled as one plan.
// Ready-made groups are added to your saved sessions first, so every workout can be edited.
export const GROUPS = [
  {
    id: 'floor-fb3', name: 'Floor only full body', days: [1, 3, 5],
    blurb: 'Three workouts, nothing but the floor. Together they hit every muscle except biceps and lats, which need something to pull on.',
    sessions: [
      S('Floor A', [['Bodyweight_Squat', 3], ['Pushups', 3], ['x-pike-push', 3], ['Butt_Lift_Bridge', 3], ['x-superman', 2], ['Dead_Bug', 2]]),
      S('Floor B', [['Bodyweight_Walking_Lunge', 3], ['Push-Up_Wide', 3], ['x-ytw', 3], ['Single_Leg_Glute_Bridge', 3], ['x-single-calf', 3], ['Reverse_Crunch', 2]]),
      S('Floor C', [['x-sumo-squat', 3], ['Push-Ups_-_Close_Triceps_Position', 3], ['Glute_Kickback', 3], ['x-superman', 3], ['x-calf-raise', 2], ['Crunches', 2]]),
    ],
  },
];
export const GROUP = Object.fromEntries(GROUPS.map((g) => [g.id, g]));

// The group's sessions, in order, that still exist.
export const groupRoutines = (group, routines) => group.routineIds.map((id) => routines.find((r) => r.id === id)).filter(Boolean);

// A group as a plan: its sessions rotate across the chosen days for `weeks` weeks.
export function groupPlan(group, routines, { id, start, days, weeks }) {
  return {
    id, templateId: null, groupId: group.id, name: group.name, goal: 'muscle', start, weeks, days: [...days],
    sessions: groupRoutines(group, routines).map((r) => ({ name: r.name, routineId: r.id, focus: [], items: r.items.map((it) => ({ ref: it.exId, sets: it.sets })) })),
  };
}

// ---------- your own plan: muscle groups per session, exercises chosen as you go ----------
const F = (name, focus) => ({ name, focus, items: [] });
export const SPLITS = {
  full: { name: 'Full body', blurb: 'Every session hits the whole body.', sessions: [
    F('Full body A', ['quads', 'chest', 'lats', 'shoulders', 'biceps', 'calves']),
    F('Full body B', ['hamstrings', 'glutes', 'chest', 'traps', 'triceps', 'abs']),
  ] },
  ul: { name: 'Upper / lower', blurb: 'Alternate upper-body and leg days.', sessions: [
    F('Upper', ['chest', 'lats', 'shoulders', 'traps', 'biceps', 'triceps']),
    F('Lower', ['quads', 'hamstrings', 'glutes', 'calves', 'abs']),
  ] },
  ppl: { name: 'Push / pull / legs', blurb: 'Pushing muscles, pulling muscles, then legs.', sessions: [
    F('Push', ['chest', 'chest', 'shoulders', 'shoulders', 'triceps']),
    F('Pull', ['lats', 'lats', 'traps', 'biceps', 'forearms']),
    F('Legs', ['quads', 'hamstrings', 'glutes', 'calves', 'abs']),
  ] },
};
// Sensible training days for a number of days per week (0 = Sunday).
export const DEFAULT_DAYS = { 2: [1, 4], 3: [1, 3, 5], 4: [1, 2, 4, 5], 5: [1, 2, 3, 5, 6], 6: [1, 2, 3, 4, 5, 6] };
export const splitFor = (daysPerWeek) => (daysPerWeek <= 3 ? 'full' : daysPerWeek === 4 ? 'ul' : 'ppl');

// Muscle groups a session works: its own focus, or the main targets of its exercises.
export function focusOf(session, exOf) {
  if (session.focus?.length) return [...new Set(session.focus)];
  const out = [];
  for (const it of session.items) for (const r of hitsOf(exOf(it.ref)).p) if (!out.includes(r)) out.push(r);
  return out;
}

// ---------- schedule ----------
const addDays = (key, n) => { const d = new Date(`${key}T12:00`); d.setDate(d.getDate() + n); return localDate(d); };
const dow = (key) => new Date(`${key}T12:00`).getDay();

// Sessions left to do, in order: the rest of the current pass through the plan, then it repeats.
// Doing a session out of order (because it was fresher) doesn't skip the one it replaced.
export function rotation(doneIdxs, n) {
  const seen = new Set();
  for (const i of doneIdxs) {
    const idx = i ?? [...Array(n).keys()].find((k) => !seen.has(k));
    seen.add(idx);
    if (seen.size >= n) seen.clear();
  }
  const rest = [...Array(n).keys()].filter((k) => !seen.has(k));
  return (k) => (k < rest.length ? rest[k] : (k - rest.length) % n);
}

// Every training day from start for `weeks` weeks. Sessions follow the rotation;
// a missed day doesn't skip a session.
export function schedule(plan, finished, today) {
  const days = [];
  const end = addDays(plan.start, plan.weeks * 7);
  const doneDates = new Map(finished.map((f) => [localDate(f.date), f]));
  const nth = rotation(finished.map((f) => f.idx), plan.sessions.length);
  let k = 0;
  // Past training days: done (with what was done) or missed. Today onwards: upcoming rotation.
  for (let d = plan.start; d < end; d = addDays(d, 1)) {
    const done = doneDates.get(d);
    if (!plan.days.includes(dow(d)) && !done) continue;
    if (done) days.push({ date: d, session: done.idx, state: 'done' });
    else if (d < today) days.push({ date: d, session: null, state: 'missed' });
    else days.push({ date: d, session: nth(k++), state: d === today ? 'today' : 'planned' });
  }
  return days;
}

// ---------- recovery-aware choice ----------
export const HOT = 0.6;
// Is the planned option's main work still recovering? If so, the freshest other option.
// options: [{ focus: [regions] }]. Returns { hot: [regions], alt: index | null }.
export function freshest(options, planned, heat) {
  const hotOf = (o) => (o?.focus || []).filter((r) => (heat[r]?.heat ?? 0) >= HOT);
  const avg = (o) => (o.focus.length ? o.focus.reduce((t, r) => t + (heat[r]?.heat ?? 0), 0) / o.focus.length : 1);
  const hot = hotOf(options[planned]);
  if (!hot.length) return { hot, alt: null };
  let alt = null;
  options.forEach((o, i) => {
    if (i === planned || !o.focus?.length || hotOf(o).length) return;
    if (alt == null || avg(o) < avg(options[alt])) alt = i;
  });
  return { hot, alt };
}

// ---------- bonus sets ----------
// After the planned work: the day's main muscles that aren't red yet, each with the exercise to repeat.
export function bonusSets(entries, exById, heat, limit = 3) {
  const seen = new Set(), out = [];
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i], ex = exById[e.exId];
    if (!ex || e.cardio || !e.sets?.some((s) => s.done)) continue;
    for (const r of hitsOf(ex).p) {
      if (seen.has(r)) continue;
      seen.add(r);
      if ((heat[r]?.heat ?? 0) < 0.95) out.push({ region: r, entryId: e.id, exId: e.exId, heat: heat[r]?.heat ?? 0 });
    }
  }
  return out.sort((a, b) => a.heat - b.heat).slice(0, limit);
}
