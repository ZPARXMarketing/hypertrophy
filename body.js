// Muscle regions, recovery heat and equipment. Pure: no DOM, no storage. Tested in test/body.test.js.
import { workingSets } from './logic.js';

export const REGIONS = [
  { id: 'chest', name: 'Chest' },
  { id: 'shoulders', name: 'Shoulders' },
  { id: 'biceps', name: 'Biceps' },
  { id: 'triceps', name: 'Triceps' },
  { id: 'forearms', name: 'Forearms' },
  { id: 'abs', name: 'Abs' },
  { id: 'traps', name: 'Traps' },
  { id: 'lats', name: 'Lats' },
  { id: 'lowerback', name: 'Lower back' },
  { id: 'glutes', name: 'Glutes' },
  { id: 'quads', name: 'Quads' },
  { id: 'adductors', name: 'Inner thighs' },
  { id: 'hamstrings', name: 'Hamstrings' },
  { id: 'calves', name: 'Calves' },
  { id: 'neck', name: 'Neck' },
];
export const REGION = Object.fromEntries(REGIONS.map((r) => [r.id, r]));
// Most people don't train the neck directly, so it starts untracked (shown, but not counted).
export const UNTRACKED_BY_DEFAULT = ['neck'];

// Old single-muscle labels -> regions, for exercises saved before the body map existed.
const FROM_LABEL = {
  Chest: ['chest'], Back: ['lats', 'traps'], Shoulders: ['shoulders'], Biceps: ['biceps'], Triceps: ['triceps'],
  Quads: ['quads'], Hamstrings: ['hamstrings'], Glutes: ['glutes'], Calves: ['calves'], Abs: ['abs'],
};

// p: main target, s: helps, t: stabilises. Starter exercises (data.js ids).
const H = (p, s = [], t = []) => ({ p, s, t });
export const STARTER_HITS = {
  bench: H(['chest'], ['triceps', 'shoulders']),
  'incline-db': H(['chest'], ['shoulders', 'triceps']),
  'cable-fly': H(['chest'], ['shoulders']),
  dip: H(['chest', 'triceps'], ['shoulders']),
  row: H(['lats', 'traps'], ['biceps', 'lowerback'], ['forearms']),
  pulldown: H(['lats'], ['biceps', 'traps'], ['forearms']),
  pullup: H(['lats'], ['biceps', 'traps'], ['forearms', 'abs']),
  'cs-row': H(['traps', 'lats'], ['biceps'], ['forearms']),
  'cable-row': H(['lats', 'traps'], ['biceps'], ['forearms']),
  ohp: H(['shoulders'], ['triceps', 'traps'], ['abs']),
  'db-press': H(['shoulders'], ['triceps'], ['traps']),
  lateral: H(['shoulders'], [], ['traps']),
  'face-pull': H(['shoulders', 'traps']),
  curl: H(['biceps'], ['forearms']),
  hammer: H(['biceps', 'forearms']),
  'incline-curl': H(['biceps'], [], ['forearms']),
  pushdown: H(['triceps']),
  'oh-ext': H(['triceps']),
  skull: H(['triceps']),
  squat: H(['quads', 'glutes'], ['adductors', 'hamstrings', 'lowerback'], ['abs', 'calves']),
  'leg-press': H(['quads'], ['glutes', 'adductors']),
  hack: H(['quads'], ['glutes'], ['adductors']),
  'split-squat': H(['quads', 'glutes'], ['adductors', 'hamstrings']),
  'leg-ext': H(['quads']),
  rdl: H(['hamstrings', 'glutes'], ['lowerback'], ['forearms', 'traps']),
  'leg-curl': H(['hamstrings'], [], ['calves']),
  'seated-curl': H(['hamstrings'], [], ['calves']),
  deadlift: H(['hamstrings', 'glutes', 'lowerback'], ['traps', 'quads', 'forearms'], ['lats']),
  'hip-thrust': H(['glutes'], ['hamstrings']),
  calf: H(['calves']),
  'seated-calf': H(['calves']),
  'cable-crunch': H(['abs']),
  'leg-raise': H(['abs'], [], ['forearms']),
};

// Starter exercise -> photo-library entry, so the starters get photos and steps too.
export const STARTER_LIB = {
  bench: 'Barbell_Bench_Press_-_Medium_Grip', 'incline-db': 'Incline_Dumbbell_Press', 'cable-fly': 'Cable_Crossover',
  dip: 'Dips_-_Chest_Version', row: 'Bent_Over_Barbell_Row', pulldown: 'Wide-Grip_Lat_Pulldown', pullup: 'Pullups',
  'cs-row': 'Lying_T-Bar_Row', 'cable-row': 'Seated_Cable_Rows', ohp: 'Standing_Military_Press',
  'db-press': 'Seated_Dumbbell_Press', lateral: 'Side_Lateral_Raise', 'face-pull': 'Face_Pull', curl: 'Barbell_Curl',
  hammer: 'Hammer_Curls', 'incline-curl': 'Incline_Dumbbell_Curl', pushdown: 'Triceps_Pushdown',
  'oh-ext': 'Cable_Rope_Overhead_Triceps_Extension', skull: 'EZ-Bar_Skullcrusher', squat: 'Barbell_Squat',
  'leg-press': 'Leg_Press', hack: 'Hack_Squat', 'split-squat': 'Split_Squat_with_Dumbbells', 'leg-ext': 'Leg_Extensions',
  rdl: 'Romanian_Deadlift', 'leg-curl': 'Lying_Leg_Curls', 'seated-curl': 'Seated_Leg_Curl', deadlift: 'Barbell_Deadlift',
  'hip-thrust': 'Barbell_Hip_Thrust', calf: 'Standing_Calf_Raises', 'seated-calf': 'Seated_Calf_Raise',
  'cable-crunch': 'Cable_Crunch', 'leg-raise': 'Hanging_Leg_Raise',
};

// What an exercise works. Exercises carry `hits`; older ones fall back to the starter map or their label.
export function hitsOf(ex) {
  if (!ex || ex.kind === 'cardio') return H([]);
  if (ex.hits?.p?.length) return { p: ex.hits.p, s: ex.hits.s || [], t: ex.hits.t || [] };
  return STARTER_HITS[ex.id] || H(FROM_LABEL[ex.muscle] || []);
}

// ---------- equipment ----------
export const EQUIPMENT = [
  { id: 'bw', name: 'Bodyweight', always: true },
  { id: 'bar', name: 'Pull-up or dip bar' },
  { id: 'band', name: 'Resistance bands' },
  { id: 'db', name: 'Dumbbells' },
  { id: 'kb', name: 'Kettlebells' },
  { id: 'bb', name: 'Barbell and EZ bar' },
  { id: 'cable', name: 'Cable machine' },
  { id: 'machine', name: 'Machines' },
  { id: 'ball', name: 'Medicine or exercise ball' },
  { id: 'other', name: 'Other gym gear' },
];
export const EQUIP_NAME = Object.fromEntries(EQUIPMENT.map((e) => [e.id, e.name]));
export const PRESETS = [
  { id: 'none', name: 'No equipment', equip: ['bw'] },
  { id: 'home', name: 'Home', equip: ['bw', 'bar', 'band', 'db'] },
  { id: 'gym', name: 'Full gym', equip: EQUIPMENT.map((e) => e.id) },
];
// The equipment switch at the top of the app. Full gym uses the gym list in Settings (everything by default).
export const MODES = [
  { id: 'none', label: 'None', name: 'No equipment', icon: '<path d="M12 2a2.2 2.2 0 1 1 0 4.4A2.2 2.2 0 0 1 12 2zM6 7.5h12l-.6 2H14.5l-.5 4.5 1.6 8h-2.2L12 15.8 10.6 22H8.4l1.6-8-.5-4.5H6.6z"/>' },
  { id: 'db', label: 'Dumbbells', name: 'Dumbbells only', icon: '<path d="M2 10h2v4H2zM20 10h2v4h-2zM4 7h3v10H4zM17 7h3v10h-3zM7 11h10v2H7z"/>' },
  { id: 'gym', label: 'Gym', name: 'Full gym', icon: '<path d="M3 3h2v17H3zM19 3h2v17h-2zM1 20h22v2H1zM5 7h14v2H5zM7 4h2v8H7zM15 4h2v8h-2z"/>' },
];
export const MODE = Object.fromEntries(MODES.map((m) => [m.id, m]));
export const modeOf = (id) => MODE[id] || MODE.gym;
// The equipment a mode allows. `gym` is the user's gym list (null = everything).
export function modeEquip(mode, gym) {
  if (mode === 'none') return ['bw'];
  if (mode === 'db') return ['bw', 'db'];
  return gym?.length ? gym : EQUIPMENT.map((e) => e.id);
}
// Settings from before the switch: an equipment list of bodyweight only meant "no equipment".
export function migrateEquip(settings) {
  if (settings.equipDefault) return settings;
  const none = settings.equip?.length === 1 && settings.equip[0] === 'bw';
  return { ...settings, equipDefault: none ? 'none' : 'gym', equip: none ? null : settings.equip };
}

export const equipLabel = (equip) => {
  const set = new Set(equip);
  const preset = PRESETS.find((p) => p.equip.length === set.size && p.equip.every((e) => set.has(e)));
  if (preset) return preset.name;
  const extra = EQUIPMENT.filter((e) => !e.always && set.has(e.id)).map((e) => e.name);
  return extra.length === 1 ? `Bodyweight, ${extra[0]}` : extra.length ? `Custom: ${extra.length + 1} items` : 'No equipment';
};

// Library exercises for one region that the equipment allows, main target first, easiest first.
export function exercisesFor(lib, region, equip) {
  const ok = new Set(['bw', ...equip]);
  const rank = (x) => (x.p.includes(region) ? 0 : 1) * 10 + x.l;
  return lib.filter((x) => ok.has(x.e) && (x.p.includes(region) || x.s.includes(region)))
    .sort((a, b) => rank(a) - rank(b) || a.n.localeCompare(b.n));
}

// ---------- recovery ----------
const ROLE = { p: 1, s: 0.5, t: 0.25 };
// Effective sets -> heat added: each main set adds a third, so 1 set is yellow, 2 orange, 3 red.
export const intensity = (sets) => Math.max(0, Math.min(1, sets / 3));

// Each finished entry, plus checked sets of the live workout, as { t, region, sets }.
export function workEvents(sessions, active, exById, now = Date.now()) {
  const out = [];
  const add = (session, live) => {
    const per = {};
    let t = 0;
    for (const e of session.entries || []) {
      if (e.cardio) continue;
      const ex = exById[e.exId];
      const done = workingSets(e);
      if (!ex || !done.length) continue;
      for (const s of done) t = Math.max(t, s.t || 0);
      const h = hitsOf(ex);
      for (const role of ['p', 's', 't']) for (const r of h[role]) per[r] = (per[r] || 0) + done.length * ROLE[role];
    }
    if (!t) t = live ? now : new Date(session.end || session.date).getTime();
    for (const [region, sets] of Object.entries(per)) out.push({ t, region, sets });
  };
  for (const s of sessions) add(s, false);
  if (active) add(active, true);
  return out.sort((a, b) => a.t - b.t);
}

// Heat per region at `now`: 1 = just worked to red, 0 = recovered. It falls in a straight line,
// so full heat takes the whole recovery window to clear and a light session clears sooner.
// `cool`: a time when every muscle was reset to ready (the "cool everything down" button). Work before it
// still counts as trained, but its heat is gone.
export function recovery(events, { now = Date.now(), hours = () => 72, cool = 0 } = {}) {
  const st = Object.fromEntries(REGIONS.map((r) => [r.id, { heat: 0, at: 0, last: 0, sessions: 0 }]));
  let cooled = !cool || cool > now;
  const coolAll = () => { for (const x of Object.values(st)) { x.heat = 0; x.at = x.at ? cool : 0; } cooled = true; };
  for (const ev of [...events].sort((a, b) => a.t - b.t)) {
    const x = st[ev.region];
    if (!x || ev.t > now) continue;
    if (!cooled && ev.t >= cool) coolAll();
    const W = hours(ev.region) * 3600e3;
    x.heat = Math.min(1, Math.max(0, x.heat - (ev.t - x.at) / W) + intensity(ev.sets));
    x.at = ev.t;
    // Only real work counts as "trained": a set's worth or more, not light stabilising.
    if (ev.sets >= 1) { x.last = ev.t; x.sessions++; }
  }
  if (!cooled) coolAll();
  const out = {};
  for (const r of REGIONS) {
    const x = st[r.id], W = hours(r.id) * 3600e3;
    const heat = x.at ? Math.max(0, x.heat - (now - x.at) / W) : 0;
    out[r.id] = { heat, left: heat * W, readyAt: now + heat * W, last: x.last || null, window: W };
  }
  return out;
}

// Ready and either never trained or idle for two full windows: time to hit it again.
export const isDue = (st, now = Date.now()) => st.heat === 0 && (!st.last || now - st.last > 2 * st.window);

export const statusOf = (st, now = Date.now()) => {
  if (st.heat >= 0.75) return 'Just worked';
  if (st.heat >= 0.4) return 'Recovering';
  if (st.heat > 0) return 'Almost ready';
  return isDue(st, now) ? (st.last ? 'Due' : 'Not trained yet') : 'Ready';
};

// Thermal ramp: blue (ready) -> cyan -> yellow -> orange -> red (just worked).
const STOPS = [[0, [47, 107, 255]], [0.12, [30, 200, 232]], [0.32, [255, 214, 10]], [0.62, [255, 138, 0]], [1, [255, 43, 43]]];
export function heatColor(h) {
  h = Math.max(0, Math.min(1, h));
  let i = 1;
  while (i < STOPS.length - 1 && h > STOPS[i][0]) i++;
  const [a, ca] = STOPS[i - 1], [b, cb] = STOPS[i];
  const k = (h - a) / (b - a || 1);
  return `#${ca.map((c, j) => Math.round(c + (cb[j] - c) * k).toString(16).padStart(2, '0')).join('')}`;
}
export const RAMP_CSS = `linear-gradient(90deg, ${STOPS.map(([p, c]) => `rgb(${c.join(' ')}) ${p * 100}%`).join(', ')})`;

// "2d 4h", "5h 12m", "43m", "Ready".
export function shortLeft(ms) {
  if (ms <= 0) return 'Ready';
  const m = Math.ceil(ms / 60000), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
  return d ? `${d}d ${h}h` : h ? `${h}h ${mm}m` : `${mm}m`;
}
// "1d 04:12:09" for the live countdown.
export function longLeft(ms) {
  if (ms <= 0) return 'Ready';
  const s = Math.ceil(ms / 1000), d = Math.floor(s / 86400);
  const hh = String(Math.floor((s % 86400) / 3600)).padStart(2, '0'), mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0'), ss = String(s % 60).padStart(2, '0');
  return `${d ? `${d}d ` : ''}${hh}:${mm}:${ss}`;
}

// Weekly sets per region: main target counts 1, helping counts half.
export function regionSets(sessions, exById, inWeek) {
  const out = Object.fromEntries(REGIONS.map((r) => [r.id, 0]));
  for (const s of sessions) {
    if (!inWeek(s.date)) continue;
    for (const e of s.entries) {
      if (e.cardio) continue;
      const n = workingSets(e).length, h = hitsOf(exById[e.exId]);
      for (const r of h.p) out[r] += n;
      for (const r of h.s) out[r] += n / 2;
    }
  }
  return out;
}

// No-equipment moves the photo library lacks, so every region has something with no gear.
// Their start and finish pictures are our own drawings (tools/draw-exercises.py, img/ex/<id>/).
// Ids start with x- so they never clash with library ids.
const X = (id, n, p, s, how) => ({ id, n, e: 'bw', p, s, l: 1, c: 'strength', img: 2, own: 1, how });
export const EXTRAS = [
  X('x-calf-raise', 'Bodyweight calf raise', ['calves'], [], [
    'Stand with the balls of your feet on a step, heels hanging off. Hold a wall or rail for balance.',
    'Rise as high as you can onto your toes and pause for a second at the top.',
    'Lower slowly until your heels drop below the step and you feel a stretch.',
  ]),
  X('x-single-calf', 'Single-leg calf raise', ['calves'], [], [
    'Stand on one foot on a step, heel hanging off, lightly holding a wall.',
    'Rise onto your toes as high as you can, pause, then lower under control into a full stretch.',
    'Finish all reps on one leg, then switch.',
  ]),
  X('x-towel-curl', 'Towel curl', ['biceps'], ['forearms'], [
    'Stand on the middle of a towel and hold one end in each hand, palms up, elbows at your sides.',
    'Curl up hard against the towel, pushing down with your foot to give the resistance you want.',
    'Lower slowly while still resisting. Keep your elbows pinned to your sides throughout.',
  ]),
  X('x-door-row', 'Doorframe row', ['lats', 'traps'], ['biceps', 'forearms'], [
    'Stand in an open doorway and grip both sides of the frame at chest height.',
    'Walk your feet forward and lean back with straight arms, body in one line.',
    'Pull your chest to the frame by driving your elbows back and squeezing your shoulder blades.',
    'Lower slowly. Walk your feet further forward to make it harder.',
  ]),
  X('x-table-row', 'Table row', ['lats', 'traps'], ['biceps'], [
    'Lie under a sturdy table and grip its edge with both hands, shoulder-width apart.',
    'Keep your body straight from heels to head, heels on the floor.',
    'Pull your chest up to the table edge, squeezing your shoulder blades together, then lower slowly.',
    'Check the table can take your weight before you start.',
  ]),
  X('x-superman', 'Superman', ['lowerback'], ['glutes', 'traps'], [
    'Lie face down with your arms stretched overhead.',
    'Lift your arms, chest and legs off the floor together, squeezing your glutes.',
    'Hold for a two-count at the top, then lower slowly.',
  ]),
  X('x-ytw', 'Prone Y-T-W raise', ['traps', 'shoulders'], ['lowerback'], [
    'Lie face down, forehead resting on a towel, arms on the floor.',
    'Raise your arms in a Y shape, thumbs up, and squeeze your shoulder blades. Lower.',
    'Repeat with arms straight out to the sides (T), then with elbows bent back (W).',
  ]),
  X('x-towel-wring', 'Towel wring', ['forearms'], [], [
    'Roll a towel into a tube and hold it in front of you with both hands, palms down.',
    'Twist your hands in opposite directions as hard as you can, as if wringing out water.',
    'Hold the squeeze, then twist the other way.',
  ]),
  X('x-copenhagen', 'Copenhagen side plank', ['adductors'], ['abs'], [
    'Lie on your side and put your top foot or knee on a chair or couch, bottom leg underneath.',
    'Prop up on your forearm and lift your hips so your body forms a straight line.',
    'Lift the bottom leg up to meet the bench, hold, then lower. Use the knee for an easier version.',
  ]),
  X('x-sumo-squat', 'Bodyweight sumo squat', ['quads', 'adductors'], ['glutes'], [
    'Stand with feet wide and toes turned out.',
    'Sit straight down between your heels, knees tracking over your toes, chest up.',
    'Drive back up and squeeze your inner thighs and glutes at the top.',
  ]),
  X('x-pike-push', 'Pike push-up', ['shoulders'], ['triceps'], [
    'Start in a push-up position and walk your feet in so your hips are high, body like an upside-down V.',
    'Bend your elbows and lower the top of your head toward the floor between your hands.',
    'Press back up. Raise your feet on a chair to make it harder.',
  ]),
];
