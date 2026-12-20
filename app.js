import { EXERCISES, ROUTINES } from './data.js';
import {
  e1rm, score, workingSets, bestE1rm, volume, exerciseHistory, suggest, suggestCardio,
  compare, findPRs, trend, weekStart, localDate, weekStats, bodyTrend, needsDeload, daysBetween, plates, warmups, BAR, round,
  addQuickSet, undoQuickSet, QUICK_GAP, nextUp,
} from './logic.js';
import {
  REGIONS, REGION, UNTRACKED_BY_DEFAULT, STARTER_LIB, hitsOf, EQUIPMENT, EQUIP_NAME, equipLabel, exercisesFor, MODES, modeOf, modeEquip, migrateEquip,
  workEvents, recovery, isDue, statusOf, heatColor, RAMP_CSS, shortLeft, longLeft, regionSets, EXTRAS,
} from './body.js';
import { FIGURE, nearestRegion } from './bodymap.js';
import { INTENSITY, setsFor, GOALS, PLANS, PLAN, SPLITS, DEFAULT_DAYS, splitFor, focusOf, schedule, bonusSets, GROUPS, GROUP, groupRoutines, groupPlan } from './plan.js';
import { merge, tombstone, api } from './sync.js';
import { NO_FILTER, filterLib, filterCount, similar, coverRefs, newDraft, inWorkout, draftSize, toggleItem, clampSets, stepSets, moveItem, removeItem, addWorkout, removeWorkout, filledWorkouts, draftFromSession } from './browse.js';
import { PROVIDERS, DEFAULT_PROVIDER, providerOf, MAX_DESC, candidates, request as aiRequest, replyText, parse as aiParse } from './ai.js';

// ---------- state ----------
const KEY = 'hypertrophy.v1';
const fresh = () => ({
  v: 1,
  exercises: structuredClone(EXERCISES),
  routines: structuredClone(ROUTINES),
  groups: [],
  sessions: [],
  body: [],
  active: null,
  plan: null,
  deleted: {},
  settings: { unit: 'lb', rest: 180, restOwn: false, gymAll: true, target: 10, rir: true, focus: true, rotate: true, restAlert: false, howTo: true, intensity: 'moderate', equip: null, equipDefault: 'gym', recoveryH: 72, regionH: {}, untracked: [...UNTRACKED_BY_DEFAULT] },
});

// Rest between sets used to default to 2 minutes; it is 3 now, unless you picked a time yourself.
function restDefault(st) {
  if (!st.restOwn && st.rest === 120) st.rest = 180;
  // Lists saved before the switch made "Full gym" show only a few machines: reset once, so Full gym means all of it.
  if (!st.gymAll) { st.equip = null; st.gymAll = true; }
  return st;
}
// One rest time for every exercise (Settings), unless you gave an exercise its own.
const restFor = (ex) => (ex?.restOwn && ex.rest > 0 ? ex.rest : S.settings.rest);
const restOpts = (cur) => [...new Set([60, 90, 120, 150, 180, 210, 240, 300, cur])].sort((a, b) => a - b);

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) { const d = JSON.parse(raw), f = fresh(); return { ...f, ...d, settings: restDefault(migrateEquip({ ...f.settings, ...d.settings })) }; }
  } catch { /* storage blocked or corrupt: start clean */ }
  return fresh();
}

let S = load();
let saveFailed = false;
function save({ sync = true } = {}) {
  try { localStorage.setItem(KEY, JSON.stringify(S)); saveFailed = false; }
  catch { if (!saveFailed) toast('Could not save. Storage is full or blocked; export a backup from Settings.'); saveFailed = true; }
  if (sync && acct.email) { acct.dirty = true; saveAcct(); queueSync(); }
}

// ---------- account and sync ----------
// Guests keep everything in this browser. Signing in uploads it to the account and keeps it in step.
const AKEY = 'hypertrophy.account';
const hadAcct = localStorage.getItem(AKEY) != null;
let acct = (() => { try { return { email: null, rev: 0, dirty: false, syncedAt: 0, welcomed: false, force: false, ...JSON.parse(localStorage.getItem(AKEY) || '{}') }; } catch { return { email: null, rev: 0, dirty: false, syncedAt: 0, welcomed: false, force: false }; } })();
// Existing users from before accounts skip the welcome screen.
if (!hadAcct && localStorage.getItem(KEY)) acct.welcomed = true;
function saveAcct() { try { localStorage.setItem(AKEY, JSON.stringify(acct)); } catch { /* storage blocked */ } }
let syncTimer, syncing = false, syncAgain = false;
const queueSync = () => { clearTimeout(syncTimer); syncTimer = setTimeout(syncNow, 2500); };

function signedOut() {
  acct.email = null; acct.rev = 0; acct.dirty = false; saveAcct();
  toast('You were signed out. Sign in again to keep syncing.'); render();
}

// Push local changes; if another device saved first, merge theirs in and push again.
async function syncNow() {
  if (!acct.email || !navigator.onLine) return;
  if (syncing) { syncAgain = true; return; }
  syncing = true;
  try {
    for (let i = 0; i < 3; i++) {
      const r = await api('data', { method: 'PUT', body: { rev: acct.rev, data: S, force: acct.force } });
      if (r.ok) { acct.rev = r.data.rev; acct.dirty = false; acct.force = false; acct.syncedAt = Date.now(); break; }
      if (r.status === 401) return signedOut();
      if (r.status !== 409) { if (r.data?.error) toast(r.data.error); break; }
      S = normalise(merge(S, r.data.data)); acct.rev = r.data.rev; save({ sync: false });
    }
  } catch { /* offline: try again later */ }
  finally { syncing = false; saveAcct(); if (syncAgain) { syncAgain = false; queueSync(); } }
}

// Fetch the account copy. Untouched here: take it as is. Changed here too: merge, then push.
async function pull() {
  if (!acct.email || !navigator.onLine || syncing) return;
  try {
    const r = await api('data');
    if (r.status === 401) return signedOut();
    if (!r.ok || r.data.rev === acct.rev) return acct.dirty && syncNow();
    if (r.data.data) S = normalise(acct.dirty ? merge(S, r.data.data) : r.data.data);
    acct.rev = r.data.rev; save({ sync: false }); saveAcct();
    if (acct.dirty) syncNow(); else acct.syncedAt = Date.now();
    if (!document.activeElement?.matches?.('input, textarea, select')) render();
  } catch { /* offline */ }
}
addEventListener('online', () => (acct.dirty ? syncNow() : pull()));

// Fill any fields an older copy of the data lacks.
function normalise(d) { const f = fresh(); return { ...f, ...d, settings: restDefault(migrateEquip({ ...f.settings, ...d.settings })) }; }

// Signed in: whatever this browser holds (guest data included) is merged into the account.
async function afterSignIn(email) {
  acct = { ...acct, email, rev: 0, dirty: true, welcomed: true, force: false }; aiServer = null;
  const r = await api('data').catch(() => null);
  if (r?.ok && r.data.data) { S = normalise(merge(S, r.data.data)); acct.rev = r.data.rev; }
  save({ sync: false }); saveAcct();
  await syncNow();
  ui.stack = ui.afterAuth === 'ai' ? [{ tab: 'body' }, { name: 'ai' }] : [{ tab: 'body' }]; ui.afterAuth = null; render(true);
  toast(r?.data?.data ? 'Signed in. Your data is synced.' : 'Account ready. Everything here is now saved to it.');
}
navigator.storage?.persist?.().catch(() => {});

const EQ_KEY = 'hypertrophy.eq';
const ui = { eq: (() => { try { return sessionStorage.getItem(EQ_KEY); } catch { return null; } })() || S.settings.equipDefault || 'gym', stack: [{ tab: 'body' }], logSeg: 'history', filter: '', confirm: null, prevHeat: null, libFilter: 'p', editHits: null, authMode: 'signup', fillSlot: null, draft: null };
const view = () => ui.stack[ui.stack.length - 1];
const go = (v) => { ui.stack.push(v); render(true); };
const back = () => { if (ui.stack.length > 1) ui.stack.pop(); render(true); };
const tab = (t) => { ui.stack = [{ tab: t }]; render(true); };

const exById = () => Object.fromEntries(S.exercises.map((e) => [e.id, e]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()));
const findSession = (id) => (S.active?.id === id ? S.active : S.sessions.find((s) => s.id === id));

// ---------- formatting ----------
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const num = (n) => (n == null || n === '' ? '' : String(Math.round(n * 100) / 100));
const unit = () => S.settings.unit;
const fmtDate = (d, opts = { weekday: 'short', month: 'short', day: 'numeric' }) => new Date(d).toLocaleDateString(undefined, opts);
const fmtTime = (d) => new Date(d).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const clock = (sec) => { sec = Math.max(0, Math.round(sec)); return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`; };
const mins = (ms) => { const m = Math.round(ms / 60000); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
const daysAgo = (d) => {
  const n = Math.round((new Date(localDate(Date.now())) - new Date(localDate(d))) / 86400000);
  return n === 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`;
};
const setText = (ex, s) => (ex?.bw ? (s.w > 0 ? `BW+${num(s.w)}×${s.r}` : `BW×${s.r}`) : `${num(s.w)}×${s.r}`);
const setsLine = (ex, entry) => workingSets(entry).map((s) => setText(ex, s)).join(', ');
const cardioLine = (c) => [c.min && `${num(c.min)} min`, c.dist && `${num(c.dist)} ${unit() === 'kg' ? 'km' : 'mi'}`, c.hr && `${num(c.hr)} bpm`].filter(Boolean).join(' · ');
const STATUS = {
  up: ['up', '↑', 'Up'], same: ['same', '→', 'Same'], down: ['down', '↓', 'Down'], first: ['first', '•', 'First time'],
  holding: ['same', '→', 'Holding'], stalled: ['warn', '⚠', 'Stalled'], new: ['first', '•', 'New'],
};
const chip = (k) => { const [cls, sym, word] = STATUS[k]; return `<span class="chip chip--${cls}"><span aria-hidden="true">${sym}</span> ${word}</span>`; };

// ---------- toast, confirm, rest timer ----------
let toastTimer;
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 3200);
}

function confirmSheet(title, body, yes, onYes, danger = false) {
  ui.confirm = onYes;
  const el = document.getElementById('sheet');
  el.innerHTML = `<div class="sheet__card" role="dialog" aria-modal="true" aria-labelledby="sheet-t">
    <h2 id="sheet-t" class="h-sec">${esc(title)}</h2><p class="muted">${esc(body)}</p>
    <div class="row-end"><button class="btn" data-a="sheet-no">Cancel</button>
    <button class="btn ${danger ? 'btn--danger' : 'btn--primary'}" data-a="sheet-yes">${esc(yes)}</button></div></div>`;
  el.hidden = false;
  el.querySelector('[data-a=sheet-yes]').focus();
}
const closeSheet = () => { const el = document.getElementById('sheet'); el.hidden = true; el.className = 'sheet'; ui.confirm = null; ui.when = null; };

let audio;
function beep() {
  try {
    audio ||= new AudioContext();
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = 880; g.gain.setValueAtTime(0.0001, audio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.3, audio.currentTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.5);
    o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + 0.5);
  } catch { /* no audio */ }
  navigator.vibrate?.([200, 100, 200]);
}
addEventListener('pointerdown', () => { try { audio ||= new AudioContext(); audio.resume(); } catch { /* no audio */ } }, { once: true });

// Rest timers: every logged set or cardio starts one for that exercise (3:00 by default).
// Work several exercises and each keeps its own timer; they stack in the bar above the tabs.
// Kept on this device only, outside the synced state.
const TKEY = 'hypertrophy.timers';
let timers = (() => { try { const t = JSON.parse(localStorage.getItem(TKEY)); return Array.isArray(t) ? t : []; } catch { return []; } })();
const saveTimers = () => { try { localStorage.setItem(TKEY, JSON.stringify(timers)); } catch { /* storage blocked */ } };

function startRest(sec, key, name = '') {
  if (!(sec > 0)) return;
  timers = timers.filter((t) => t.key !== key);
  timers.push({ key, name, end: Date.now() + sec * 1000, total: sec, beeped: false });
  saveTimers(); tick();
}
function stopRest(key) {
  const n = timers.length;
  timers = key == null ? [] : timers.filter((t) => t.key !== key);
  if (timers.length !== n) { saveTimers(); tick(); }
}
// A set or cardio was just logged: start that exercise's timer.
function logged(ex) { if (ex) startRest(restFor(ex), ex.id, ex.name); }

let restKeys = '';
function tick() {
  const bar = document.getElementById('rest');
  document.querySelectorAll('[data-elapsed]').forEach((el) => { el.textContent = clock((Date.now() - new Date(S.active?.date || Date.now())) / 1000); });
  // Each exercise's own rest clock (the queue and the focus card).
  document.querySelectorAll('[data-cd]').forEach((el) => {
    const left = (Number(el.dataset.cd) - Date.now()) / 1000;
    el.textContent = left > 0 ? clock(left) : 'Ready';
    el.closest('.q__i, .fx__wait')?.classList.toggle('is-ready', left <= 0);
  });
  const now = Date.now();
  let changed = false;
  for (const t of timers) {
    if (t.end <= now && !t.beeped) { t.beeped = changed = true; beep(); if (document.visibilityState === 'hidden') restNotify(t.name); }
  }
  const live = timers.filter((t) => now - t.end < 15000).sort((a, b) => a.end - b.end);
  if (live.length !== timers.length) changed = true;
  timers = live;
  if (changed) saveTimers();
  if (!timers.length) { bar.hidden = true; bar.replaceChildren(); restKeys = ''; document.body.classList.remove('has-rest'); return; }
  // Rebuild the rows only when the set of timers changes, so a tap on a button isn't lost mid-press.
  const keys = timers.map((t) => t.key).join('|');
  if (keys !== restKeys) {
    restKeys = keys;
    bar.innerHTML = timers.map((t) => `<div class="rest__row" data-key="${esc(t.key)}"><div class="rest__in">
      <span class="rest__label"></span><span class="rest__time num"></span>
      <span class="rest__btns"><button class="btn btn--sq" data-rest="-15" aria-label="15 seconds less">−15</button><button class="btn btn--sq" data-rest="15" aria-label="15 seconds more">+15</button><button class="btn" data-rest="skip">Skip</button></span>
      </div><span class="rest__bar"><span class="rest__fill"></span></span></div>`).join('');
  }
  bar.hidden = false; document.body.classList.add('has-rest');
  document.body.style.setProperty('--rest-n', timers.length);
  timers.forEach((t, i) => {
    const row = bar.children[i], left = (t.end - now) / 1000;
    row.classList.toggle('is-over', left <= 0);
    row.querySelector('.rest__time').textContent = left > 0 ? clock(left) : 'Go';
    row.querySelector('.rest__label').textContent = left > 0 ? (t.name ? `${t.name} rest` : 'Rest') : (t.name ? `${t.name} ready` : 'Rest over');
    row.querySelector('.rest__fill').style.width = `${Math.max(0, Math.min(100, (left / t.total) * 100))}%`;
  });
}
setInterval(tick, 500);

// Rest over while the app is in the background: a system notification, if allowed.
// Needs the page to still be running (Android, desktop). A locked iPhone pauses web apps.
async function restNotify(name = '') {
  if (!S.settings.restAlert || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    await reg?.showNotification(name ? `${name} ready` : 'Rest over', { body: 'Time for your next set.', tag: 'rest', renotify: true, vibrate: [200, 100, 200], icon: 'icons/icon-192.png' });
  } catch { /* notifications unavailable */ }
}
async function clearRestNotice() {
  try { (await (await navigator.serviceWorker?.getRegistration())?.getNotifications({ tag: 'rest' }))?.forEach((n) => n.close()); } catch { /* none */ }
}

let wakeLock;
async function keepAwake(on) {
  try {
    if (on && !wakeLock && document.visibilityState === 'visible') { wakeLock = await navigator.wakeLock?.request('screen'); wakeLock?.addEventListener('release', () => { wakeLock = null; }); }
    if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { wakeLock = null; }
}
document.addEventListener('visibilitychange', () => { if (S.active) keepAwake(true); tick(); if (document.visibilityState === 'visible') clearRestNotice(); });

// ---------- workout actions ----------
function lastEntry(exId, before) { return exerciseHistory(S.sessions, exId, { before })[0]?.entry || null; }

// Today's goal for an exercise: double progression, tuned by effort, layoffs and stalls.
function suggestFor(ex, before, n) {
  const h = exerciseHistory(S.sessions, ex.id, { before });
  return suggest(ex, h[0]?.entry || null, n, {
    daysOff: h[0] ? daysBetween(h[0].session.date, before || Date.now()) : 0,
    stalled: needsDeload(h),
  });
}

function newEntry(ex, sets, before) {
  const last = lastEntry(ex.id, before);
  if (ex.kind === 'cardio') {
    const c = last?.cardio;
    return { id: uid(), exId: ex.id, cardio: { min: c?.min ?? null, dist: c?.dist ?? null, hr: null, done: false } };
  }
  const sg = suggestFor(ex, before, sets || workingSets(last).length || 3);
  const w = sg.w ?? (ex.bw ? 0 : null);
  const entry = { id: uid(), exId: ex.id, sets: sg.reps.map((r) => ({ w, r, rir: null, done: false })) };
  if (sg.kind === 'deload' || sg.kind === 'layoff') entry.deload = true;
  return entry;
}

const routineFocus = (r) => { const map = exById(), out = []; for (const it of r.items) for (const x of hitsOf(map[it.exId]).p) if (!out.includes(x)) out.push(x); return out; };

// Exercises the equipment switch rules out (e.g. barbell bench on "Dumbbells only") become the best
// match for the same main muscle that it allows; with none, a muscle slot to pick from. Returns the swap count.
function fitEquipment(entries, sets, now) {
  const ok = new Set(['bw', ...equip()]);
  let n = 0;
  entries.forEach((e, i) => {
    const ex = exById()[e.exId], x = ex && LIB_BY[libIdOf(ex)];
    if (!x || e.cardio || ok.has(x.e)) return;
    const r = hitsOf(ex).p[0];
    if (!r) return;
    const sub = swapFor(entries, r);
    entries[i] = sub ? { ...newEntry(sub, e.sets?.length || sets, now), slotOf: r } : { id: uid(), slot: r };
    n++;
  });
  return n;
}
// A replacement for one muscle: one you've done before with this equipment, else (unless it's no
// equipment) a hand-picked or library strength move that uses the gear, else the usual slot pick.
function swapFor(entries, r) {
  const picks = slotPicks({ entries }, r);
  const gear = (p) => LIB_BY[p.kind === 'lib' ? p.id : libIdOf(exById()[p.id])]?.e;
  let pick = picks.find((p) => p.sub === 'Done before');
  if (!pick && ui.eq !== 'none') {
    pick = picks.find((p) => gear(p) && gear(p) !== 'bw');
    const used = new Set(entries.map((e) => libIdOf(exById()[e.exId])).filter(Boolean));
    const x = !pick && exercisesFor(LIB, r, equip()).find((x) => x.e !== 'bw' && x.c === 'strength' && x.img && !used.has(x.id));
    if (x) pick = { kind: 'lib', id: x.id };
  }
  pick ||= picks[0];
  return pick && (pick.kind === 'lib' ? ensureExercise(pick.id) : exById()[pick.id]);
}
const swappedToast = (n) => n && toast(`Swapped ${n} exercise${n === 1 ? '' : 's'} to fit ${modeOf(ui.eq).name.toLowerCase()}.`);

async function startWorkout(routineId) {
  if (S.active) { tab('today'); return toast('Finish or discard the current workout first.'); }
  const r = S.routines.find((x) => x.id === routineId);
  if (!LIB) await loadLib();
  if (S.active) return;
  const map = exById(), now = new Date().toISOString();
  const entries = (r?.items || []).filter((i) => map[i.exId]).map((i) => newEntry(map[i.exId], i.sets, now));
  const n = LIB ? fitEquipment(entries, 3, now) : 0;
  S.active = { id: uid(), name: r?.name || 'Workout', routineId: r?.id || null, date: now, note: '', entries };
  ui.focusE = null; save(); keepAwake(true); tab('today'); swappedToast(n);
}

function finishWorkout(force) {
  const a = S.active;
  const undone = a.entries.reduce((t, e) => t + (e.slot ? 0 : e.cardio ? (e.cardio.done ? 0 : 1) : e.sets.filter((s) => !s.done).length), 0);
  if (undone && !force) {
    return confirmSheet('Finish workout?', `${undone} ${undone === 1 ? 'item isn’t' : 'items aren’t'} checked off. Only checked sets are saved.`, 'Finish', () => finishWorkout(true));
  }
  // Got more in you? Offer a few extra sets for today's muscles that aren't red yet.
  if (!force && !a.bonusOffered) {
    const offer = bonusSets(a.entries.filter((e) => !e.slot), exById(), heatNow());
    if (offer.length) return bonusSheet(offer);
  }
  const entries = a.entries.filter((e) => !e.slot)
    .map(({ restEnd, ...e }) => (e.cardio ? e : { ...e, sets: workingSets(e) }))
    .filter((e) => (e.cardio ? e.cardio.done && e.cardio.min > 0 : e.sets.length));
  if (!entries.length) return confirmSheet('Nothing logged', 'No sets are checked off, so there is nothing to save. Discard this workout?', 'Discard', discardWorkout, true);
  const done = { ...a, entries, end: new Date().toISOString() };
  delete done.rest;
  S.sessions.push(done); S.active = null; save(); keepAwake(false); stopRest();
  ui.stack = [{ tab: 'today' }, { name: 'summary', id: done.id }]; render(true);
}

function bonusSheet(offer) {
  const map = exById();
  ui.confirm = () => finishWorkout(true);
  ui.bonus = offer;
  const el = document.getElementById('sheet');
  el.innerHTML = `<div class="sheet__card" role="dialog" aria-modal="true" aria-labelledby="sheet-t">
    <h2 id="sheet-t" class="h-sec">Got more in you?</h2>
    <p class="muted small">These muscles aren’t red yet. Add a set to finish them off, or call it a day.</p>
    <ul class="list">${offer.map((o, i) => `<li><button class="card row-btn bonus" data-a="bonus" data-i="${i}">
      <span class="row"><span class="dot" style="--c:${heatColor(o.heat)}"></span><span><b>${esc(REGION[o.region].name)}</b><br><span class="muted small">+1 set of ${esc(map[o.exId]?.name || '')}</span></span></span><span aria-hidden="true">+</span></button></li>`).join('')}</ul>
    <div class="row-end">${offer.length > 1 ? '<button class="btn" data-a="bonus-all">Add all</button>' : ''}<button class="btn btn--primary" data-a="sheet-yes">Finish now</button></div></div>`;
  el.hidden = false;
  el.querySelector('[data-a=sheet-yes]').focus();
}
function addBonus(list) {
  const a = S.active;
  a.bonusOffered = true;
  for (const o of list) {
    const e = a.entries.find((x) => x.id === o.entryId);
    const l = e?.sets[e.sets.length - 1];
    if (e) e.sets.push({ w: l?.w ?? null, r: l?.r ?? null, rir: null, done: false, bonus: true });
  }
  save(); closeSheet(); render();
  const first = list[0] && document.getElementById(`e-${list[0].entryId}`);
  first?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  toast(list.length === 1 ? 'Bonus set added.' : `${list.length} bonus sets added.`);
}

function discardWorkout() { S.active = null; save(); keepAwake(false); stopRest(); tab('today'); toast('Workout discarded.'); }

// ---------- charts ----------
function niceStep(range) {
  const raw = range / 4, mag = 10 ** Math.floor(Math.log10(raw || 1)), n = raw / mag;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag;
}

function lineChart(points, { avg, label = '' } = {}) {
  if (points.length < 2) return '<p class="muted">The chart appears after two sessions.</p>';
  const W = 640, H = 220, L = 52, R = 16, T = 14, B = 34;
  const ys = points.map((p) => p.y).concat(avg ? avg.map((p) => p.y) : []);
  let lo = Math.min(...ys), hi = Math.max(...ys);
  if (hi - lo < 1) { lo -= 1; hi += 1; }
  const step = niceStep(hi - lo);
  lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
  const x0 = points[0].x, x1 = points[points.length - 1].x;
  const X = (x) => L + ((x - x0) / (x1 - x0 || 1)) * (W - L - R);
  const Y = (y) => T + (1 - (y - lo) / (hi - lo)) * (H - T - B);
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(v);
  const path = (pts) => pts.map((p, i) => `${i ? 'L' : 'M'}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join('');
  const main = avg || points;
  const last = main[main.length - 1];
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">
    ${ticks.map((v) => `<line class="grid" x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}"/><text class="tick" x="${L - 8}" y="${Y(v) + 5}" text-anchor="end">${num(v)}</text>`).join('')}
    <text class="tick" x="${L}" y="${H - 8}">${esc(fmtDate(x0, { month: 'short', day: 'numeric' }))}</text>
    <text class="tick" x="${W - R}" y="${H - 8}" text-anchor="end">${esc(fmtDate(x1, { month: 'short', day: 'numeric' }))}</text>
    ${avg ? points.map((p) => `<circle class="dot-soft" cx="${X(p.x)}" cy="${Y(p.y)}" r="3.5"/>`).join('') : ''}
    <path class="area" d="${path(main)}L${X(last.x)},${H - B}L${X(main[0].x)},${H - B}Z"/>
    <path class="line" d="${path(main)}"/>
    ${avg ? '' : main.map((p) => `<circle class="dot" cx="${X(p.x)}" cy="${Y(p.y)}" r="3.5"/>`).join('')}
    <circle class="dot-end" cx="${X(last.x)}" cy="${Y(last.y)}" r="6"/>
  </svg></div>`;
}

function spark(vals) {
  if (vals.length < 2) return '<span class="spark spark--empty" aria-hidden="true"></span>';
  const W = 96, H = 28, lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo || 1;
  const pts = vals.map((v, i) => `${(i / (vals.length - 1)) * (W - 6) + 3},${H - 3 - ((v - lo) / span) * (H - 6)}`);
  const [ex, ey] = pts[pts.length - 1].split(',');
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" aria-hidden="true"><polyline points="${pts.join(' ')}"/><circle cx="${ex}" cy="${ey}" r="3"/></svg>`;
}

function bars(items, { target } = {}) {
  const max = Math.max(target ? target * 1.5 : 0, ...items.map((i) => i.v), 1);
  return `<ul class="bars">${items.map((i) => {
    const met = target && i.v >= target;
    const status = target ? (met ? '<span class="ok">✓ On target</span>' : `<span class="muted">${target - i.v} to go</span>`) : '';
    return `<li><span class="bars__label">${esc(i.label)}</span>
      <span class="bars__track">${target ? `<span class="bars__target" style="left:${(target / max) * 100}%"></span>` : ''}<span class="bars__fill ${met ? 'is-met' : ''}" style="width:${(i.v / max) * 100}%"></span></span>
      <span class="bars__val num">${num(i.v)}${target ? ` / ${target}` : ''}</span>${status ? `<span class="bars__status">${status}</span>` : ''}</li>`;
  }).join('')}</ul>`;
}

// ---------- body map ----------
const IMG_BASE = 'https://cdn.jsdelivr.net/gh/yuhonas/free-exercise-db@f00c92c7dcf1216a928a52c3706c7ce8e2f71ed5/exercises/';
// Exercises the photo set lacks have our own drawings (tools/draw-exercises.py), served from img/ex/.
const img = (x, n) => (x.own ? `img/ex/${encodeURIComponent(x.id)}/${n}.svg` : `${IMG_BASE}${encodeURIComponent(x.id)}/${n}.jpg`);
let LIB = null, LIB_BY = {}, libLoading = null;
function loadLib() {
  libLoading ||= fetch('library.json').then((r) => r.json()).then((d) => {
    LIB = [...d, ...EXTRAS].sort((a, b) => a.n.localeCompare(b.n));
    LIB_BY = Object.fromEntries(LIB.map((x) => [x.id, x]));
    render();
  }).catch(() => { libLoading = null; });
  return libLoading;
}
const libIdOf = (ex) => ex?.lib || STARTER_LIB[ex?.id] || null;
// What this workout can use: the switch at the top (opens on the default from Settings).
const equip = () => modeEquip(ui.eq, S.settings.equip);  // gym: the Settings list, or everything
const eqName = () => (ui.eq === 'gym' && S.settings.equip?.length ? equipLabel(S.settings.equip) : modeOf(ui.eq).name);
function setEq(k) { ui.eq = modeOf(k).id; try { sessionStorage.setItem(EQ_KEY, ui.eq); } catch { /* storage blocked */ } }
function eqSwitch() {
  return `<div class="eq" role="group" aria-label="Equipment">${MODES.map((m) => `<button class="eq__b ${ui.eq === m.id ? 'is-on' : ''}" data-a="eq" data-k="${m.id}" aria-pressed="${ui.eq === m.id}" title="${m.name}"><svg viewBox="0 0 24 24" aria-hidden="true">${m.icon}</svg><span>${m.label}</span></button>`).join('')}</div>`;
}
const tracked = (r) => !S.settings.untracked.includes(r);
const hoursFor = (r) => S.settings.regionH[r] || S.settings.recoveryH;
const LEVEL = ['', 'Beginner', 'Intermediate', 'Advanced'];
const daysTxt = (h) => `${num(h / 24)} ${h === 24 ? 'day' : 'days'}`;

let heatCache = null;
function heatNow() {
  // Cached for one render pass; the ticker clears it.
  heatCache ||= recovery(workEvents(S.sessions, S.active, exById()), { hours: hoursFor, cool: S.settings.coolAt || 0 });
  return heatCache;
}

let figN = 0;
// One side of the body. `heat` colours by recovery; `hits` colours by what an exercise works.
function figure(side, { heat, hits, sel, ignite = [], label = '' } = {}) {
  const F = FIGURE[side], id = `g${++figN}`, now = Date.now();
  const sil = Object.values(F).flat().map((p) => `<polygon points="${p}"/>`).join('');
  let glow = '';
  const parts = Object.entries(F).map(([r, polys]) => {
    const poly = polys.map((p) => `<polygon points="${p}"/>`).join('');
    if (r.startsWith('_')) return `<g class="deco">${poly}</g>`;
    let h = 0, c = 'var(--b-idle)', cls = 'm', aria = REGION[r].name;
    if (hits) {
      const role = hits.p.includes(r) ? 1 : hits.s.includes(r) ? 0.62 : hits.t?.includes(r) ? 0.34 : 0;
      if (role) { h = role; c = heatColor(role); }
    } else if (heat) {
      const st = heat[r];
      if (!tracked(r)) cls += ' is-off';
      else {
        h = st.heat; c = heatColor(h);
        if (isDue(st, now)) cls += ' is-due';
        if (ignite.includes(r)) cls += ' ignite';
      }
      aria += `, ${tracked(r) ? (st.heat > 0 ? `ready in ${shortLeft(st.left)}` : statusOf(st, now).toLowerCase()) : 'not tracked'}`;
    }
    if (sel === r) cls += ' is-sel';
    if (h > 0.05) glow += `<g style="--c:${c};opacity:${Math.min(1, 0.25 + h)}">${poly}</g>`;
    const act = hits ? '' : ` data-a="muscle" data-id="${r}" role="button" tabindex="0" aria-label="${esc(aria)}"`;
    return `<g class="${cls}" style="--c:${c}"${act}>${poly}</g>`;
  }).join('');
  return `<svg class="fig${hits ? '' : ' fig--tap'}" data-side="${side}" viewBox="-4 -3 108 228" role="group" aria-label="${esc(label)}">
    <defs><filter id="${id}" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="2.4"/></filter></defs>
    <g class="sil">${sil}</g><g class="glow" filter="url(#${id})">${glow}</g>${parts}</svg>`;
}
const figs = (opts, cls = '') => `<div class="figs ${cls}">
  <figure>${figure('front', { ...opts, label: 'Front of body' })}<figcaption>Front</figcaption></figure>
  <figure>${figure('back', { ...opts, label: 'Back of body' })}<figcaption>Back</figcaption></figure></div>`;

// Cooldown ring: the coloured arc is the heat still to clear.
function ring(st, size = 64, live = false) {
  const r = 26, C = 2 * Math.PI * r, h = st.heat, c = heatColor(h);
  return `<span class="ring" style="--c:${c};width:${size}px;height:${size}px">
    <svg viewBox="0 0 64 64" aria-hidden="true"><circle class="ring__track" cx="32" cy="32" r="${r}"/>
    ${h > 0 ? `<circle class="ring__arc" cx="32" cy="32" r="${r}" stroke-dasharray="${(h * C).toFixed(1)} ${C.toFixed(1)}"/>` : ''}</svg>
    <span class="ring__txt num" ${h > 0 ? `data-left="${Math.round(st.readyAt)}" data-fmt="${live ? 'long' : 'short'}"` : ''}>${h > 0 ? (live ? longLeft(st.left) : shortLeft(st.left)) : '✓'}</span></span>`;
}

function hitNext(heat, now) {
  return REGIONS.filter((r) => tracked(r.id) && heat[r.id].heat === 0)
    .sort((a, b) => (heat[a.id].last || 0) - (heat[b.id].last || 0)).slice(0, 4);
}

function viewBody() {
  const heat = heatNow(), now = Date.now();
  const list = REGIONS.filter((r) => tracked(r.id));
  const ready = list.filter((r) => heat[r.id].heat === 0).length;
  const covered = list.filter((r) => heat[r.id].last && now - heat[r.id].last <= heat[r.id].window).length;
  const soon = list.filter((r) => heat[r.id].heat > 0).sort((a, b) => heat[a.id].left - heat[b.id].left)[0];
  const ignite = ui.prevHeat ? REGIONS.filter((r) => heat[r.id].heat - (ui.prevHeat[r.id] ?? 0) > 0.04).map((r) => r.id) : [];
  ui.prevHeat = Object.fromEntries(REGIONS.map((r) => [r.id, heat[r.id].heat]));
  const next = hitNext(heat, now);
  const tiles = [...REGIONS].sort((a, b) => (tracked(b.id) - tracked(a.id)) || (heat[b.id].left - heat[a.id].left));
  return `${header('Body')}
  <main class="wrap stack">
    ${buildBar()}
    <section class="stage" aria-label="Muscle recovery map">
      <div class="stage__stats">
        <div><span class="stage__big num">${ready}<small>/${list.length}</small></span><span class="stage__lbl">Ready to train</span></div>
        <div><span class="stage__big num">${covered}<small>/${list.length}</small></span><span class="stage__lbl">Hit in last ${daysTxt(S.settings.recoveryH)}</span></div>
        <div><span class="stage__big stage__soon">${soon ? `<span data-left="${Math.round(heat[soon.id].readyAt)}" data-fmt="short" class="num">${shortLeft(heat[soon.id].left)}</span>` : 'All set'}</span><span class="stage__lbl">${soon ? `Until ${esc(soon.name)} is ready` : 'Every muscle ready'}</span></div>
      </div>
      ${figs({ heat, ignite })}
      <div class="legend" aria-hidden="true"><span>Ready</span><span class="legend__bar" style="background:${RAMP_CSS}"></span><span>Just worked</span></div>
      <p class="stage__hint">Tap a muscle for its exercises</p>
      ${S.settings.coolAt && now - S.settings.coolAt < 3600e3
        ? '<p class="small center">Every muscle was set to ready. <button class="btn btn--quiet" data-a="cool-undo">Undo</button></p>'
        : list.some((r) => heat[r.id].heat > 0) ? '<p class="center"><button class="btn btn--quiet" data-a="cool-all">Cool everything down</button></p>' : ''}
    </section>
    ${S.active ? `<button class="card row-btn hero-card is-today" data-a="tab" data-t="today"><span><b>Workout in progress</b><br><span class="muted small">${esc(S.active.name)}</span></span><span class="btn btn--primary">Resume</span></button>` : quickStart()}
    ${next.length ? `<section class="stack-s"><div class="sec-head"><h2 class="h-sec">Hit next</h2><span class="muted small">Ready, and longest since trained</span></div>
      <div class="row">${next.map((r) => `<button class="btn chip-btn ${isDue(heat[r.id], now) ? 'is-due' : ''}" data-a="muscle" data-id="${r.id}"><span class="dot" style="--c:${heatColor(0)}"></span>${esc(r.name)}<span class="muted small">${heat[r.id].last ? daysAgo(heat[r.id].last) : 'never'}</span></button>`).join('')}</div></section>` : ''}
    <section class="stack-s"><div class="sec-head"><h2 class="h-sec">Cooldowns</h2><span class="muted small">Each set heats a muscle; about 3 hard sets is red</span></div>
      <ul class="tiles">${tiles.map((r) => {
        const st = heat[r.id], on = tracked(r.id);
        return `<li><button class="tile ${on ? '' : 'is-off'} ${on && isDue(st, now) ? 'is-due' : ''}" data-a="muscle" data-id="${r.id}">${ring(on ? st : { heat: 0 })}
          <span class="tile__name">${esc(r.name)}</span><span class="tile__st">${on ? esc(statusOf(st, now)) : 'Not tracked'}</span></button></li>`;
      }).join('')}</ul></section>
  </main>`;
}

// One library exercise: open it, log a set now, or add it to a workout.
const exRow = (x) => `<li class="exrow"><button class="card exrow__main" data-a="lib" data-id="${esc(x.id)}">
      ${x.img ? `<img class="thumb" crossorigin="anonymous" loading="lazy" decoding="async" src="${img(x, 0)}" alt="">` : `<span class="thumb thumb--fig">${figure(['traps', 'lats', 'lowerback', 'glutes', 'hamstrings', 'triceps'].includes(x.p[0]) ? 'back' : 'front', { hits: x })}</span>`}
      <span class="exrow__txt"><b>${esc(x.n)}</b><span class="muted small">${esc(EQUIP_NAME[x.e])} · ${LEVEL[x.l]}</span></span></button>
    ${ui.fillSlot ? '' : `<button class="btn exrow__log" data-a="qlog-lib" data-id="${esc(x.id)}" aria-label="Do ${esc(x.n)} now and log a set">Log</button>`}
    <button class="btn btn--sq exrow__add" data-a="quick-add" data-id="${esc(x.id)}" aria-label="Add ${esc(x.n)} to ${esc(buildR()?.name || 'a workout or session')}">+</button></li>`;

function viewMuscle(id) {
  const r = REGION[id];
  if (!r) return viewBody();
  if (!LIB) loadLib();
  const heat = heatNow(), st = heat[id], now = Date.now(), on = tracked(id);
  const H = hoursFor(id), custom = !!S.settings.regionH[id];
  const all = LIB ? exercisesFor(LIB, id, equip()) : [];
  const main = all.filter((x) => x.p.includes(id)), helps = all.filter((x) => !x.p.includes(id));
  const shown = ui.libFilter === 's' ? helps : main;
  const row = exRow;
  return `${header(esc(r.name), { backBtn: true })}
  <main class="wrap stack">
    ${buildBar()}
    <section class="stage stage--muscle">
      ${figs({ heat, sel: id }, 'figs--mini')}
      <div class="hero">
        ${on ? ring(st, 148, true) : ring({ heat: 0 }, 148)}
        <span class="hero__st">${on ? esc(statusOf(st, now)) : 'Not tracked'}</span>
        <span class="hero__sub">${st.heat > 0 ? `Ready ${esc(fmtDate(st.readyAt, { weekday: 'short' }))} ${esc(fmtTime(st.readyAt))}` : st.last ? `Last trained ${daysAgo(st.last)}` : 'No sets logged yet'}</span>
      </div>
    </section>
    <section class="card stack-s">
      <div class="sec-head"><h2 class="h-sec">Recovery time</h2>${custom ? `<button class="btn btn--quiet" data-a="rh-reset" data-id="${id}">Use default (${daysTxt(S.settings.recoveryH)})</button>` : '<span class="muted small">Default</span>'}</div>
      <div class="stepper" role="group" aria-label="Recovery time"><button class="btn btn--sq" data-a="rh" data-id="${id}" data-d="-12" aria-label="Half a day less">−</button><span class="num stepper__v">${daysTxt(H)}</span><button class="btn btn--sq" data-a="rh" data-id="${id}" data-d="12" aria-label="Half a day more">+</button></div>
      <label class="toggle"><input type="checkbox" data-f="track" data-id="${id}" ${on ? 'checked' : ''} id="track-${id}"><span>Track ${esc(r.name.toLowerCase())} on the map and in “Ready to train”</span></label>
    </section>
    <section class="stack-s">
      <div class="sec-head"><h2 class="h-sec">Exercises</h2><button class="btn btn--quiet" data-a="go-equip">${esc(eqName())}</button></div>
      <div class="seg" role="group" aria-label="Which exercises">
        <button class="seg__b ${ui.libFilter !== 's' ? 'is-on' : ''}" aria-pressed="${ui.libFilter !== 's'}" data-a="lib-filter" data-v="p">Main target (${main.length})</button>
        <button class="seg__b ${ui.libFilter === 's' ? 'is-on' : ''}" aria-pressed="${ui.libFilter === 's'}" data-a="lib-filter" data-v="s">Also works it (${helps.length})</button></div>
      ${!LIB ? '<p class="muted">Loading exercises…</p>' : shown.length ? `<ul class="list">${shown.map(row).join('')}</ul>`
        : `<div class="card empty"><p>Nothing here for ${esc(eqName().toLowerCase())}. Add equipment to see more.</p><button class="btn" data-a="go-equip">Change equipment</button></div>`}
    </section>
  </main>`;
}

// Start and finish photos that alternate to show the movement. Tap to pause.
const flip = (x, cls = '') => `<button class="flip ${cls}" data-a="flip" aria-label="Pause or play the movement"><img crossorigin="anonymous" src="${img(x, 0)}" alt="${esc(x.n)}: start position"><img class="flip__b" crossorigin="anonymous" src="${img(x, 1)}" alt="${esc(x.n)}: end position">
      <span class="flip__lbl" aria-hidden="true"><span>Start</span><span>Finish</span></span></button>`;

// During a workout: the exercise's photos and steps, right on the card. The steps stay folded (so
// Log set stays on screen) until you open them, and stay open for that exercise once you do.
function howTo(ex) {
  if (!S.settings.howTo || ex.kind === 'cardio') return '';
  const id = libIdOf(ex);
  if (!id) return '';
  if (!LIB) { loadLib(); return ''; }
  const x = LIB_BY[id];
  if (!x) return '';
  const open = !!ui.howOpen?.[ex.id];
  return `<div class="how">${x.img ? flip(x, 'flip--sm') : ''}
    ${x.how?.length ? `<details class="how__steps" data-how="${esc(ex.id)}" ${open ? 'open' : ''}><summary>How to do it · ${x.how.length} ${x.how.length === 1 ? 'step' : 'steps'}</summary><ol class="steps">${x.how.map((t) => `<li>${esc(t)}</li>`).join('')}</ol></details>` : ''}</div>`;
}

function viewLib(id) {
  if (!LIB) { loadLib(); return `${header('Exercise', { backBtn: true })}<main class="wrap"><p class="muted">Loading…</p></main>`; }
  const x = LIB_BY[id];
  if (!x) return viewBody();
  const hits = { p: x.p, s: x.s, t: [] };
  const regs = (ids) => ids.map((r) => `<button class="btn chip-btn" data-a="muscle" data-id="${r}"><span class="dot" style="--c:${heatColor(x.p.includes(r) ? 1 : 0.62)}"></span>${esc(REGION[r].name)}</button>`).join('');
  return `${header(esc(x.n), { backBtn: true })}
  <main class="wrap stack">
    ${buildBar()}
    ${x.img ? flip(x)
      : `<div class="card noimg"><p class="muted small">No photos for this one. Follow the steps below.</p></div>`}
    ${ui.fillSlot ? '' : `<button class="btn ${buildR() ? '' : 'btn--primary btn--big'} btn--block" data-a="qlog-lib" data-id="${esc(x.id)}">Do it now · log a set</button>`}
    <div class="row"><span class="chip">${esc(EQUIP_NAME[x.e])}</span><span class="chip">${LEVEL[x.l]}</span><span class="chip">${esc(x.c[0].toUpperCase() + x.c.slice(1))}</span></div>
    <section class="stage stage--hits"><h2 class="h-sec">What it works</h2>${figs({ hits }, 'figs--mini')}
      <div class="stack-s"><div class="row"><span class="small stage__k">Main</span>${regs(x.p)}</div>${x.s.length ? `<div class="row"><span class="small stage__k">Helps</span>${regs(x.s)}</div>` : ''}</div></section>
    <section class="card stack-s"><h2 class="h-sec">How to do it</h2><ol class="steps">${x.how.map((t) => `<li>${esc(t)}</li>`).join('')}</ol></section>
    ${addButtons(x)}
    ${x.img ? `<p class="muted small center">${x.own ? 'Illustration: Hypertrophy' : 'Photos: free-exercise-db (public domain)'}</p>` : ''}
  </main>`;
}

// The library page's add buttons. Building a session: add straight to it. Filling a plan slot: fill it.
function addButtons(x) {
  if (ui.fillSlot) return `<button class="btn btn--primary btn--block" data-a="lib-add" data-id="${esc(x.id)}">Use this exercise</button>`;
  const b = buildR();
  if (!b) return `<button class="btn btn--block" data-a="lib-add" data-id="${esc(x.id)}">Add to a workout or session</button>`;
  return `${hasLib(b.items, x.id) ? `<p class="muted small center">Already in ${esc(b.name)}.</p>` : ''}
    <button class="btn btn--primary btn--block" data-a="add-to" data-to="${b.id}" data-id="${esc(x.id)}">Add to ${esc(b.name)}</button>
    <button class="btn btn--block" data-a="lib-add" data-id="${esc(x.id)}">Add somewhere else</button>`;
}

// The default for the switch, and what "Full gym" includes. Used in Settings and on the Equipment page.
function equipControls() {
  const on = new Set(modeEquip('gym', S.settings.equip)), def = S.settings.equipDefault;
  return `<div class="field"><span>Default when the app opens</span>
      <div class="seg seg--wrap" role="group" aria-label="Default equipment">${MODES.map((m) => `<button class="seg__b ${def === m.id ? 'is-on' : ''}" aria-pressed="${def === m.id}" data-a="eq-default" data-k="${m.id}">${esc(m.name)}</button>`).join('')}</div>
      <span class="muted small">Switch any time with the buttons at the top. The app opens on this again next time.</span></div>
    <div class="field"><span>Your full gym has</span>
      <ul class="checklist" aria-label="Equipment in your full gym">${EQUIPMENT.map((e) => `<li><label class="toggle"><input type="checkbox" data-f="equip" data-id="${e.id}" ${on.has(e.id) ? 'checked' : ''} ${e.always ? 'disabled' : ''} id="eq-${e.id}"><span>${esc(e.name)}${e.always ? ' <span class="muted small">(always on)</span>' : ''}</span></label></li>`).join('')}</ul></div>`;
}

function viewEquip() {
  return `${header('Equipment', { backBtn: true })}
  <main class="wrap stack">
    <p class="muted">Pick what you have today. Exercise lists, plans and workouts only use moves it allows.</p>
    ${eqSwitch()}
    <section class="card stack-s">${equipControls()}</section>
    <button class="btn btn--primary btn--block" data-a="back">Done</button>
  </main>`;
}

// A library exercise as one of the user's exercises: reuse the starter or an earlier copy.
function ensureExercise(libId) {
  const x = LIB_BY[libId];
  const have = S.exercises.find((e) => libIdOf(e) === libId);
  if (have) return have;
  const bw = ['bw', 'bar', 'band'].includes(x.e);
  const ex = {
    id: `lib:${libId}`, name: x.n, muscle: REGION[x.p[0]]?.name || 'Other', kind: 'weight',
    repMin: 8, repMax: bw ? 15 : 12, inc: 5, rest: 90, bw, bar: x.e === 'bb', hits: { p: x.p, s: x.s, t: [] }, lib: libId,
  };
  S.exercises.push(ex);
  return ex;
}

function addLibToWorkout(libId) {
  const ex = ensureExercise(libId);
  if (!S.active) {
    const now = new Date().toISOString();
    S.active = { id: uid(), name: 'Workout', routineId: null, date: now, note: '', entries: [] };
    keepAwake(true);
  }
  S.active.entries.push(newEntry(ex, 3, S.active.date));
  save(); tab('today'); toast(`${ex.name} added. Check off sets to heat it up.`);
  setTimeout(() => scrollTo(0, document.body.scrollHeight), 0);
}

// ---------- session builder ----------
// Browsing the library, "Add" asks where it goes: the current workout, a saved session, or a new
// one. Once you add to a session it becomes the one you're building, so later adds go straight in.
const buildR = () => S.routines.find((r) => r.id === ui.build) || null;
const exCount = (n) => `${n} ${n === 1 ? 'exercise' : 'exercises'}`;
const hasLib = (items, libId) => { const map = exById(); return items.some((i) => libIdOf(map[i.exId]) === libId); };

function buildBar() {
  const r = buildR();
  if (!r) return '';
  return `<section class="card build-bar" aria-label="Session you are building">
    <span class="grow"><span class="muted small">Building</span><br><b>${esc(r.name)}</b> <span class="muted small">· ${exCount(r.items.length)}</span></span>
    <button class="btn" data-a="edit-routine" data-id="${r.id}">Review</button><button class="btn btn--primary" data-a="build-end">Done</button></section>`;
}

function addSheet(libId) {
  const x = LIB_BY?.[libId];
  if (!x) return;
  ui.addLib = libId;
  const row = (to, title, sub, has) => `<li><button class="card row-btn" data-a="add-to" data-to="${esc(to)}"><span><b>${esc(title)}</b><br><span class="muted small">${esc(sub)}${has ? ' · already in it' : ''}</span></span><span aria-hidden="true">+</span></button></li>`;
  const el = document.getElementById('sheet');
  el.innerHTML = `<div class="sheet__card" role="dialog" aria-modal="true" aria-labelledby="sheet-t">
    <h2 id="sheet-t" class="h-sec">Add ${esc(x.n)} to…</h2>
    <ul class="list">${S.active ? row('active', 'Current workout', exCount(S.active.entries.length), hasLib(S.active.entries, libId)) : row('start', 'Start a workout now', 'Begin logging with this exercise')}</ul>
    <form class="stack-s" data-form="new-session"><label class="field"><span>New session</span>
      <span class="row-tight"><input class="in grow" name="name" placeholder="Name it, e.g. Push day" id="new-session-name" autocomplete="off"><button class="btn btn--primary">Create</button></span></label></form>
    ${S.routines.length ? `<h3 class="h-sec small-caps">Saved sessions</h3><ul class="list">${S.routines.map((r) => row(r.id, r.name, exCount(r.items.length), hasLib(r.items, libId))).join('')}</ul>` : ''}
    <div class="row-end"><button class="btn" data-a="sheet-no">Cancel</button></div></div>`;
  el.hidden = false;
}

function addLibTo(to, libId) {
  closeSheet();
  if (!LIB_BY?.[libId]) return;
  if (to === 'start') return addLibToWorkout(libId);
  const ex = ensureExercise(libId);
  if (to === 'active') {
    if (!S.active) return;
    S.active.entries.push(newEntry(ex, 3, S.active.date)); save(); render();
    return toast(`${ex.name} added to your workout.`);
  }
  const r = S.routines.find((x) => x.id === to);
  if (!r) return;
  r.items.push({ exId: ex.id, sets: ex.kind === 'cardio' ? 1 : 3 });
  ui.build = r.id; save(); render();
  toast(`Added to ${r.name} (${exCount(r.items.length)}). Keep browsing to add more.`);
}

// ---------- do it now: quick sets ----------
// From any exercise (library, muscle list, progress) one tap opens this sheet: weight, reps, Log set.
// No workout needed: sets go into the live workout if there is one, else into a "Quick sets" session
// (logic.js addQuickSet), so Log, progress and the body map see them at once.
function openQuick(ex) {
  if (!ex) return;
  const cur = quickToday(ex.id);
  const lastSet = cur?.sets?.filter((s) => s.done).pop();
  let w = lastSet?.w, r = lastSet?.r;
  if (lastSet == null && ex.kind !== 'cardio') {
    const sg = suggestFor(ex, new Date().toISOString(), 3);
    w = sg.w ?? (ex.bw ? 0 : null); r = sg.reps[0] ?? ex.repMin;
  }
  const lc = lastEntry(ex.id)?.cardio;
  ui.quick = { exId: ex.id, w: w ?? null, r: r ?? null, rir: null, min: lc?.min ?? null, dist: lc?.dist ?? null, undo: null };
  quickSheet();
}

// This exercise's entry in the live workout, or in the Quick sets session still open (logic.js QUICK_GAP).
function quickToday(exId) {
  const s = S.active || S.sessions.filter((x) => x.quick && Date.now() - new Date(x.end || x.date).getTime() < QUICK_GAP).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  return s ? [...s.entries].reverse().find((e) => e.exId === exId && !e.slot) || null : null;
}

function quickSheet() {
  const q = ui.quick, ex = exById()[q?.exId];
  if (!ex) return closeSheet();
  ui.confirm = null;
  const cardio = ex.kind === 'cardio';
  const u = ex.bw ? `+${unit()}` : unit();
  const now = quickToday(ex.id), prev = exerciseHistory(S.sessions, ex.id).find((h) => h.entry !== now), doneSets = now?.sets ? workingSets(now) : [];
  const where = S.active ? `Goes into ${esc(S.active.name)}.` : 'No workout needed. Shows in Log and on the body map.';
  const stepper = (k, label, val, inMode) => `<div class="fx__f"><span class="fx__l">${label}</span><div class="fx__row">
      <button class="btn btn--sq fx__b" data-a="q-step" data-k="${k}" data-d="-1" aria-label="Less ${label.toLowerCase()}">−</button>
      <input class="in num fx__in" inputmode="${inMode}" aria-label="${label}" data-f="q-${k}" value="${num(val)}" placeholder="—" id="q-${k}">
      <button class="btn btn--sq fx__b" data-a="q-step" data-k="${k}" data-d="1" aria-label="More ${label.toLowerCase()}">+</button></div></div>`;
  const el = document.getElementById('sheet');
  el.innerHTML = `<div class="sheet__card quick" role="dialog" aria-modal="true" aria-labelledby="sheet-t">
    <div><span class="small-caps">Do it now</span><h2 id="sheet-t" class="hero-card__t">${esc(ex.name)}</h2><p class="muted small">${where}</p></div>
    ${prev ? `<p class="ex__last"><span class="tag">Last</span> ${esc(fmtDate(prev.session.date))} · ${esc(cardio ? cardioLine(prev.entry.cardio) : setsLine(ex, prev.entry))}</p>` : ''}
    ${cardio ? `<div class="fx">${stepper('min', 'Minutes', q.min, 'decimal')}<label class="fx__f"><span class="fx__l">Distance (${unit() === 'kg' ? 'km' : 'mi'})</span><input class="in num fx__in" inputmode="decimal" data-f="q-dist" value="${num(q.dist)}" placeholder="—" id="q-dist"></label></div>
      <button class="btn btn--primary btn--block btn--big" data-a="q-log">Log it</button>`
    : `<div class="fx">${stepper('w', `Weight (${u})`, q.w, 'decimal')}${stepper('r', 'Reps', q.r, 'numeric')}</div>
      ${S.settings.rir ? `<div class="fx__rir"><span class="fx__l">Reps left in the tank <span class="muted">(optional)</span></span><div class="seg seg--wrap" role="group" aria-label="Reps left">${[0, 1, 2, 3, 4].map((v) => `<button class="seg__b ${q.rir === v ? 'is-on' : ''}" aria-pressed="${q.rir === v}" data-a="q-rir" data-v="${v}">${v === 4 ? '4+' : v}</button>`).join('')}</div></div>` : ''}
      <button class="btn btn--primary btn--block btn--big" data-a="q-log">Log set ${doneSets.length + 1}</button>`}
    ${doneSets.length || (cardio && now?.cardio?.done) ? `<p class="ok">✓ ${cardio ? esc(cardioLine(now.cardio)) : `${doneSets.length} ${doneSets.length === 1 ? 'set' : 'sets'}: ${esc(doneSets.map((s) => setText(ex, s)).join(', '))}`}</p>` : ''}
    <div class="row-end">${q.undo ? '<button class="btn btn--quiet" data-a="q-undo">Undo last</button>' : ''}<button class="btn" data-a="q-done">Done</button></div></div>`;
  el.hidden = false;
}

// Read the sheet's boxes too: a typed value may not have fired "change" yet.
function quickRead() {
  const q = ui.quick;
  for (const k of ['w', 'r', 'min', 'dist']) { const inp = document.getElementById(`q-${k}`); if (inp) q[k] = toNum(inp.value); }
  if (q.r != null) q.r = Math.round(q.r);
}

function quickLog() {
  const q = ui.quick, ex = exById()[q?.exId];
  if (!ex) return;
  quickRead();
  let item;
  if (ex.kind === 'cardio') {
    if (!(q.min > 0)) return toast('Enter minutes first.');
    item = { cardio: { min: q.min, dist: q.dist } };
  } else {
    if (q.w == null || !(q.r > 0)) return toast('Enter weight and reps first.');
    item = { w: q.w, r: q.r, rir: S.settings.rir ? q.rir : null };
  }
  const res = addQuickSet(S, ex.id, item, { id: uid });
  q.undo = res; q.rir = null;
  save();
  logged(ex);
  render(); quickSheet();
}

function quickUndo() {
  const q = ui.quick;
  if (!q?.undo) return;
  stopRest(q.undo.entry?.exId);
  const gone = undoQuickSet(S, q.undo);
  if (gone) tombstone(S, 'sessions', gone);
  q.undo = null; save(); render(); quickSheet();
}

// Coloured dots for what an exercise works, in the muscle's current heat.
function hitLine(ex) {
  const h = hitsOf(ex), heat = heatNow();
  if (!h.p.length) return '';
  const dot = (r, cls) => `<button class="hitdot ${cls}" data-a="muscle" data-id="${r}"><span class="dot" style="--c:${heatColor(heat[r].heat)}"></span>${esc(REGION[r].name)}</button>`;
  return `<p class="hitline">${h.p.map((r) => dot(r, '')).join('')}${h.s.map((r) => dot(r, 'is-s')).join('')}</p>`;
}

// Plates per side and a warm-up ladder for barbell lifts.
const BARBELL = new Set(['bench', 'row', 'ohp', 'curl', 'squat', 'rdl', 'deadlift', 'hip-thrust']);
const isBarbell = (ex) => !!ex && !ex.bw && ex.kind !== 'cardio' && (ex.bar ?? (BARBELL.has(ex.id) || LIB_BY[libIdOf(ex)]?.e === 'bb'));
function barLine(ex, w, { warm = true } = {}) {
  if (!isBarbell(ex) || !(w > BAR[unit()])) return '';
  const p = plates(w, unit()), wu = warm ? warmups(w, unit()) : [];
  return `<p class="small barline"><span class="tag">Plates</span> <span class="num">${p.side.map(num).join(' + ')}</span> a side${p.left ? ` <span class="muted">(${num(p.left)} ${unit()} won’t load)</span>` : ''}
    ${wu.length ? `<br><span class="tag">Warm up</span> <span class="num">${wu.map((x, i) => `${i ? num(x.w) : 'Bar'}×${x.r}`).join(' · ')}</span>` : ''}</p>`;
}
const musclesTxt = (e) => (e.kind === 'cardio' ? 'Cardio' : hitsOf(e).p.map((r) => REGION[r]?.name).filter(Boolean).join(', ') || e.muscle);

// ---------- plans ----------
// A plan exercise ref -> one of the user's exercises (starter id, earlier library copy, or library entry).
function resolveRef(ref) {
  const map = exById();
  if (map[ref]) return map[ref];
  const have = S.exercises.find((e) => libIdOf(e) === ref);
  if (have) return have;
  return LIB_BY[ref] ? ensureExercise(ref) : null;
}
const exOfRef = (ref) => exById()[ref] || S.exercises.find((e) => libIdOf(e) === ref) || (LIB_BY[ref] ? { hits: { p: LIB_BY[ref].p, s: LIB_BY[ref].s } } : null);
const planDone = () => (S.plan ? S.sessions.filter((s) => s.planId === S.plan.id).sort((a, b) => (a.date < b.date ? -1 : 1)).map((s) => ({ date: s.date, idx: s.planIdx })) : []);
const todayKey = () => localDate(Date.now());
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const regionDots = (rs, heat) => `<span class="focus">${rs.map((r) => `<span class="focus__r"><span class="dot" style="--c:${heatColor(heat[r]?.heat || 0)}"></span>${esc(REGION[r].name)}</span>`).join('')}</span>`;

async function startPlanSession(idx) {
  if (S.active) { tab('today'); return toast('Finish or discard the current workout first.'); }
  const p = S.plan, ses = p?.sessions[idx];
  if (!ses) return;
  if (!LIB) await loadLib();
  const now = new Date().toISOString(), lvl = S.settings.intensity;
  const entries = [];
  for (const it of ses.items) {
    const ex = resolveRef(it.ref);
    if (ex) entries.push(newEntry(ex, setsFor(it.sets, lvl), now));
  }
  const n = LIB ? fitEquipment(entries, INTENSITY[lvl].sets, now) : 0;
  // Muscle-group slots get an exercise picked for them: the last one used for that muscle, else an
  // easy one your equipment allows. Swap it from the exercise's Options if you want something else.
  for (const r of ses.focus || []) {
    const pick = slotPicks({ entries }, r)[0];
    const ex = pick && (pick.kind === 'lib' ? ensureExercise(pick.id) : exById()[pick.id]);
    entries.push(ex ? { ...newEntry(ex, INTENSITY[lvl].sets, now), slotOf: r } : { id: uid(), slot: r });
  }
  S.active = { id: uid(), name: ses.name, routineId: ses.routineId || null, planId: p.id, planIdx: idx, date: now, note: '', entries };
  ui.focusE = null; save(); keepAwake(true); tab('today'); swappedToast(n);
}

// A ready-made plan (or the floor-only group) as your plan, from today. `now`: start that workout straight away.
const TPL = { ...PLAN, ...GROUP };
function choosePlan(id, days = TPL[id].days, weeks = 8, now = null) {
  const t = TPL[id];
  if (!t) return;
  S.plan = { id: uid(), templateId: id, name: t.name, goal: 'muscle', start: todayKey(), weeks, days: [...days], sessions: structuredClone(t.sessions) };
  if (t.equip === 'none') setEq('none');
  save();
  if (now != null) return startPlanSession(now);
  ui.stack = [{ tab: 'plan' }, { name: 'schedule' }]; render(true);
  toast('Plan set. Your first session is on Train.');
}

// ---------- Train: 2-4 workouts to start right away, freshest muscles first ----------
function quickPicks() {
  const heat = heatNow(), now = Date.now(), map = exById(), out = [];
  const lastOf = (pred) => S.sessions.filter(pred).reduce((m, x) => Math.max(m, new Date(x.date).getTime()), 0);
  const ready = (focus) => { const t = focus.filter(tracked); return t.length ? t.filter((r) => heat[r].heat === 0).length / t.length : 0.5; };
  if (S.plan) {
    const days = schedule(S.plan, planDone(), todayKey());
    const up = days.find((x) => x.state === 'today' || x.state === 'planned');
    S.plan.sessions.forEach((ses, i) => {
      const focus = focusOf(ses, exOfRef), last = lastOf((x) => x.planId === S.plan.id && x.planIdx === i);
      const today = up?.session === i && up.state === 'today';
      out.push({ name: ses.name, focus, last, n: ses.items.length, tag: today ? 'Today' : S.plan.name, attr: `data-a="plan-start" data-i="${i}"`, score: ready(focus) + (today ? 0.3 : 0) });
    });
  }
  for (const r of S.routines) {
    const focus = routineFocus(r), last = lastOf((x) => x.routineId === r.id);
    if (!r.items.some((it) => map[it.exId])) continue;
    out.push({ name: r.name, focus, last, n: r.items.length, tag: '', attr: `data-a="start" data-id="${r.id}"`, score: ready(focus) });
  }
  // Something done in the last day drops to the back; then the one waited on longest wins ties.
  for (const x of out) if (x.last && now - x.last < 24 * 3600e3) x.score -= 1;
  return out.sort((a, b) => b.score - a.score || (a.last || 0) - (b.last || 0)).slice(0, 4);
}
function quickStart() {
  const picks = quickPicks(), heat = heatNow();
  if (!picks.length) return `<section class="card stack-s hero-card"><h2 class="h-sec">Pick a plan to start</h2><button class="btn btn--primary btn--block btn--big" data-a="go-plans">Choose a plan</button></section>`;
  return `<section class="stack-s" aria-label="Start a workout"><div class="sec-head"><h2 class="h-sec">Start a workout</h2><span class="muted small">Freshest muscles first</span></div>
    <ul class="picks">${picks.map((x) => `<li><button class="card pick ${x.tag === 'Today' ? 'is-today' : ''}" ${x.attr}>
      <span class="pick__top"><b class="pick__n">${esc(x.name)}</b>${x.tag ? `<span class="chip ${x.tag === 'Today' ? 'chip--accent' : ''}">${esc(x.tag)}</span>` : ''}</span>
      ${x.focus.length ? regionDots(x.focus.slice(0, 4), heat) : ''}
      <span class="muted small">${x.n ? exCount(x.n) : `${x.focus.length} muscle groups`} · ${x.last ? `Last done ${daysAgo(x.last)}` : 'Not done yet'}</span>
      <span class="pick__go">Start ›</span></button></li>`).join('')}</ul></section>`;
}

// ---------- Train: every exercise, right there ----------
function exList() {
  if (!LIB) return '<p class="muted" id="ex-list">Loading exercises…</p>';
  const ok = new Set(['bw', ...equip()]), q = (ui.exQ || '').trim().toLowerCase(), r = ui.exR || '';
  const all = LIB.filter((x) => ok.has(x.e) && (!r || x.p.includes(r)) && (!q || x.n.toLowerCase().includes(q)));
  const n = ui.exN || 24;
  return `<div id="ex-list">${all.length ? `<ul class="list">${all.slice(0, n).map(exRow).join('')}</ul>
    ${all.length > n ? `<button class="btn btn--block" data-a="ex-more">Show more (${all.length - n} left)</button>` : ''}`
    : `<div class="card empty"><p>No exercises match${q ? ` “${esc(q)}”` : ''} with ${esc(eqName().toLowerCase())}.</p></div>`}</div>`;
}
function allExercises() {
  const r = ui.exR || '';
  return `<section class="stack-s" aria-label="All exercises"><div class="sec-head"><h2 class="h-sec">All exercises</h2><span class="muted small">${esc(eqName())}</span></div>
    <input class="in" type="search" placeholder="Search exercises" aria-label="Search exercises" data-f="ex-q" value="${esc(ui.exQ || '')}" id="ex-q">
    <div class="chips-scroll" role="group" aria-label="Muscle">${[['', 'All'], ...REGIONS.map((x) => [x.id, x.name])].map(([id, name]) => `<button class="chip chip--btn ${r === id ? 'is-on' : ''}" aria-pressed="${r === id}" data-a="ex-r" data-id="${id}">${esc(name)}</button>`).join('')}</div>
    ${exList()}</section>`;
}

// ---------- workout groups ----------
// A named set of saved sessions. Start any one, or schedule the whole group as your plan.
const findGroup = (id) => S.groups.find((g) => g.id === id);
function groupsSection() {
  const mine = S.groups.map((g) => {
    const rs = groupRoutines(g, S.routines);
    return `<li><button class="card row-btn" data-a="go-group" data-id="${g.id}"><span><b>${esc(g.name)}</b>${S.plan?.groupId === g.id ? ' <span class="chip chip--accent">Scheduled</span>' : ''}<br><span class="muted small">${rs.length} ${rs.length === 1 ? 'workout' : 'workouts'}${rs.length ? ` · ${esc(rs.map((r) => r.name).join(', '))}` : ''}</span></span><span aria-hidden="true">›</span></button></li>`;
  });
  return `<section class="stack-s"><div class="sec-head"><h2 class="h-sec">Your workout groups</h2><button class="btn btn--quiet" data-a="group-new">New group</button></div>
    ${mine.length ? `<ul class="list">${mine.join('')}</ul>` : '<p class="muted small">Group a few saved workouts, then schedule the whole group across your week.</p>'}</section>`;
}

function scheduleGroup(g) {
  const dr = ui.gdraft;
  if (!groupRoutines(g, S.routines).length) return toast('Add a workout to the group first.');
  if (!dr.days.length) return toast('Pick at least one training day.');
  const go2 = () => {
    g.days = [...dr.days];
    S.plan = groupPlan(g, S.routines, { id: uid(), start: todayKey(), days: dr.days, weeks: dr.weeks });
    save(); if (!LIB) loadLib();
    ui.stack = [{ tab: 'plan' }, { name: 'schedule' }]; render(true); toast(`${g.name} scheduled. Your first workout is on Train.`);
  };
  return S.plan ? confirmSheet('Replace your plan?', 'Your workouts stay in your history.', 'Replace', go2) : go2();
}

function viewGroup(id) {
  const g = findGroup(id);
  if (!g) return viewPlanTab();
  const map = exById(), rs = groupRoutines(g, S.routines), heat = heatNow();
  if (ui.gdraft?.id !== id) ui.gdraft = { id, days: [...(g.days || DEFAULT_DAYS[Math.min(6, Math.max(2, rs.length))])], weeks: 8 };
  const dr = ui.gdraft;
  const others = S.routines.filter((r) => !g.routineIds.includes(r.id));
  return `${header('Workout group', { backBtn: true })}<main class="wrap stack">
    <label class="field"><span>Name</span><input class="in" data-f="g-name" data-id="${id}" value="${esc(g.name)}" id="g-name"></label>
    <section class="stack-s"><h2 class="h-sec">Workouts</h2>
      ${rs.length ? '' : '<div class="card empty"><p>No workouts yet. Add saved sessions below.</p></div>'}
      <ul class="list">${rs.map((r, i) => `<li class="card stack-s"><div class="sec-head"><b>${esc(r.name)}</b>
        <span class="row-tight">${i > 0 ? `<button class="btn btn--sq" data-a="g-move" data-id="${id}" data-i="${i}" data-d="-1" aria-label="Move up">↑</button>` : ''}${i < rs.length - 1 ? `<button class="btn btn--sq" data-a="g-move" data-id="${id}" data-i="${i}" data-d="1" aria-label="Move down">↓</button>` : ''}<button class="btn btn--sq danger" data-a="g-remove" data-id="${id}" data-r="${r.id}" aria-label="Remove from group">✕</button></span></div>
        ${regionDots(routineFocus(r), heat)}
        <p class="small clamp">${esc(r.items.map((it) => map[it.exId]?.name).filter(Boolean).join(', '))}</p>
        <div class="grid2"><button class="btn btn--primary" data-a="start" data-id="${r.id}">Start</button><button class="btn" data-a="edit-routine" data-id="${r.id}">Edit</button></div></li>`).join('')}</ul>
      ${others.length ? `<details class="more card"><summary class="h-sec">Add a saved session</summary><ul class="list more__in">${others.map((r) => `<li><button class="card row-btn" data-a="g-add" data-id="${id}" data-r="${r.id}"><span><b>${esc(r.name)}</b><br><span class="muted small">${exCount(r.items.length)}</span></span><span aria-hidden="true">+</span></button></li>`).join('')}</ul></details>` : ''}
      <button class="btn btn--block" data-a="g-new-routine" data-id="${id}">New workout in this group</button></section>
    <section class="card stack-s"><h2 class="h-sec">Schedule the whole group</h2>
      <p class="muted small">The workouts take turns on the days you pick. A missed day doesn't skip one.</p>
      <div class="field"><span>Which days</span><div class="seg seg--wrap" role="group" aria-label="Training days">${[1, 2, 3, 4, 5, 6, 0].map((w) => `<button class="seg__b seg__b--day ${dr.days.includes(w) ? 'is-on' : ''}" aria-pressed="${dr.days.includes(w)}" data-a="g-day" data-v="${w}">${WD[w]}</button>`).join('')}</div></div>
      <div class="field"><span>How long</span><div class="seg seg--wrap" role="group" aria-label="Weeks">${[4, 8, 12, 16].map((n) => `<button class="seg__b ${dr.weeks === n ? 'is-on' : ''}" aria-pressed="${dr.weeks === n}" data-a="g-weeks" data-v="${n}">${n} weeks</button>`).join('')}</div></div>
      <button class="btn btn--primary btn--block" data-a="g-schedule" data-id="${id}">${S.plan?.groupId === id ? 'Reschedule' : 'Schedule this group'}</button></section>
    <button class="btn btn--quiet danger" data-a="g-delete" data-id="${id}">Delete group (keeps its workouts)</button>
  </main>`;
}

// ---------- Plan tab ----------
// The list of plans, then one exercise grid: a plan's own exercises, or the whole library when you
// build your own (browse.js). Filters sit in a pop-up. Use the plan: start now, or schedule it.
const libOf = (ref) => LIB_BY[ref] || LIB_BY[STARTER_LIB[ref]] || LIB_BY[exById()[ref]?.lib] || null;
const nameOfRef = (ref) => exById()[ref]?.name || libOf(ref)?.n || refName(ref);
const tplEquip = (t) => (t.equip === 'gym' ? 'Full gym' : 'No equipment');
const dayList = (days) => days.slice().sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((w) => WD[w]).join(' · ');
const pic = (x, cls) => (x?.img ? `<img class="${cls}" crossorigin="anonymous" loading="lazy" decoding="async" src="${img(x, 0)}" alt="">`
  : x ? `<span class="${cls} thumb--fig">${figure(['traps', 'lats', 'lowerback', 'glutes', 'hamstrings', 'triceps'].includes(x.p[0]) ? 'back' : 'front', { hits: x })}</span>`
  : `<span class="${cls}"></span>`);
const regionsTxt = (ids) => ids.map((r) => REGION[r]?.name).filter(Boolean).join(', ');

function planCard(t) {
  return `<li><button class="card plan-card" data-a="go-browse-plan" data-id="${t.id}">
    <span class="mosaic" aria-hidden="true">${coverRefs(t).map((ref) => pic(libOf(ref), 'mosaic__i')).join('')}</span>
    <span class="plan-card__t"><b>${esc(t.name)}</b><span class="muted small">${t.days.length} days · ${tplEquip(t)} · ${t.sessions.length} workouts</span><span class="small">${esc(t.blurb)}</span></span></button></li>`;
}

function currentPlan() {
  if (!S.plan) return '';
  const days = schedule(S.plan, planDone(), todayKey());
  const up = days.find((x) => x.state === 'today' || x.state === 'planned');
  const wk = weekStart(Date.now());
  const weekN = Math.max(1, Math.floor((new Date(wk + 'T12:00') - new Date(weekStart(S.plan.start + 'T12:00') + 'T12:00')) / 604800000) + 1);
  const upSes = up ? S.plan.sessions[up.session] : null;
  return `<section class="card stack-s cur-plan">
    <button class="cur-plan__open" data-a="go-schedule"><span><span class="small-caps">Your plan · week ${Math.min(weekN, S.plan.weeks)} of ${S.plan.weeks}</span><br><b>${esc(S.plan.name)}</b>
      ${upSes ? `<br><span class="muted small">${up.state === 'today' ? 'Today' : `Next · ${esc(fmtDate(up.date + 'T12:00', { weekday: 'long' }))}`}: ${esc(upSes.name)}</span>` : ''}</span><span aria-hidden="true">›</span></button>
    ${upSes && up.state === 'today' ? `<button class="btn btn--primary btn--block" data-a="plan-start" data-i="${up.session}">Start ${esc(upSes.name)}</button>` : ''}</section>`;
}

function viewPlanTab() {
  if (!LIB) loadLib();
  const gym = ui.eq !== 'none';
  const order = [...PLANS].sort((a, b) => ((a.equip === 'gym') === gym ? -1 : 1) - ((b.equip === 'gym') === gym ? -1 : 1));
  return `${header('Plan')}
  <main class="wrap stack">
    <div class="grid2"><button class="btn btn--primary" data-a="go-build">+ Build your own</button><button class="btn" data-a="go-plan-build">Describe it (AI)</button></div>
    ${currentPlan()}
    <section class="stack-s"><h2 class="h-sec">Plans</h2><ul class="list">${[...order, ...GROUPS].map(planCard).join('')}</ul></section>
    ${groupsSection()}
    ${S.plan ? `<button class="btn btn--quiet danger" data-a="plan-end">End current plan (${esc(S.plan.name)})</button>` : ''}
  </main>`;
}

// One exercise in the grid. Building: a + to add it to the workout you're on. Tap the picture for a closer look.
function tile(x, { sub, add = false } = {}) {
  if (!x) return '';
  const on = add && inWorkout(ui.bd, x.id);
  return `<li class="ptile"><button class="ptile__main" data-a="look" data-id="${esc(x.id)}">${pic(x, 'ptile__img')}
      <b class="ptile__n">${esc(sub?.name || x.n)}</b><span class="muted small">${esc(sub?.line || `${REGION[x.p[0]]?.name || ''} · ${EQUIP_NAME[x.e]}`)}</span></button>
    ${add ? `<button class="ptile__add ${on ? 'is-on' : ''}" data-a="b-add" data-id="${esc(x.id)}" aria-pressed="${on}" aria-label="${on ? 'Remove' : 'Add'} ${esc(x.n)} ${on ? 'from' : 'to'} ${esc(ui.bd.workouts[ui.bd.cur].name)}">${on ? '✓' : '+'}</button>` : ''}</li>`;
}

function viewBrowse(v) {
  if (!LIB) { loadLib(); return `${header(v.plan ? esc(TPL[v.plan]?.name || 'Plan') : 'Build a plan', { backBtn: true })}<main class="wrap"><p class="muted">Loading exercises…</p></main>`; }
  return v.plan ? browsePlan(v.plan) : browseBuild();
}

function browsePlan(id) {
  const t = TPL[id];
  if (!t) return viewPlanTab();
  if (ui.bSes?.id !== id) ui.bSes = { id, i: 0 };
  const i = Math.min(ui.bSes.i, t.sessions.length - 1), ses = t.sessions[i];
  return `${header(esc(t.name), { backBtn: true })}
  <main class="wrap stack-s">
    <p class="muted small">${dayList(t.days)} · ${tplEquip(t)}</p>
    <p class="small">${esc(t.blurb)}</p>
    <div class="seg seg--fill" role="group" aria-label="Workouts">${t.sessions.map((s, k) => `<button class="seg__b ${k === i ? 'is-on' : ''}" aria-pressed="${k === i}" data-a="b-ses" data-i="${k}">${esc(s.name)}</button>`).join('')}</div>
    <ul class="pgrid">${ses.items.map((it) => tile(libOf(it.ref), { sub: { name: nameOfRef(it.ref), line: `${setsFor(it.sets, S.settings.intensity)} sets · ${regionsTxt(libOf(it.ref)?.p || [])}` } })).join('')}</ul>
    <div class="tray"><button class="btn btn--primary btn--block btn--big" data-a="when" data-src="tpl" data-id="${t.id}">Use this plan</button></div>
  </main>`;
}

// What the filters mean right now: "What I have" follows the equipment switch at the top.
const bf = () => (ui.bf ||= { ...NO_FILTER, mine: true });
const bfEffective = () => { const f = bf(); return { ...f, equip: f.mine ? equip() : f.equip }; };
const LIB_TYPES = () => [...new Set(LIB.map((x) => x.c))].sort();
const cap1 = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function browseGrid() {
  const all = filterLib(LIB, bfEffective()), n = ui.bN || 24;
  return `<div id="b-grid" class="stack-s"><p class="muted small">${all.length} ${all.length === 1 ? 'exercise' : 'exercises'}${bf().mine ? ` · ${esc(eqName())}` : ''}</p>
    ${all.length ? `<ul class="pgrid">${all.slice(0, n).map((x) => tile(x, { add: true })).join('')}</ul>
    ${all.length > n ? `<button class="btn btn--block" data-a="b-more">Show more (${all.length - n} left)</button>` : ''}`
    : '<div class="card empty"><p>Nothing matches. Clear a filter or two.</p></div>'}</div>`;
}

function browseBuild() {
  const d = (ui.bd ||= newDraft()), f = bf(), w = d.workouts[d.cur];
  const chips = [
    ...f.muscles.map((r) => [REGION[r]?.name, 'muscle', r]),
    ...(f.mine ? [] : [[f.equip ? EQUIP_NAME[f.equip[0]] : 'Any equipment', 'equip', '']]),
    ...(f.level ? [[LEVEL[f.level], 'level', '']] : []),
    ...(f.type ? [[cap1(f.type), 'type', '']] : []),
  ];
  const n = filterCount(f, f.mine);
  return `${header('Build a plan', { backBtn: true })}
  <main class="wrap stack-s">
    <div class="sec-head"><span class="muted small">Adding to</span><button class="chip chip--btn is-on" data-a="b-wsheet">${esc(w.name)} ▾</button></div>
    <input class="in" type="search" placeholder="Search ${LIB.length} exercises" aria-label="Search exercises" data-f="b-q" value="${esc(f.q)}" id="b-q">
    <div class="chips-scroll" role="group" aria-label="Filters"><button class="chip chip--btn ${n ? 'is-on' : ''}" data-a="b-filter">Filters${n ? ` · ${n}` : ''}</button>
      ${chips.map(([label, k, v]) => `<button class="chip chip--btn" data-a="b-clear" data-k="${k}" data-v="${v}" aria-label="Remove filter ${esc(label)}">${esc(label)} ✕</button>`).join('')}</div>
    ${browseGrid()}
    <button class="btn btn--quiet" data-a="go-plan-build">Rather describe it? Ask the AI coach</button>
    ${draftSize(d) ? `<div class="tray tray--bar"><span class="grow"><b>${esc(w.name)}</b><br><span class="muted small">${exCount(w.items.length)}${d.workouts.length > 1 ? ` · ${exCount(draftSize(d))} in all` : ''}</span></span><button class="btn btn--primary" data-a="go-review">Review ›</button></div>` : ''}
  </main>`;
}

function filterPop() {
  const f = bf(), el = document.getElementById('sheet');
  const count = filterLib(LIB, bfEffective()).length;
  const opt = (v, label, cur) => `<option value="${esc(v)}" ${String(cur) === String(v) ? 'selected' : ''}>${esc(label)}</option>`;
  el.className = 'sheet sheet--center';
  el.innerHTML = `<div class="sheet__card pop" role="dialog" aria-modal="true" aria-labelledby="pop-t">
    <div class="sec-head"><h2 id="pop-t" class="h-sec">Filter</h2><button class="btn btn--sq" data-a="b-fshow" aria-label="Close">✕</button></div>
    <span class="small-caps">Muscle</span>
    <div class="row pop__chips">${REGIONS.map((r) => `<button class="chip chip--btn ${f.muscles.includes(r.id) ? 'is-on' : ''}" aria-pressed="${f.muscles.includes(r.id)}" data-a="b-fm" data-id="${r.id}">${esc(r.name)}</button>`).join('')}</div>
    <div class="grid2">
      <label class="field"><span>Equipment</span><select class="in" data-f="b-fe">${opt('mine', 'What I have', f.mine ? 'mine' : f.equip?.[0] || 'any')}${opt('any', 'Any', f.mine ? 'mine' : f.equip?.[0] || 'any')}${EQUIPMENT.map((e) => opt(e.id, e.name, f.mine ? 'mine' : f.equip?.[0] || 'any')).join('')}</select></label>
      <label class="field"><span>Level</span><select class="in" data-f="b-fl">${[0, 1, 2, 3].map((l) => opt(l, l ? LEVEL[l] : 'Any', f.level)).join('')}</select></label>
    </div>
    <label class="field"><span>Type</span><select class="in" data-f="b-ft">${opt('', 'Any', f.type)}${LIB_TYPES().map((c) => opt(c, cap1(c), f.type)).join('')}</select></label>
    <div class="grid2"><button class="btn" data-a="b-fclear">Clear</button><button class="btn btn--primary" data-a="b-fshow">Show ${count}</button></div>
  </div>`;
  el.hidden = false;
}

function workoutSheet() {
  const d = ui.bd, el = document.getElementById('sheet');
  el.innerHTML = `<div class="sheet__card" role="dialog" aria-modal="true" aria-labelledby="ws-t">
    <h2 id="ws-t" class="h-sec">Add exercises to…</h2>
    <ul class="list">${d.workouts.map((w, i) => `<li><button class="card row-btn ${i === d.cur ? 'is-today' : ''}" data-a="b-wpick" data-i="${i}"><span><b>${esc(w.name)}</b><br><span class="muted small">${exCount(w.items.length)}</span></span><span aria-hidden="true">${i === d.cur ? '✓' : ''}</span></button></li>`).join('')}</ul>
    <div class="row-end"><button class="btn" data-a="sheet-no">Cancel</button><button class="btn btn--primary" data-a="b-wnew">New workout</button></div></div>`;
  el.hidden = false;
}

// A closer look: the moving picture, what it works, how to do it, and moves like it.
function viewLook(id, mode) {
  if (!LIB) { loadLib(); return `${header('Exercise', { backBtn: true })}<main class="wrap"><p class="muted">Loading…</p></main>`; }
  const x = LIB_BY[id];
  if (!x) return viewPlanTab();
  const build = mode === 'build' && ui.bd, on = build && inWorkout(ui.bd, id), sets = ui.lookSets || 3;
  const alike = similar(LIB, x, bf().mine ? equip() : null);
  return `${header('Exercise', { backBtn: true })}
  <main class="wrap stack">
    ${x.img ? flip(x) : '<div class="card noimg"><p class="muted small">No photos for this one. Follow the steps below.</p></div>'}
    <div class="stack-s"><h2 class="hero-card__t">${esc(x.n)}</h2>
      <div class="row">${x.p.map((r) => `<span class="chip chip--accent">${esc(REGION[r]?.name || r)}</span>`).join('')}${x.s.map((r) => `<span class="chip">${esc(REGION[r]?.name || r)}</span>`).join('')}
        <span class="chip">${esc(EQUIP_NAME[x.e])}</span><span class="chip">${LEVEL[x.l]}</span></div></div>
    ${x.how?.length ? `<section class="stack-s"><h2 class="h-sec">How to do it</h2><ol class="steps">${x.how.map((t) => `<li>${esc(t)}</li>`).join('')}</ol></section>` : ''}
    ${alike.length ? `<section class="stack-s"><h2 class="h-sec">Similar</h2><ul class="alike">${alike.map((y) => `<li><button class="alike__b" data-a="look" data-id="${esc(y.id)}">${pic(y, 'alike__img')}<span class="small">${esc(y.n)}</span></button></li>`).join('')}</ul></section>` : ''}
    ${build ? `<div class="tray tray--bar">${on ? `<span class="grow small">In ${esc(ui.bd.workouts[ui.bd.cur].name)}</span><button class="btn" data-a="b-add" data-id="${esc(id)}">Remove</button>`
      : `<span class="stepper"><button class="btn btn--sq" data-a="b-lsets" data-d="-1" aria-label="Fewer sets">−</button><b>${sets} sets</b><button class="btn btn--sq" data-a="b-lsets" data-d="1" aria-label="More sets">+</button></span>
        <button class="btn btn--primary grow" data-a="b-add" data-id="${esc(id)}" data-sets="${sets}">Add to ${esc(ui.bd.workouts[ui.bd.cur].name)}</button>`}</div>` : ''}
  </main>`;
}

// Review what you built: name it, order it, set the sets, add workouts. Then start or schedule it.
function viewReview() {
  const d = ui.bd;
  if (!d) return viewPlanTab();
  const w = d.workouts[d.cur];
  return `${header('Review', { backBtn: true })}
  <main class="wrap stack-s">
    <label class="field"><span>Plan name</span><input class="in" data-f="bd-name" value="${esc(d.name)}" id="bd-name" autocomplete="off"></label>
    <div class="row">${d.workouts.map((x, i) => `<button class="chip chip--btn ${i === d.cur ? 'is-on' : ''}" aria-pressed="${i === d.cur}" data-a="bd-w" data-i="${i}">${esc(x.name)}</button>`).join('')}
      <button class="chip chip--btn" data-a="bd-add-w">+ Add workout</button></div>
    ${w.items.length ? `<ul class="list">${w.items.map((it, i) => { const x = LIB_BY[it.id]; return `<li class="card rev">
      ${pic(x, 'rev__img')}<b class="rev__n">${esc(x?.n || exById()[it.exId]?.name || 'Exercise')}</b>
      <span class="stepper"><button class="btn btn--sq" data-a="bd-sets" data-i="${i}" data-d="-1" aria-label="Fewer sets">−</button><span class="num">${it.sets}</span><button class="btn btn--sq" data-a="bd-sets" data-i="${i}" data-d="1" aria-label="More sets">+</button></span>
      <span class="row-tight">${i > 0 ? `<button class="btn btn--sq" data-a="bd-move" data-i="${i}" data-d="-1" aria-label="Move up">↑</button>` : ''}${i < w.items.length - 1 ? `<button class="btn btn--sq" data-a="bd-move" data-i="${i}" data-d="1" aria-label="Move down">↓</button>` : ''}<button class="btn btn--sq danger" data-a="bd-del" data-i="${i}" aria-label="Remove">✕</button></span></li>`; }).join('')}</ul>`
      : `<div class="card empty"><p>No exercises in ${esc(w.name)} yet.</p></div>`}
    <button class="btn btn--block btn--dash" data-a="bd-browse">+ Add exercises</button>
    ${d.workouts.length > 1 ? `<button class="btn btn--quiet danger" data-a="bd-del-w">Remove ${esc(w.name)}</button>` : ''}
    <div class="tray grid2"><button class="btn btn--big" data-a="when" data-src="draft" data-m="schedule">Schedule</button><button class="btn btn--primary btn--big" data-a="when" data-src="draft" data-m="now">Do it now</button></div>
  </main>`;
}

// Start now, or pick days and how long. Either way it becomes your plan.
function whenSheet() {
  const w = ui.when, el = document.getElementById('sheet');
  const names = w.src === 'tpl' ? TPL[w.id].sessions.map((s) => s.name) : filledWorkouts(ui.bd).map((x) => x.name);
  const replacing = S.plan ? `<p class="small">This replaces ${esc(S.plan.name)}. Your workouts stay in your history.</p>` : '';
  el.className = 'sheet';
  el.innerHTML = `<div class="sheet__card" role="dialog" aria-modal="true" aria-labelledby="when-t">
    <div class="sec-head"><h2 id="when-t" class="h-sec">When do you want to start?</h2><button class="btn btn--quiet" data-a="sheet-no">Close</button></div>
    <div class="grid2" role="group" aria-label="When">
      <button class="when ${w.mode === 'now' ? 'is-on' : ''}" aria-pressed="${w.mode === 'now'}" data-a="when-mode" data-v="now"><b>Now</b><span class="small">Start a workout today</span></button>
      <button class="when ${w.mode === 'schedule' ? 'is-on' : ''}" aria-pressed="${w.mode === 'schedule'}" data-a="when-mode" data-v="schedule"><b>Schedule</b><span class="small">Pick days and weeks</span></button></div>
    ${w.mode === 'now' ? `<div class="field"><span>Which workout</span><div class="seg seg--wrap" role="group" aria-label="Workout">${names.map((n, i) => `<button class="seg__b ${w.idx === i ? 'is-on' : ''}" aria-pressed="${w.idx === i}" data-a="when-idx" data-i="${i}">${esc(n)}</button>`).join('')}</div>
        <span class="muted small">The plan starts today on ${dayList(w.days)}.</span></div>${replacing}
      <button class="btn btn--primary btn--block btn--big" data-a="when-go">Start ${esc(names[w.idx] || '')}</button>`
    : `<div class="field"><span>Train on</span><div class="seg seg--wrap" role="group" aria-label="Training days">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<button class="seg__b seg__b--day ${w.days.includes(d) ? 'is-on' : ''}" aria-pressed="${w.days.includes(d)}" data-a="when-day" data-v="${d}">${WD[d]}</button>`).join('')}</div></div>
      <div class="field"><span>How long</span><div class="seg seg--wrap" role="group" aria-label="Weeks">${[4, 8, 12, 16].map((n) => `<button class="seg__b ${w.weeks === n ? 'is-on' : ''}" aria-pressed="${w.weeks === n}" data-a="when-weeks" data-v="${n}">${n} weeks</button>`).join('')}</div>
        <span class="muted small">${w.days.length} ${w.days.length === 1 ? 'day' : 'days'} a week for ${w.weeks} weeks.</span></div>${replacing}
      <button class="btn btn--primary btn--block btn--big" data-a="when-go" ${w.days.length ? '' : 'disabled'}>Schedule plan</button>`}
  </div>`;
  el.hidden = false;
}

function openWhen(src, id, mode = 'schedule') {
  if (src === 'draft') {
    const n = filledWorkouts(ui.bd || newDraft()).length;
    if (!n) return toast('Add an exercise first.');
    ui.when = { src, mode, days: [...DEFAULT_DAYS[Math.max(2, Math.min(6, n))]], weeks: 8, idx: 0 };
  } else ui.when = { src, id, mode, days: [...TPL[id].days], weeks: 8, idx: 0 };
  whenSheet();
}

// A day from your history, loaded into the builder's review: add to it, then start or schedule it.
async function sessionToPlan(sid) {
  const s = findSession(sid);
  if (!s) return;
  if (!LIB) await loadLib();
  const map = exById(), generic = ['Workout', 'Quick sets'].includes(s.name);
  const name = generic ? `${fmtDate(s.date, { month: 'short', day: 'numeric' })} workout` : s.name;
  const load = () => {
    ui.bd = draftFromSession(name, s.entries, (e) => {
      const ex = !e.slot && map[e.exId];
      if (!ex) return null;
      const sets = e.cardio ? 1 : Math.max(1, workingSets(e).length || e.sets?.length || 3);
      const lib = libIdOf(ex);
      return lib && LIB_BY[lib] ? { id: lib, sets } : { id: `ex:${ex.id}`, exId: ex.id, sets };
    });
    ui.stack = [{ tab: 'plan' }, { name: 'plan-review' }]; render(true);
    toast('Loaded. Add more workouts if you like, then schedule it or start it.');
  };
  return ui.bd && draftSize(ui.bd) ? confirmSheet('Replace the plan you were building?', `${ui.bd.name} has ${exCount(draftSize(ui.bd))} that haven't been saved.`, 'Replace', load) : load();
}

// The plan you built becomes saved workouts, a group, and your plan.
async function draftToPlan(days, weeks, now) {
  if (!LIB) await loadLib();
  if (!LIB) return toast('Could not load the exercise library. Check your connection and try again.');
  const d = ui.bd, name = d.name.trim() || 'My plan';
  const ws = filledWorkouts(d);
  const made = ws.map((w) => ({ id: uid(), name: ws.length === 1 ? name : `${name}: ${w.name}`, items: w.items.filter((it) => (it.exId ? exById()[it.exId] : LIB_BY[it.id])).map((it) => ({ exId: it.exId || ensureExercise(it.id).id, sets: it.sets })) }));
  S.routines.push(...made);
  const g = { id: uid(), name, routineIds: made.map((r) => r.id), days: [...days] };
  S.groups.push(g);
  S.plan = groupPlan(g, S.routines, { id: uid(), start: todayKey(), days, weeks });
  ui.bd = null; save();
  if (now != null) return startPlanSession(now);
  ui.stack = [{ tab: 'plan' }, { name: 'schedule' }]; render(true);
  toast(`${name} scheduled. Your first workout is on Train.`);
}

// Log tab: history and progress behind one switch.
function viewLog() {
  const seg = ui.logSeg === 'progress' ? 'progress' : 'history';
  const sw = `<div class="wrap log-seg"><div class="seg" role="group" aria-label="Log view">${[['history', 'History'], ['progress', 'Progress']].map(([k, l]) => `<button class="seg__b ${seg === k ? 'is-on' : ''}" aria-pressed="${seg === k}" data-a="log-seg" data-v="${k}">${l}</button>`).join('')}</div></div>`;
  const head = `${header('Log')}${sw}`;
  return seg === 'progress' ? viewProgress(head) : viewHistory(head);
}

function viewPlanBuild() {
  const d = (ui.draft ||= { goal: 'muscle', perWeek: 3, weeks: 8, split: 'full', days: [...DEFAULT_DAYS[3]], intensity: GOALS.muscle.intensity });
  const seg = (name, opts, cur, attr) => `<div class="seg seg--wrap" role="group" aria-label="${esc(name)}">${opts.map(([v, label]) => `<button class="seg__b ${String(cur) === String(v) ? 'is-on' : ''}" aria-pressed="${String(cur) === String(v)}" data-a="draft" data-k="${attr}" data-v="${v}">${esc(label)}</button>`).join('')}</div>`;
  const split = SPLITS[d.split];
  const heat = heatNow();
  return `${header('AI plan builder', { backBtn: true })}
  <main class="wrap stack">
    <section class="card stack-s"><h2 class="h-sec">1. Your equipment</h2><p class="muted small">Plans only use what you have.</p><div class="row">${eqSwitch()}<button class="btn btn--quiet" data-a="go-equip">Edit list</button></div></section>
    ${aiForm({ label: '2. Tell the AI the plan you want', placeholder: 'Days a week, how long, goal, injuries, what you like…', ideas: PLAN_IDEAS, eq: false })}
    ${ui.ai?.result ? aiResult(ui.ai.result) : ''}
    <details class="card more stack-s"><summary class="h-sec">Or build it yourself (optional)</summary>
    <div class="stack">
    <section class="stack-s"><h2 class="h-sec">Goal</h2>${seg('Goal', Object.entries(GOALS).map(([k, g]) => [k, g.name]), d.goal, 'goal')}<p class="muted small">${esc(GOALS[d.goal].tip)}</p></section>
    <section class="stack-s"><h2 class="h-sec">Days per week</h2>${seg('Days per week', [2, 3, 4, 5, 6].map((n) => [n, n]), d.perWeek, 'perWeek')}
      <div class="field"><span>Which days</span><div class="seg seg--wrap" role="group" aria-label="Training days">${[1, 2, 3, 4, 5, 6, 0].map((w) => `<button class="seg__b seg__b--day ${d.days.includes(w) ? 'is-on' : ''}" aria-pressed="${d.days.includes(w)}" data-a="draft-day" data-v="${w}">${WD[w]}</button>`).join('')}</div></div></section>
    <section class="stack-s"><h2 class="h-sec">How long</h2>${seg('Weeks', [4, 8, 12, 16].map((n) => [n, `${n} weeks`]), d.weeks, 'weeks')}</section>
    <section class="stack-s"><h2 class="h-sec">Session style</h2>${seg('Split', Object.entries(SPLITS).map(([k, x]) => [k, x.name]), d.split, 'split')}
      <p class="muted small">${esc(split.blurb)}</p>
      <ul class="plain">${split.sessions.map((x) => `<li class="stack-s"><b>${esc(x.name)}</b>${regionDots([...new Set(x.focus)], heat)}</li>`).join('')}</ul></section>
    <section class="stack-s"><h2 class="h-sec">Base intensity</h2>${seg('Intensity', Object.entries(INTENSITY).map(([k, x]) => [k, x.name]), d.intensity, 'intensity')}
      <p class="muted small">${INTENSITY[d.intensity].sets} sets per exercise. ${esc(INTENSITY[d.intensity].tip)}</p></section>
    <button class="btn btn--primary btn--block" data-a="plan-create">Start this plan</button>
    </div></details>
  </main>`;
}

function viewSchedule() {
  if (!S.plan) return viewPlanTab();
  const days = schedule(S.plan, planDone(), todayKey()), heat = heatNow();
  const weeks = {};
  for (const x of days) (weeks[weekStart(x.date + 'T12:00')] ||= []).push(x);
  const STATE = { done: ['up', '✓ Done'], missed: ['warn', 'Missed'], today: ['accent', 'Today'], planned: ['', ''] };
  const doneN = days.filter((x) => x.state === 'done').length;
  return `${header('Schedule', { backBtn: true, action: '<button class="btn btn--quiet" data-a="go-plans">Change</button>' })}
  <main class="wrap stack">
    <section class="card stack-s"><h2 class="h-sec">${esc(S.plan.name)}</h2>
      <p class="muted small">${esc(GOALS[S.plan.goal]?.name || '')} · ${S.plan.weeks} weeks · ${S.plan.days.slice().sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((w) => WD[w]).join(', ')} · ${esc(INTENSITY[S.settings.intensity].name)}</p>
      <div class="progress"><span style="width:${Math.round((doneN / Math.max(1, days.length)) * 100)}%"></span></div>
      <p class="small">${doneN} of ${days.length} sessions done</p></section>
    ${Object.entries(weeks).map(([wk, list], wi) => `<section class="stack-s"><h2 class="h-sec small-caps">Week ${wi + 1} · ${esc(fmtDate(wk + 'T12:00', { month: 'short', day: 'numeric' }))}</h2>
      <ul class="list">${list.map((x) => {
        const ses = x.session != null ? S.plan.sessions[x.session] : null;
        const [cls, label] = STATE[x.state];
        return `<li class="card sched ${x.state === 'today' ? 'is-today' : ''} ${x.state === 'missed' ? 'is-missed' : ''}">
          <span class="sched__d"><b>${WD[new Date(x.date + 'T12:00').getDay()]}</b><span class="muted small">${esc(fmtDate(x.date + 'T12:00', { month: 'short', day: 'numeric' }))}</span></span>
          <span class="sched__m"><b>${ses ? esc(ses.name) : 'Missed'}</b>${ses ? regionDots(focusOf(ses, exOfRef), heat) : ''}</span>
          ${label ? `<span class="chip chip--${cls}">${label}</span>` : ''}
          ${x.state === 'today' ? `<button class="btn btn--primary" data-a="plan-start" data-i="${x.session}">Start</button>` : ''}</li>`;
      }).join('')}</ul></section>`).join('')}
  </main>`;
}

// Exercises for a muscle-group slot: ones you've done (most recent first), then library moves.
function slotPicks(session, r) {
  const ok = new Set(['bw', ...equip()]);
  const inUse = new Set(session.entries.map((e) => e.exId).filter(Boolean));
  const usedLib = new Set([...inUse].map((id) => libIdOf(exById()[id])).filter(Boolean));
  const lastUse = (e) => exerciseHistory(S.sessions, e.id)[0]?.session.date || '';
  const mine = S.exercises.filter((e) => !inUse.has(e.id) && e.kind !== 'cardio' && hitsOf(e).p.includes(r) && (!libIdOf(e) || !LIB_BY[libIdOf(e)] || ok.has(LIB_BY[libIdOf(e)].e)) && lastUse(e))
    .sort((a, b) => (lastUse(a) < lastUse(b) ? 1 : -1));
  const taken = new Set([...inUse, ...usedLib, ...mine.map((e) => e.id), ...mine.map(libIdOf)]);
  // Then the moves the ready-made plans use (hand-picked), then the rest of the library:
  // strength moves with photos first, easiest first.
  const curated = [];
  for (const ref of PLAN_REFS) {
    const own = exById()[ref], x = LIB_BY[own ? libIdOf(own) : ref];
    if (taken.has(ref) || (own && taken.has(libIdOf(own))) || !x || !ok.has(x.e) || !(own ? hitsOf(own) : x).p.includes(r)) continue;
    curated.push(own ? { kind: 'ex', id: own.id, n: own.name, sub: EQUIP_NAME[x.e] } : { kind: 'lib', id: x.id, n: x.n, sub: EQUIP_NAME[x.e] });
    taken.add(ref); taken.add(x.id);
  }
  const rank = (x) => (x.c === 'strength' ? 0 : 2) + (x.img ? 0 : 1);
  const lib = LIB ? exercisesFor(LIB, r, equip()).filter((x) => x.p.includes(r) && !taken.has(x.id)).sort((a, b) => rank(a) - rank(b) || a.l - b.l) : [];
  const more = [...curated, ...lib.map((x) => ({ kind: 'lib', id: x.id, n: x.n, sub: EQUIP_NAME[x.e] }))];
  return [...mine.slice(0, 2).map((e) => ({ kind: 'ex', id: e.id, n: e.name, sub: 'Done before' })), ...more.slice(0, 4 - Math.min(2, mine.length))];
}
const PLAN_REFS = [...new Set(PLANS.flatMap((p) => p.sessions.flatMap((x) => x.items.map((it) => it.ref))))];

// A plan slot: one muscle group with nothing picked yet (no match for the equipment).
function slotCard(session, entry) {
  const r = entry.slot, picks = slotPicks(session, r);
  if (!LIB) loadLib();
  return `<article class="card ex slot" id="e-${entry.id}">
    <div class="ex__head"><div><span class="small-caps">Pick an exercise</span><h3 class="h-card row"><span class="dot" style="--c:${heatColor(heatNow()[r].heat)}"></span>${esc(REGION[r].name)}</h3></div>
      <button class="btn btn--quiet" data-a="slot-skip" data-s="${session.id}" data-e="${entry.id}">Skip</button></div>
    <ul class="list">${picks.map((p) => `<li><button class="card row-btn slot__pick" data-a="slot-fill" data-s="${session.id}" data-e="${entry.id}" data-k="${p.kind}" data-id="${esc(p.id)}">
      <span>${esc(p.n)}<br><span class="muted small">${esc(p.sub)}</span></span><span aria-hidden="true">+</span></button></li>`).join('') || `<li class="muted small">${LIB ? 'Nothing for this muscle with your equipment.' : 'Loading…'}</li>`}</ul>
    <button class="btn btn--quiet" data-a="slot-more" data-s="${session.id}" data-e="${entry.id}" data-r="${r}">More ${esc(REGION[r].name.toLowerCase())} exercises ›</button>
  </article>`;
}

function fillSlot(sid, eid, ex) {
  const s = findSession(sid), i = s?.entries.findIndex((e) => e.id === eid);
  if (!s || i < 0) return;
  s.entries[i] = newEntry(ex, INTENSITY[S.settings.intensity].sets, s.date);
  save();
}

// ---------- welcome and account ----------
function viewWelcome() {
  return `<main class="wrap stack welcome">
    <section class="stage welcome__stage">${figs({ heat: heatNow() })}</section>
    <h1 class="welcome__t">Train every muscle. Watch it recover.</h1>
    <p class="muted">Log workouts, follow a plan, and see each muscle cool from red to blue on your body map.</p>
    <button class="btn btn--primary btn--block" data-a="guest">Start as a guest</button>
    <p class="muted small center">Saved in this browser. Make an account any time and everything you’ve logged comes with you.</p>
    <div class="row-end center-row"><button class="btn" data-a="go-auth" data-m="signin">Sign in</button><button class="btn" data-a="go-auth" data-m="signup">Create account</button></div>
  </main>`;
}

function viewAuth() {
  const up = ui.authMode === 'signup';
  const hasData = S.sessions.length || S.body.length;
  return `${header(up ? 'Create account' : 'Sign in', { backBtn: true })}
  <main class="wrap stack">
    <div class="seg" role="group" aria-label="Sign in or create account">
      <button class="seg__b ${up ? 'is-on' : ''}" aria-pressed="${up}" data-a="auth-mode" data-m="signup">Create account</button>
      <button class="seg__b ${up ? '' : 'is-on'}" aria-pressed="${!up}" data-a="auth-mode" data-m="signin">Sign in</button></div>
    ${hasData ? `<p class="callout card small">Everything on this device (${S.sessions.length} ${S.sessions.length === 1 ? 'workout' : 'workouts'}) will be saved to ${up ? 'your new' : 'your'} account.</p>` : ''}
    <form class="card stack-s" data-form="auth">
      <label class="field"><span>Email</span><input class="in" type="email" name="email" autocomplete="email" required id="auth-email"></label>
      <label class="field"><span>Password</span><input class="in" type="password" name="password" autocomplete="${up ? 'new-password' : 'current-password'}" minlength="${up ? 10 : 1}" required id="auth-pw">
        ${up ? '<span class="muted small">At least 10 characters. There’s no password reset by email yet, so keep it somewhere safe.</span>' : ''}</label>
      <p class="auth-err danger small" role="alert" hidden></p>
      <button class="btn btn--primary">${up ? 'Create account' : 'Sign in'}</button>
    </form>
  </main>`;
}

function accountSection() {
  if (!acct.email) {
    return `<section class="card stack-s"><h2 class="h-sec">Account</h2>
      <p class="muted small">You’re using Hypertrophy as a guest. Your data lives in this browser only. Create an account to keep it safe and use it on other devices.</p>
      <div class="row"><button class="btn btn--primary" data-a="go-auth" data-m="signup">Create account</button><button class="btn" data-a="go-auth" data-m="signin">Sign in</button></div></section>`;
  }
  return `<section class="card stack-s"><h2 class="h-sec">Account</h2>
    <p><b>${esc(acct.email)}</b><br><span class="muted small">${acct.dirty ? 'Changes waiting to sync' : acct.syncedAt ? `Synced ${esc(fmtTime(acct.syncedAt))}, ${daysAgo(acct.syncedAt)}` : 'Synced'}${navigator.onLine ? '' : ' · offline'}</span></p>
    <div class="row"><button class="btn" data-a="sync">Sync now</button><button class="btn" data-a="go-password">Change password</button><button class="btn" data-a="signout">Sign out</button></div>
    <button class="btn btn--quiet danger" data-a="go-delete-acct">Delete account</button></section>`;
}

function viewPassword(del) {
  return `${header(del ? 'Delete account' : 'Change password', { backBtn: true })}
  <main class="wrap"><form class="card stack-s" data-form="${del ? 'delete-acct' : 'password'}">
    ${del ? '<p class="small">This deletes your account and the copy of your data stored with it. The data on this device stays, as a guest.</p>' : ''}
    <label class="field"><span>${del ? 'Password' : 'Current password'}</span><input class="in" type="password" name="old" autocomplete="current-password" required id="pw-old"></label>
    ${del ? '' : '<label class="field"><span>New password</span><input class="in" type="password" name="password" autocomplete="new-password" minlength="10" required id="pw-new"><span class="muted small">At least 10 characters. Other devices are signed out.</span></label>'}
    <p class="auth-err danger small" role="alert" hidden></p>
    <button class="btn ${del ? 'btn--danger' : 'btn--primary'}">${del ? 'Delete my account' : 'Change password'}</button></form></main>`;
}

// ---------- views ----------
// Every screen's title bar. Top right: the equipment switch and the profile button (account, settings),
// except where the screen has its own actions (a workout in progress).
const PROFILE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9zM4 21c0-4.4 3.6-7 8-7s8 2.6 8 7z"/></svg>';
const profileBtn = () => `<button class="btn btn--sq top__me ${ui.stack[0].tab === 'settings' ? 'is-on' : ''}" data-a="tab" data-t="settings" aria-label="You: account and settings" title="You: account and settings">${PROFILE_ICON}</button>`;
const header = (title, { backBtn = false, action = '' } = {}) => `<header class="top"><div class="top__in">
  ${backBtn ? '<button class="btn btn--quiet back" data-a="back" aria-label="Back"><span aria-hidden="true">‹</span><span class="back__t"> Back</span></button>' : ''}
  <h1 class="top__title">${title}</h1>${action || `<span class="top__right">${eqSwitch()}${profileBtn()}</span>`}</div></header>`;

function bodyCard() {
  const heat = heatNow(), list = REGIONS.filter((r) => tracked(r.id));
  const ready = list.filter((r) => heat[r.id].heat === 0).length, next = hitNext(heat, Date.now());
  return `<section class="stage stage--card"><button class="stage__link" data-a="tab" data-t="body">
      <span class="figs figs--tiny" aria-hidden="true">${figure('front', { heat })}${figure('back', { heat })}</span>
      <span class="stack-s"><span><span class="stage__big num">${ready}<small>/${list.length}</small></span><span class="stage__lbl">muscles ready</span></span>
      ${next.length ? `<span class="small">Hit next: <b>${esc(next.slice(0, 3).map((r) => r.name).join(', '))}</b></span>` : '<span class="small">Everything is cooling down. Rest or train what’s blue.</span>'}
      <span class="stage__more small">Open body map ›</span></span></button>
    <button class="btn btn--quiet stage__eq" data-a="go-equip">Equipment: ${esc(eqName())}</button></section>`;
}

function viewToday() {
  if (S.active) return viewWorkout(S.active, true);
  const map = exById();
  const wk = weekStart(Date.now());
  const prevWk = (() => { const d = new Date(wk); d.setDate(d.getDate() - 7); return localDate(d); })();
  const a = weekStats(S.sessions, map, wk), b = weekStats(S.sessions, map, prevWk);
  const totalSets = (x) => x.setCount;
  const routineCard = (r) => {
    const last = S.sessions.filter((s) => s.routineId === r.id).sort((x, y) => (x.date < y.date ? 1 : -1))[0];
    const names = r.items.map((i) => map[i.exId]?.name).filter(Boolean);
    return `<li class="card routine">
      <div class="routine__main"><div class="routine__head"><h3 class="h-card">${esc(r.name)}</h3></div>
      <p class="muted small">${names.length} ${names.length === 1 ? 'exercise' : 'exercises'} · ${last ? `Last done ${daysAgo(last.date)}` : 'Not done yet'}</p>
      <p class="small clamp">${esc(names.join(', '))}</p></div>
      <button class="btn" data-a="start" data-id="${r.id}">Start</button></li>`;
  };
  if (!LIB) loadLib();
  return `${header('Train')}
  <main class="wrap stack">
    ${quickStart()}
    <button class="card row-btn ai-cta" data-a="go-ai"><span><b>Describe it, AI builds it</b><br><span class="muted small">Tell the AI coach what you want: a workout or a whole plan.</span></span><span aria-hidden="true">›</span></button>
    <section class="stats" aria-label="This week">
      ${[['Workouts', a.count, b.count], ['Sets', totalSets(a), totalSets(b)], ['Cardio min', a.cardioMin, b.cardioMin]].map(([l, v, p]) => `
      <div class="stat"><span class="stat__label">${l}</span><span class="stat__val num">${num(v)}</span><span class="small muted">Last week ${num(p)}</span></div>`).join('')}
    </section>
    ${allExercises()}
    <details class="more card"><summary class="h-sec">Other workouts</summary>
      <div class="stack-s more__in"><div class="sec-head"><span class="muted small">${S.routines.length} saved ${S.routines.length === 1 ? 'session' : 'sessions'}</span><button class="btn btn--quiet" data-a="new-routine">New session</button></div>
      <ul class="list">${S.routines.map(routineCard).join('')}</ul>
      <button class="btn btn--block" data-a="start" data-id="">Empty workout</button>
      <button class="btn btn--block" data-a="tab" data-t="plan">Workout groups</button>
      ${S.plan ? '' : '<button class="btn btn--block" data-a="go-plans">Choose a plan</button>'}</div>
    </details>
  </main>`;
}

function entryMenu(session, entry, ex, idx, count) {
  const sid = session.id, eid = entry.id;
  return `<details class="menu"><summary class="btn btn--quiet" aria-label="Options for ${esc(ex.name)}">Options</summary><div class="menu__list">
    ${idx > 0 ? `<button class="btn btn--quiet" data-a="entry-up" data-s="${sid}" data-e="${eid}">Move up</button>` : ''}
    ${idx < count - 1 ? `<button class="btn btn--quiet" data-a="entry-down" data-s="${sid}" data-e="${eid}">Move down</button>` : ''}
    <button class="btn btn--quiet" data-a="pick" data-target="swap:${sid}:${eid}">Swap exercise</button>
    ${libIdOf(ex) ? `<button class="btn btn--quiet" data-a="lib" data-id="${esc(libIdOf(ex))}">How to do it</button>` : ''}
    <button class="btn btn--quiet" data-a="go-ex" data-id="${entry.exId}">Exercise history</button>
    <button class="btn btn--quiet danger" data-a="entry-remove" data-s="${sid}" data-e="${eid}">Remove</button></div></details>`;
}

function exerciseCard(session, entry, live, idx, count) {
  const ex = exById()[entry.exId] || { name: 'Deleted exercise', kind: entry.cardio ? 'cardio' : 'weight', repMin: 8, repMax: 12, inc: 5 };
  const prev = lastEntry(entry.exId, session.date);
  const prevSession = exerciseHistory(S.sessions, entry.exId, { before: session.date })[0]?.session;
  const sid = session.id, eid = entry.id;
  const menu = entryMenu(session, entry, ex, idx, count);
  if (entry.cardio) {
    const c = entry.cardio, sg = suggestCardio(prev), d = unit() === 'kg' ? 'km' : 'mi';
    return `<article class="card ex ${c.done ? 'is-done' : ''}" id="e-${eid}">
      <div class="ex__head"><div><h3 class="h-card">${esc(ex.name)}</h3><p class="muted small">Cardio</p></div>${menu}</div>
      ${prev ? `<p class="ex__last"><span class="tag">Last</span> ${esc(fmtDate(prevSession.date))} · ${esc(cardioLine(prev.cardio))}</p>` : ''}
      <p class="ex__next"><span class="tag tag--accent">Goal</span> ${esc(sg.text)}</p>
      <div class="cardio">
        <label class="field"><span>Minutes</span><input class="in num" inputmode="decimal" data-f="c-min" data-s="${sid}" data-e="${eid}" value="${num(c.min)}" id="c-min-${eid}"></label>
        <label class="field"><span>Distance (${d})</span><input class="in num" inputmode="decimal" data-f="c-dist" data-s="${sid}" data-e="${eid}" value="${num(c.dist)}" id="c-dist-${eid}"></label>
        <label class="field"><span>Avg heart rate</span><input class="in num" inputmode="numeric" data-f="c-hr" data-s="${sid}" data-e="${eid}" value="${num(c.hr)}" id="c-hr-${eid}"></label>
        <button class="check ${c.done ? 'is-on' : ''}" data-a="cardio-done" data-s="${sid}" data-e="${eid}" aria-pressed="${!!c.done}" aria-label="Mark ${esc(ex.name)} done"><span aria-hidden="true">✓</span></button>
      </div>
      ${!live && prev ? `<p class="small">${chip(compare(entry, prev))} vs last time</p>` : ''}
    </article>`;
  }

  const sg = suggestFor(ex, session.date, entry.sets.length);
  const prior = exerciseHistory(S.sessions, entry.exId, { before: session.date });
  const priorBest = Math.max(0, ...prior.map((h) => bestE1rm(h.entry)));
  const showRir = S.settings.rir;
  // Badge only the first set that holds the session's best, and only if it beats every earlier session.
  const done = workingSets(entry), top = Math.max(0, ...done.map(score));
  const prIdx = live && prior.length && top > priorBest + 0.0005 ? entry.sets.findIndex((s) => done.includes(s) && score(s) === top) : -1;
  const rows = entry.sets.map((s, i) => {
    const pr = i === prIdx;
    return `<tr class="${s.done ? 'is-done' : ''}">
      <td class="set-n num">${i + 1}${pr ? '<span class="pr">PR</span>' : ''}</td>
      <td><input class="in num" inputmode="decimal" aria-label="Set ${i + 1} weight" data-f="w" data-s="${sid}" data-e="${eid}" data-i="${i}" value="${num(s.w)}" placeholder="${ex.bw ? '0' : '—'}" id="w-${eid}-${i}"></td>
      <td><input class="in num" inputmode="numeric" aria-label="Set ${i + 1} reps" data-f="r" data-s="${sid}" data-e="${eid}" data-i="${i}" value="${num(s.r)}" id="r-${eid}-${i}"></td>
      ${showRir ? `<td><input class="in in--s num" inputmode="numeric" aria-label="Set ${i + 1} reps in reserve" data-f="rir" data-s="${sid}" data-e="${eid}" data-i="${i}" value="${num(s.rir)}" placeholder="–" id="rir-${eid}-${i}"></td>` : ''}
      <td><button class="check ${s.done ? 'is-on' : ''}" data-a="set-done" data-s="${sid}" data-e="${eid}" data-i="${i}" aria-pressed="${!!s.done}" aria-label="Set ${i + 1} done"><span aria-hidden="true">✓</span></button></td></tr>`;
  }).join('');
  return `<article class="card ex" id="e-${eid}">
    <div class="ex__head"><div><h3 class="h-card">${esc(ex.name)}</h3><p class="muted small">${ex.repMin}–${ex.repMax} reps</p>${hitLine(ex)}</div>${menu}</div>
    ${prev ? `<p class="ex__last"><span class="tag">Last</span> ${esc(fmtDate(prevSession.date))} · ${esc(setsLine(ex, prev))}</p>` : ''}
    ${live ? `<p class="ex__next"><span class="tag tag--accent">Goal</span> ${sg.w != null ? `<b class="num">${esc(ex.bw ? (sg.w > 0 ? `BW+${num(sg.w)}` : 'BW') : num(sg.w))} × ${sg.reps.join('/')}</b> · ` : ''}${esc(goalText(ex, sg))}</p>${barLine(ex, (entry.sets.find((x) => !x.done) || entry.sets[0])?.w)}${howTo(ex)}` : ''}
    <table class="sets"><thead><tr><th>Set</th><th>${ex.bw ? `+${unit()}` : unit()}</th><th>Reps</th>${showRir ? '<th><abbr title="Reps in reserve">RIR</abbr></th>' : ''}<th><span class="sr">Done</span></th></tr></thead><tbody>${rows}</tbody></table>
    <div class="row"><button class="btn btn--quiet" data-a="set-add" data-s="${sid}" data-e="${eid}">Add set</button>${entry.sets.length > 1 ? `<button class="btn btn--quiet" data-a="set-remove" data-s="${sid}" data-e="${eid}">Remove last set</button>` : ''}
    ${!live ? `<span class="push">${chip(compare(entry, prev))}</span>` : ''}</div>
  </article>`;
}

const goalText = (ex, sg) => (ex.bw && sg.kind === 'new' ? `First time. Do ${ex.repMin}–${ex.repMax} reps with 1–3 reps left. Add weight only once it gets easy.` : sg.text);
const goalSets = (ex, sg) => (sg.w != null ? `<b class="num">${esc(ex.bw ? (sg.w > 0 ? `BW+${num(sg.w)}` : 'BW') : num(sg.w))} × ${sg.reps.join('/')}</b> · ` : '');

// ---------- focus mode: one exercise, one set at a time ----------
const isOpen = (e) => !e.slot && (e.cardio ? !e.cardio.done : e.sets.some((x) => !x.done));
function focusEntry(session) {
  return session.entries.find((e) => e.id === ui.focusE && !e.slot) || session.entries.find(isOpen) || null;
}
function moveFocus(session, dir) {
  const list = session.entries.filter((e) => !e.slot);
  const cur = focusEntry(session), i = list.indexOf(cur);
  const nxt = dir > 0 ? (list.slice(i + 1).find(isOpen) || list[i + 1]) : list[i - 1];
  if (nxt) ui.focusE = nxt.id;
}

function focusCard(session) {
  const e = focusEntry(session);
  const list = session.entries.filter((x) => !x.slot), idx = list.indexOf(e);
  if (!e) {
    return `<section class="card stack-s fcard is-done"><h2 class="h-sec">Every set is logged</h2>
      <p class="muted small">Add more, or finish and see how you did against last time.</p>
      <button class="btn btn--primary btn--block btn--big" data-a="finish">Finish workout</button></section>`;
  }
  const ex = exById()[e.exId] || { name: 'Deleted exercise', repMin: 8, repMax: 12, inc: 5 };
  const all = session.entries.length, at = session.entries.indexOf(e);
  if (e.cardio) return exerciseCard(session, e, true, at, all);
  const sid = session.id, eid = e.id, prev = lastEntry(e.exId, session.date);
  const prevSession = exerciseHistory(S.sessions, e.exId, { before: session.date })[0]?.session;
  const sg = suggestFor(ex, session.date, e.sets.length);
  const i = e.sets.findIndex((x) => !x.done), s = e.sets[i];
  const u = ex.bw ? `+${unit()}` : unit();
  const after = list.slice(idx + 1).find(isOpen);
  const dots = `<ol class="setdots" aria-label="Sets">${e.sets.map((x, k) => `<li class="${x.done ? 'is-done' : k === i ? 'is-cur' : ''}"><span class="num">${x.done ? esc(setText(ex, x)) : k + 1}</span></li>`).join('')}</ol>`;
  const stepper = (k, label, val, inMode) => `<div class="fx__f"><span class="fx__l">${label}</span><div class="fx__row">
      <button class="btn btn--sq fx__b" data-a="fx" data-k="${k}" data-d="-1" data-s="${sid}" data-e="${eid}" data-i="${i}" aria-label="Less ${label.toLowerCase()}">−</button>
      <input class="in num fx__in" inputmode="${inMode}" aria-label="${label}" data-f="${k}" data-s="${sid}" data-e="${eid}" data-i="${i}" value="${num(val)}" placeholder="—" id="fx-${k}-${eid}">
      <button class="btn btn--sq fx__b" data-a="fx" data-k="${k}" data-d="1" data-s="${sid}" data-e="${eid}" data-i="${i}" aria-label="More ${label.toLowerCase()}">+</button></div></div>`;
  return `<article class="card fcard" id="e-${eid}">
    <div class="ex__head"><div><span class="small-caps">Exercise ${idx + 1} of ${list.length}${s ? ` · Set ${i + 1} of ${e.sets.length}` : ''}</span><h2 class="hero-card__t">${esc(ex.name)}</h2>${hitLine(ex)}</div>${entryMenu(session, e, ex, at, all)}</div>
    ${prev ? `<p class="ex__last"><span class="tag">Last</span> ${esc(fmtDate(prevSession.date))} · ${esc(setsLine(ex, prev))}</p>` : ''}
    <p class="ex__next"><span class="tag tag--accent">Goal</span> ${goalSets(ex, sg)}${esc(goalText(ex, sg))}</p>
    ${howTo(ex)}
    ${s && e.restEnd > Date.now() ? `<p class="fx__wait"><span class="tag">Resting</span> Ready in <b class="num" data-cd="${e.restEnd}">${clock((e.restEnd - Date.now()) / 1000)}</b></p>` : ''}
    ${s ? `<div class="fx">${stepper('w', `Weight (${u})`, s.w, 'decimal')}${stepper('r', 'Reps', s.r, 'numeric')}</div>
      ${S.settings.rir ? `<div class="fx__rir"><span class="fx__l">Reps left in the tank <span class="muted">(optional)</span></span><div class="seg seg--wrap" role="group" aria-label="Reps left">${[0, 1, 2, 3, 4].map((v) => `<button class="seg__b ${s.rir === v ? 'is-on' : ''}" aria-pressed="${s.rir === v}" data-a="fx-rir" data-v="${v}" data-s="${sid}" data-e="${eid}" data-i="${i}">${v === 4 ? '4+' : v}</button>`).join('')}</div></div>` : ''}
      ${barLine(ex, s.w, { warm: i === 0 })}
      <button class="btn btn--primary btn--block btn--big" data-a="set-done" data-s="${sid}" data-e="${eid}" data-i="${i}">Log set ${i + 1}</button>`
    : `<p class="ok">✓ All ${e.sets.length} sets done.</p><button class="btn btn--block" data-a="set-add" data-s="${sid}" data-e="${eid}">Add a set</button>`}
    ${dots}
    <div class="row fx__nav">${idx > 0 ? `<button class="btn btn--quiet" data-a="fx-move" data-s="${sid}" data-d="-1">‹ Previous</button>` : ''}
      <span class="push"></span>${idx < list.length - 1 ? `<button class="btn btn--quiet" data-a="fx-move" data-s="${sid}" data-d="1">${s ? 'Skip for now' : 'Next'} ›</button>` : ''}</div>
  </article>
  ${after && after !== e ? `<p class="muted small">Up next: <b>${esc(exById()[after.exId]?.name || '')}</b></p>` : ''}`;
}

// ---------- rotation: train one exercise while the last one rests ----------
const primOf = (e) => hitsOf(exById()[e.exId]).p;
function rotateOn(e) {
  const a = S.active, n = nextUp(a.entries, { lastId: e.id, prim: primOf });
  const name = (x) => exById()[x.exId]?.name || 'Next exercise';
  if (!n) { ui.focusE = null; return render(true); }
  ui.focusE = n.entry.id;
  if (!(n.wait > 0) && n.entry !== e) toast(`Next: ${name(n.entry)}${e.sets.some((x) => !x.done) ? ` while ${name(e)} rests` : ''}.`);
  render(true);
  document.querySelector('.q__i.is-cur')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
}
// Every exercise still to do, with sets left and its own rest clock. Tap one to switch to it.
function queue(session) {
  if (!S.settings.rotate) return '';
  const open = session.entries.filter(isOpen);
  if (open.length < 2) return '';
  const cur = focusEntry(session), now = Date.now();
  return `<section class="q" aria-label="Exercises to do"><ol class="q__l">${open.map((e) => {
    const left = e.cardio ? 1 : e.sets.filter((x) => !x.done).length, resting = e.restEnd > now;
    const st = e === cur ? '<span class="q__st">Now</span>' : resting ? `<span class="q__st num" data-cd="${e.restEnd}">${clock((e.restEnd - now) / 1000)}</span>` : '<span class="q__st">Ready</span>';
    return `<li><button class="q__i ${e === cur ? 'is-cur' : ''} ${resting ? '' : 'is-ready'}" data-a="fx-go" data-e="${e.id}">
      <span class="q__n">${esc(exById()[e.exId]?.name || 'Exercise')}</span><span class="q__s muted small">${e.cardio ? 'Cardio' : `${left} ${left === 1 ? 'set' : 'sets'} left`}</span>${st}</button></li>`;
  }).join('')}</ol></section>`;
}

function viewWorkout(session, live) {
  const done = session.entries.reduce((t, e) => t + (e.slot ? 0 : e.cardio ? (e.cardio.done ? 1 : 0) : e.sets.filter((s) => s.done).length), 0);
  const total = session.entries.reduce((t, e) => t + (e.slot ? 0 : e.cardio ? 1 : e.sets.length), 0);
  const title = live ? esc(session.name) : `${esc(session.name)}`;
  const focus = live && S.settings.focus;
  const action = live ? `<span class="row-tight"><button class="btn btn--quiet" data-a="focus-toggle">${focus ? 'List' : 'Focus'}</button><button class="btn btn--primary" data-a="finish">Finish</button></span>` : '';
  return `${header(title, { backBtn: !live, action })}
  <main class="wrap stack">
    <p class="muted small">${live ? `Started ${fmtTime(session.date)} · <span class="num" data-elapsed>${clock((Date.now() - new Date(session.date)) / 1000)}</span> · ${done} of ${total} done`
      : `${esc(fmtDate(session.date, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }))} · ${session.end ? mins(new Date(session.end) - new Date(session.date)) : ''}`}</p>
    ${live ? `<p class="intensity-tip"><span class="tag tag--accent">${esc(INTENSITY[S.settings.intensity]?.name || 'Moderate')}</span> ${esc(INTENSITY[S.settings.intensity]?.tip || '')}</p>` : ''}
    ${!session.entries.length ? '<div class="card empty"><p>No exercises yet. Add one to start logging.</p></div>'
      : focus ? session.entries.filter((e) => e.slot).map((e) => slotCard(session, e)).join('') + queue(session) + focusCard(session)
      : session.entries.map((e, i) => (e.slot ? slotCard(session, e) : exerciseCard(session, e, live, i, session.entries.length))).join('')}
    <button class="btn btn--block" data-a="pick" data-target="session:${session.id}">Add exercise</button>
    ${!live && session.entries.some((e) => !e.slot) ? `<button class="btn btn--primary btn--block" data-a="session-plan" data-s="${session.id}">Make it a plan to repeat</button>` : ''}
    ${!session.routineId && session.entries.some((e) => !e.slot) ? `<button class="btn btn--block" data-a="save-as-session" data-s="${session.id}">Save as a session to reuse</button>` : ''}
    <label class="field"><span>Notes</span><textarea class="in" rows="2" data-f="note" data-s="${session.id}" id="note-${session.id}" placeholder="Sleep, energy, anything that hurt">${esc(session.note)}</textarea></label>
    ${live ? '<button class="btn btn--quiet danger" data-a="discard">Discard workout</button>'
      : `<button class="btn btn--quiet danger" data-a="session-delete" data-id="${session.id}">Delete this workout</button>`}
  </main>`;
}

function viewSummary(id) {
  const s = S.sessions.find((x) => x.id === id);
  if (!s) return viewHistory();
  const map = exById();
  const prs = findPRs(S.sessions, s);
  const vol = s.entries.reduce((t, e) => t + volume(e), 0);
  const sets = s.entries.reduce((t, e) => t + workingSets(e).length, 0);
  const rows = s.entries.map((e) => {
    const ex = map[e.exId], prev = lastEntry(e.exId, s.date);
    return `<tr><td>${esc(ex?.name || 'Deleted exercise')}</td><td class="num small">${esc(e.cardio ? cardioLine(e.cardio) : setsLine(ex, e))}</td><td>${chip(compare(e, prev))}</td></tr>`;
  }).join('');
  const prText = (p) => {
    const ex = map[p.exId];
    if (p.type === 'weight') return `Heaviest ${esc(ex?.name)}: ${num(p.value)} ${unit()}`;
    if (p.type === 'reps') return `Most reps on ${esc(ex?.name)}: ${p.value}`;
    return `Best ${esc(ex?.name)}: ${esc(setText(ex, p.set))} (est. 1RM ${num(Math.round(p.value))} ${unit()})`;
  };
  return `${header('Workout saved', { backBtn: true })}
  <main class="wrap stack">
    <section class="stats">
      <div class="stat"><span class="stat__label">Time</span><span class="stat__val num">${mins(new Date(s.end) - new Date(s.date))}</span></div>
      <div class="stat"><span class="stat__label">Sets</span><span class="stat__val num">${sets}</span></div>
      <div class="stat"><span class="stat__label">Volume</span><span class="stat__val num">${Math.round(vol).toLocaleString()}</span><span class="small muted">${unit()} × reps</span></div>
    </section>
    ${prs.length ? `<section class="card stack-s"><h2 class="h-sec">Personal records</h2><ul class="plain">${prs.map((p) => `<li><span class="ok">★</span> ${prText(p)}</li>`).join('')}</ul></section>` : ''}
    <section class="stack-s"><h2 class="h-sec">Compared with last time</h2>
      <div class="scroll"><table class="table"><thead><tr><th>Exercise</th><th>Logged</th><th>Result</th></tr></thead><tbody>${rows}</tbody></table></div></section>
    <button class="btn btn--primary btn--block" data-a="tab" data-t="today">Done</button>
    <button class="btn btn--quiet btn--block danger" data-a="session-delete" data-id="${s.id}">Undo this workout</button>
  </main>`;
}

function viewHistory(head = header('History')) {
  const sessions = [...S.sessions].sort((a, b) => (a.date < b.date ? 1 : -1));
  if (!sessions.length) return `${head}<main class="wrap"><div class="card empty"><p>Finished workouts show up here. Start one from Train.</p><button class="btn btn--primary" data-a="tab" data-t="today">Go to Train</button></div></main>`;
  const groups = {};
  for (const s of sessions) (groups[weekStart(s.date)] ||= []).push(s);
  return `${head}<main class="wrap stack">${Object.entries(groups).map(([wk, list]) => `
    <section class="stack-s"><h2 class="h-sec small-caps">Week of ${esc(fmtDate(wk + 'T12:00', { month: 'short', day: 'numeric' }))}</h2>
    <ul class="list">${list.map((s) => {
      const sets = s.entries.reduce((t, e) => t + workingSets(e).length, 0);
      const cardioMin = s.entries.reduce((t, e) => t + (e.cardio?.min || 0), 0);
      return `<li class="hist"><button class="btn btn--quiet hist__undo" data-a="session-delete" data-id="${s.id}" aria-label="Delete ${esc(s.name)}, ${esc(fmtDate(s.date))}">Delete</button><button class="card row-btn" data-a="go-session" data-id="${s.id}">
        <span><b>${esc(s.name)}</b><br><span class="muted small">${esc(fmtDate(s.date))} · ${s.end ? mins(new Date(s.end) - new Date(s.date)) : ''}</span></span>
        <span class="num small">${sets ? `${sets} sets` : ''}${sets && cardioMin ? ' · ' : ''}${cardioMin ? `${num(cardioMin)} min` : ''}</span></button></li>`;
    }).join('')}</ul></section>`).join('')}</main>`;
}

function viewProgress(head = header('Progress')) {
  const map = exById(), target = S.settings.target;
  const wk = weekStart(Date.now());
  const st = weekStats(S.sessions, map, wk);
  const weeks = Array.from({ length: 8 }, (_, i) => { const d = new Date(wk + 'T12:00'); d.setDate(d.getDate() - 7 * (7 - i)); return localDate(d); });
  const cardioWeeks = weeks.map((w) => ({ label: fmtDate(w + 'T12:00', { month: 'short', day: 'numeric' }), v: weekStats(S.sessions, map, w).cardioMin }));
  const lifts = S.exercises.filter((e) => e.kind === 'weight').map((ex) => ({ ex, h: exerciseHistory(S.sessions, ex.id) })).filter((x) => x.h.length);
  const stalled = lifts.filter((x) => trend(x.h) === 'stalled').length;
  const bt = bodyTrend(S.body);
  const lastBt = bt[bt.length - 1];
  const twoWk = (() => { if (!lastBt) return null; const d = new Date(lastBt.date + 'T12:00'); d.setDate(d.getDate() - 14); return [...bt].reverse().find((x) => x.date <= localDate(d)); })();
  return `${head}<main class="wrap stack">
    <section class="card stack-s"><div class="sec-head"><h2 class="h-sec">Sets per muscle this week</h2><span class="muted small">Target ${target}</span></div>
      ${(() => { const rs = regionSets(S.sessions, map, (d) => weekStart(d) === wk); return bars(REGIONS.filter((r) => tracked(r.id)).map((r) => ({ label: r.name, v: rs[r.id] })), { target }); })()}
      <p class="muted small">A set counts 1 for the muscle it targets and ½ for muscles that help. Change the weekly target in Settings.</p></section>

    <section class="stack-s"><div class="sec-head"><h2 class="h-sec">Lifts</h2>${stalled ? `<span class="warn small">⚠ ${stalled} stalled</span>` : ''}</div>
      ${lifts.length ? `<ul class="list">${lifts.map(({ ex, h }) => {
        const vals = h.slice(0, 8).reverse().map((x) => bestE1rm(x.entry));
        const best = workingSets(h[0].entry).reduce((m, s) => (score(s) > score(m) ? s : m));
        return `<li><button class="card row-btn" data-a="go-ex" data-id="${ex.id}">
          <span class="lift__name"><b>${esc(ex.name)}</b><br><span class="muted small num">Top set ${esc(setText(ex, best))} · ${esc(daysAgo(h[0].session.date))}</span></span>
          <span class="lift__side">${spark(vals)}${chip(trend(h))}</span></button></li>`;
      }).join('')}</ul>` : '<div class="card empty"><p>Log a workout and each lift shows its trend here.</p></div>'}</section>

    <section class="card stack-s"><div class="sec-head"><h2 class="h-sec">Cardio minutes per week</h2><span class="muted small num">This week ${num(st.cardioMin)}</span></div>
      ${cardioWeeks.some((w) => w.v) ? bars(cardioWeeks) : '<p class="muted small">No cardio in the last 8 weeks. Add a cardio exercise to any workout, or start the Cardio routine.</p>'}</section>

    <section class="card stack-s"><div class="sec-head"><h2 class="h-sec">Bodyweight</h2>${lastBt ? `<span class="small num">7-day avg <b>${num(Math.round(lastBt.avg * 10) / 10)} ${unit()}</b>${twoWk ? ` · ${lastBt.avg - twoWk.avg >= 0 ? '+' : '−'}${num(Math.abs(Math.round((lastBt.avg - twoWk.avg) * 10) / 10))} in 2 weeks` : ''}</span>` : ''}</div>
      <form class="row" data-form="body"><label class="field grow"><span>Today’s weight (${unit()})</span><input class="in num" inputmode="decimal" id="bw-in" required></label><button class="btn btn--primary self-end">Log</button></form>
      ${bt.length >= 2 ? lineChart(bt.map((b) => ({ x: new Date(b.date + 'T12:00').getTime(), y: b.w })), { avg: bt.map((b) => ({ x: new Date(b.date + 'T12:00').getTime(), y: b.avg })), label: 'Bodyweight with 7-day average' }) : '<p class="muted small">Weigh in most mornings. The 7-day average smooths out water and food swings.</p>'}
    </section>
  </main>`;
}

function viewExercise(id) {
  const ex = exById()[id];
  if (!ex) return viewProgress();
  const h = exerciseHistory(S.sessions, id);
  const isCardio = ex.kind === 'cardio';
  const pts = [...h].reverse().map((x) => ({ x: new Date(x.session.date).getTime(), y: isCardio ? x.entry.cardio.min : (ex.bw && !workingSets(x.entry).some((s) => s.w > 0) ? Math.max(...workingSets(x.entry).map((s) => s.r)) : Math.round(bestE1rm(x.entry))) }));
  const yLabel = isCardio ? 'Minutes per session' : ex.bw ? 'Best set (reps, or est. 1RM with added weight)' : `Estimated 1RM (${unit()})`;
  const allTime = !isCardio && h.length ? Math.max(...h.map((x) => bestE1rm(x.entry))) : 0;
  return `${header(esc(ex.name), { backBtn: true, action: `<button class="btn btn--quiet" data-a="edit-ex" data-id="${id}">Edit</button>` })}
  <main class="wrap stack">
    <button class="btn btn--primary btn--block btn--big" data-a="qlog" data-id="${esc(id)}">${isCardio ? 'Do it now · log it' : 'Do it now · log a set'}</button>
    ${libIdOf(ex) ? `<button class="btn btn--block" data-a="lib" data-id="${esc(libIdOf(ex))}">Photos and how to do it</button>` : ''}
    ${isCardio ? '' : hitLine(ex)}
    <p class="muted small">${esc(musclesTxt(ex))}${isCardio ? '' : ` · ${ex.repMin}–${ex.repMax} reps · add ${num(ex.inc)} ${unit()} when every set hits ${ex.repMax}`}</p>
    ${h.length ? `<section class="stats">
      <div class="stat"><span class="stat__label">Sessions</span><span class="stat__val num">${h.length}</span></div>
      ${isCardio ? `<div class="stat"><span class="stat__label">Longest</span><span class="stat__val num">${num(Math.max(...h.map((x) => x.entry.cardio.min)))} min</span></div>`
        : `<div class="stat"><span class="stat__label">Best est. 1RM</span><span class="stat__val num">${allTime >= 1 ? num(Math.round(allTime)) : '—'}</span></div>`}
      <div class="stat"><span class="stat__label">Trend</span><span class="stat__val">${isCardio ? chip(h.length > 1 ? compare(h[0].entry, h[1].entry) : 'new') : chip(trend(h))}</span></div></section>
    <section class="card stack-s"><h2 class="h-sec">${esc(yLabel)}</h2>${lineChart(pts, { label: yLabel })}</section>
    <section class="stack-s"><h2 class="h-sec">Sessions</h2><div class="scroll"><table class="table"><thead><tr><th>Date</th><th>${isCardio ? 'Logged' : 'Sets'}</th>${isCardio ? '' : '<th class="is-num">Est. 1RM</th>'}</tr></thead><tbody>
      ${h.map((x) => `<tr><td class="nowrap">${esc(fmtDate(x.session.date, { month: 'short', day: 'numeric' }))}</td><td class="num small">${esc(isCardio ? cardioLine(x.entry.cardio) : setsLine(ex, x.entry))}</td>${isCardio ? '' : `<td class="is-num num">${bestE1rm(x.entry) >= 1 ? num(Math.round(bestE1rm(x.entry))) : '—'}</td>`}</tr>`).join('')}
    </tbody></table></div></section>` : '<div class="card empty"><p>No sessions logged for this exercise yet.</p></div>'}
  </main>`;
}

function viewPicker(target) {
  const q = ui.filter.trim().toLowerCase();
  const groupOf = (e) => (e.kind === 'cardio' ? 'Cardio' : REGION[hitsOf(e).p[0]]?.name || 'Other');
  const groups = [...REGIONS.map((r) => r.name), 'Other', 'Cardio'].map((m) => [m, S.exercises.filter((e) => groupOf(e) === m && (!q || e.name.toLowerCase().includes(q)))]).filter(([, l]) => l.length);
  if (q.length >= 2 && !LIB) loadLib();
  const mine = new Set(S.exercises.map(libIdOf));
  const ok = new Set(['bw', ...equip()]);
  const libHits = q.length >= 2 && LIB ? LIB.filter((x) => ok.has(x.e) && !mine.has(x.id) && x.n.toLowerCase().includes(q)).slice(0, 25) : [];
  return `${header('Add exercise', { backBtn: true, action: `<button class="btn btn--quiet" data-a="edit-ex" data-id="" data-target="${esc(target)}">New</button>` })}
  <main class="wrap stack">
    <label class="field"><span>Search</span><input class="in" type="search" data-f="filter" value="${esc(ui.filter)}" id="pick-q" autocomplete="off"></label>
    <div id="pick-list" class="stack">${groups.map(([m, list]) => `<section class="stack-s"><h2 class="h-sec small-caps">${m}</h2>
      <ul class="list">${list.map((e) => `<li><button class="card row-btn" data-a="pick-ex" data-id="${e.id}" data-target="${esc(target)}"><span>${esc(e.name)}</span><span class="muted small">${e.kind === 'cardio' ? 'Cardio' : `${e.repMin}–${e.repMax}`}</span></button></li>`).join('')}</ul></section>`).join('')}
      ${libHits.length ? `<section class="stack-s"><h2 class="h-sec small-caps">Exercise library · ${esc(eqName())}</h2>
        <ul class="list">${libHits.map((x) => `<li><button class="card row-btn" data-a="pick-lib" data-id="${esc(x.id)}" data-target="${esc(target)}"><span>${esc(x.n)}<br><span class="muted small">${esc(x.p.map((r) => REGION[r].name).join(', '))} · ${esc(EQUIP_NAME[x.e])}</span></span><span aria-hidden="true">+</span></button></li>`).join('')}</ul></section>` : ''}
      ${!groups.length && !libHits.length ? `<p class="muted">${q.length >= 2 && !LIB ? 'Searching the library…' : 'No match. Use New to add it.'}</p>` : ''}
      ${q.length < 2 ? '<p class="muted small">Type to search 750+ exercises in the library too.</p>' : ''}</div>
  </main>`;
}

function viewSettings() {
  const st = S.settings, map = exById();
  return `${header('Settings')}<main class="wrap stack">
    ${accountSection()}
    ${aiSettings()}
    <section class="card stack-s"><h2 class="h-sec">Training</h2>
      <div class="field"><span>Weight unit</span><div class="seg" role="group" aria-label="Weight unit">${['lb', 'kg'].map((u) => `<button class="seg__b ${st.unit === u ? 'is-on' : ''}" aria-pressed="${st.unit === u}" data-a="unit" data-u="${u}">${u}</button>`).join('')}</div>
        <span class="muted small">Relabels the app. It doesn’t convert weights already logged.</span></div>
      <label class="field"><span>Rest between sets</span><select class="in" data-f="set-rest" id="set-rest">${restOpts(st.rest).map((v) => `<option value="${v}" ${v === st.rest ? 'selected' : ''}>${clock(v)} min</option>`).join('')}</select><span class="muted small">The timer starts on its own after each set. Every exercise uses this unless you give one its own time.</span></label>
      <label class="field"><span>Weekly sets per muscle target</span><input class="in num" inputmode="numeric" data-f="set-target" value="${st.target}" id="set-target"></label>
      <label class="toggle"><input type="checkbox" data-f="set-rir" ${st.rir ? 'checked' : ''} id="set-rir"><span>Log reps left in the tank (RIR) on each set</span></label>
      <span class="muted small">Goals use it: easy sets move you up faster, all-out sets hold.</span>
      <label class="toggle"><input type="checkbox" data-f="set-focus" ${st.focus ? 'checked' : ''} id="set-focus"><span>Focus mode: one exercise and one set at a time</span></label>
      <label class="toggle"><input type="checkbox" data-f="set-rotate" ${st.rotate ? 'checked' : ''} id="set-rotate"><span>Rotate exercises: after each set, go to one that's ready (other muscles first) while the last one rests</span></label>
      <label class="toggle"><input type="checkbox" data-f="set-howto" ${st.howTo ? 'checked' : ''} id="set-howto"><span>Show photos and steps for each exercise during a workout</span></label>
      <label class="toggle"><input type="checkbox" data-f="set-restalert" ${st.restAlert ? 'checked' : ''} id="set-restalert"><span>Notify me when rest is over and the app is in the background</span></label>
      <span class="muted small">Works on Android and computers. A locked iPhone pauses web apps, so there it alerts when you come back.</span>
    </section>
    <section class="card stack-s"><h2 class="h-sec">Plan and intensity</h2>
      <div class="field"><span>Plan</span><button class="btn" data-a="${S.plan ? 'go-schedule' : 'go-plans'}">${S.plan ? esc(S.plan.name) : 'Choose a plan'}</button></div>
      <div class="field"><span>Base intensity</span><div class="seg" role="group" aria-label="Base intensity">${Object.entries(INTENSITY).map(([k, x]) => `<button class="seg__b ${st.intensity === k ? 'is-on' : ''}" aria-pressed="${st.intensity === k}" data-a="intensity" data-v="${k}">${x.name}</button>`).join('')}</div>
        <span class="muted small">${INTENSITY[st.intensity].sets} sets per plan exercise. ${esc(INTENSITY[st.intensity].tip)}</span></div></section>
    <section class="card stack-s"><h2 class="h-sec">Recovery</h2>
      <div class="field"><span>Recovery time after a hard session</span>
        <div class="stepper" role="group" aria-label="Default recovery time"><button class="btn btn--sq" data-a="rh-default" data-d="-12" aria-label="Half a day less">−</button><span class="num stepper__v">${daysTxt(st.recoveryH)}</span><button class="btn btn--sq" data-a="rh-default" data-d="12" aria-label="Half a day more">+</button></div>
        <span class="muted small">How long a muscle worked to red takes to turn blue again. Set a different time per muscle on its page.</span></div>
    </section>
    <section class="card stack-s"><h2 class="h-sec">Equipment</h2>
      <p class="muted small">Exercise lists, plans and workouts only use moves the selected equipment allows.</p>
      ${equipControls()}</section>
    <section class="card stack-s"><h2 class="h-sec">Text and theme</h2><p class="muted small">Font, size, spacing, contrast and six themes, kept readable by the Legible design system.</p>
      <button class="btn" data-a="reader">Open reading settings</button></section>
    <section class="stack-s"><div class="sec-head"><h2 class="h-sec">Saved sessions</h2><button class="btn btn--quiet" data-a="new-routine">New session</button></div>
      <ul class="list">${S.routines.map((r) => `<li><button class="card row-btn" data-a="edit-routine" data-id="${r.id}"><span><b>${esc(r.name)}</b><br><span class="muted small">${esc(r.items.map((i) => map[i.exId]?.name).filter(Boolean).join(', '))}</span></span><span aria-hidden="true">›</span></button></li>`).join('')}</ul></section>
    <section class="stack-s"><div class="sec-head"><h2 class="h-sec">Exercises</h2><button class="btn btn--quiet" data-a="edit-ex" data-id="">New exercise</button></div>
      <ul class="list">${S.exercises.map((e) => `<li><button class="card row-btn" data-a="edit-ex" data-id="${e.id}"><span>${esc(e.name)}<br><span class="muted small">${esc(musclesTxt(e))}${e.kind === 'cardio' ? '' : ` · ${e.repMin}–${e.repMax} reps · +${num(e.inc)} ${unit()} · ${clock(restFor(e))} rest${e.restOwn ? ' (own)' : ''}`}</span></span><span aria-hidden="true">›</span></button></li>`).join('')}</ul></section>
    <section class="card stack-s"><h2 class="h-sec">Backup</h2>
      <p class="muted small">Your data lives on this device only. Export a backup now and then, and import it on a new phone or after clearing the browser.</p>
      <div class="row"><button class="btn" data-a="export">Export backup</button><label class="btn">Import backup<input type="file" accept="application/json,.json" data-f="import" class="sr" id="import-file"></label></div>
      <button class="btn btn--quiet danger" data-a="wipe">Delete all data</button></section>
    <p class="muted small center">${S.sessions.length} workouts logged</p>
  </main>`;
}

function viewRoutine(id) {
  const r = S.routines.find((x) => x.id === id);
  if (!r) return viewSettings();
  const map = exById();
  return `${header('Edit session', { backBtn: true })}<main class="wrap stack">
    <label class="field"><span>Name</span><input class="in" data-f="r-name" data-id="${id}" value="${esc(r.name)}" id="r-name"></label>
    <ol class="steps-build">
      <li><b>Browse</b> by muscle and tap <b>+</b> on anything you like.</li>
      <li>Set the sets and order here.</li>
      <li>Press <b>Start</b> when you train. It also shows on Today under Other workouts.</li></ol>
    <div class="grid2"><button class="btn btn--primary" data-a="build-browse" data-id="${id}">Browse by muscle</button>
      <button class="btn" data-a="pick" data-target="routine:${id}">Search exercises</button></div>
    ${r.items.length ? '' : '<div class="card empty"><p>No exercises yet.</p></div>'}
    <ul class="list">${r.items.map((it, i) => `<li class="card r-item"><span class="grow">${esc(map[it.exId]?.name || 'Deleted exercise')}</span>
      <span class="stepper" role="group" aria-label="Sets"><button class="btn btn--sq" data-a="r-sets" data-id="${id}" data-i="${i}" data-d="-1" aria-label="Fewer sets">−</button><span class="num">${it.sets} ${it.sets === 1 ? 'set' : 'sets'}</span><button class="btn btn--sq" data-a="r-sets" data-id="${id}" data-i="${i}" data-d="1" aria-label="More sets">+</button></span>
      <span class="row-tight">${i > 0 ? `<button class="btn btn--sq" data-a="r-move" data-id="${id}" data-i="${i}" data-d="-1" aria-label="Move up">↑</button>` : ''}${i < r.items.length - 1 ? `<button class="btn btn--sq" data-a="r-move" data-id="${id}" data-i="${i}" data-d="1" aria-label="Move down">↓</button>` : ''}<button class="btn btn--sq danger" data-a="r-del-item" data-id="${id}" data-i="${i}" aria-label="Remove">✕</button></span></li>`).join('')}</ul>
    ${r.items.length ? `<button class="btn btn--primary btn--block" data-a="start" data-id="${id}">Start this session</button>` : ''}
    <button class="btn btn--quiet danger" data-a="r-delete" data-id="${id}">Delete session</button>
  </main>`;
}

const ROLE_TXT = { p: 'Main', s: 'Helps' };
function regBtn(r) {
  const h = ui.editHits || { p: [], s: [] };
  const role = h.p.includes(r) ? 'p' : h.s.includes(r) ? 's' : '';
  return `<button type="button" class="regpick__b ${role ? `is-${role}` : ''}" data-a="hit-cycle" data-r="${r}" aria-pressed="${!!role}">${esc(REGION[r].name)}${role ? `<span class="small">${ROLE_TXT[role]}</span>` : ''}</button>`;
}

function viewExEdit(id, target) {
  const ex = exById()[id] || { id: '', name: '', muscle: 'Chest', kind: 'weight', repMin: 8, repMax: 12, inc: 5, rest: S.settings.rest, bw: false };
  if (ui.editHitsFor !== id) { const h = hitsOf(ex); ui.editHits = { p: [...h.p], s: [...h.s], t: [...(h.t || [])] }; ui.editHitsFor = id; }
  const used = id && S.sessions.some((s) => s.entries.some((e) => e.exId === id));
  return `${header(id ? 'Edit exercise' : 'New exercise', { backBtn: true })}<main class="wrap">
  <form class="card stack-s" data-form="ex" data-id="${esc(id)}" data-target="${esc(target || '')}">
    <label class="field"><span>Name</span><input class="in" name="name" value="${esc(ex.name)}" required id="ex-name"></label>
    <label class="field"><span>Type</span><select class="in" name="kind" id="ex-kind"><option value="weight" ${ex.kind === 'weight' ? 'selected' : ''}>Weights</option><option value="cardio" ${ex.kind === 'cardio' ? 'selected' : ''}>Cardio</option></select></label>
    <div class="field"><span>Muscles worked</span><div class="regpick" role="group" aria-label="Muscles worked">${REGIONS.map((r) => regBtn(r.id)).join('')}</div>
      <span class="muted small">Tap once for main target, twice for helps, again to clear. Ignored for cardio.</span></div>
    <div class="grid2"><label class="field"><span>Rep range low</span><input class="in num" inputmode="numeric" name="repMin" value="${ex.repMin ?? 8}" id="ex-min"></label>
    <label class="field"><span>Rep range high</span><input class="in num" inputmode="numeric" name="repMax" value="${ex.repMax ?? 12}" id="ex-max"></label>
    <label class="field"><span>Weight jump (${unit()})</span><input class="in num" inputmode="decimal" name="inc" value="${ex.inc ?? 5}" id="ex-inc"></label>
    <label class="field"><span>Rest (seconds)</span><input class="in num" inputmode="numeric" name="rest" value="${restFor(ex)}" id="ex-rest"><span class="muted small">Your default is ${clock(S.settings.rest)}. Change it here only for this exercise.</span></label></div>
    <label class="toggle"><input type="checkbox" name="bw" ${ex.bw ? 'checked' : ''} id="ex-bw"><span>Bodyweight exercise (log added weight; 0 means bodyweight only)</span></label>
    <button class="btn btn--primary">Save</button>
    ${id ? (used ? '<p class="muted small">This exercise has logged history, so it can’t be deleted.</p>' : `<button type="button" class="btn btn--quiet danger" data-a="ex-delete" data-id="${id}">Delete exercise</button>`) : ''}
  </form></main>`;
}

// ---------- AI coach ----------
// Describe a workout in words; the AI picks from exercises the app knows and your equipment allows.
// Your own key (Settings: OpenRouter, running DeepSeek, by default; or DeepSeek or OpenAI) goes from this device straight to that
// provider and is never synced or exported. The owner's account (signed in) uses the server's key instead and needs none.
const AIKEY = 'hypertrophy.ai';
const AI_BLANK = { provider: DEFAULT_PROVIDER, key: '', model: '' };
let aiCfg = (() => {
  try {
    const c = JSON.parse(localStorage.getItem(AIKEY) || '{}');
    // Saved before there was a choice: that key was an OpenAI key.
    return { ...AI_BLANK, ...(c.key && !c.provider ? { provider: 'openai' } : {}), ...c };
  } catch { return { ...AI_BLANK }; }
})();
const aiP = () => providerOf(aiCfg.provider);
const saveAi = () => { try { localStorage.setItem(AIKEY, JSON.stringify(aiCfg)); } catch { /* storage blocked */ } };
let aiServer = null; // null: not asked yet; else { mine }: whether this account uses the site's key (the owner's only)
const askServer = () => { aiServer = { mine: false, asking: true }; api('ai').then((r) => { aiServer = { mine: !!r.data?.mine }; render(); }).catch(() => { aiServer = { mine: false }; render(); }); };
const aiMine = () => !!aiServer?.mine && !!acct.email;
const aiReady = () => aiMine() || !!aiCfg.key;
const AI_IDEAS = [
  '45 minutes, chest and back, I have dumbbells and a bench',
  '3 days a week to build muscle, full gym, bad left shoulder',
  'Quick 20-minute no-equipment leg workout',
  '5-day push pull legs split for strength',
];
const PLAN_IDEAS = [
  '3 days a week to build muscle, about an hour each',
  '4-day upper/lower split for 12 weeks',
  '5 days a week, push pull legs, I want bigger arms',
  'Twice a week full body, 40 minutes, bad knees',
];
const refName = (ref) => exById()[ref]?.name || LIB_BY[ref]?.n || ref;

async function aiMake(desc) {
  ui.ai = { ...ui.ai, desc, busy: true, err: '', result: null }; render();
  try {
    if (!navigator.onLine) throw new Error('You’re offline. Connect to the internet and try again.');
    if (!LIB) await loadLib();
    if (!LIB) throw new Error('Couldn’t load the exercise list. Try again.');
    const eq = equip();
    const list = candidates(LIB, eq, S.exercises.filter((e) => e.kind === 'cardio'));
    const input = { description: desc, equipName: eq.map((e) => EQUIP_NAME[e]).filter(Boolean).join(', '), unit: unit(), intensity: S.settings.intensity };
    let data;
    if (!aiMine() && aiCfg.key) {
      const res = await fetch(aiP().url, { method: 'POST', headers: { Authorization: `Bearer ${aiCfg.key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(aiRequest(input, list, aiCfg)) });
      data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(res.status === 401 ? `${aiP().name} didn’t accept your key. Check it in Settings → AI coach.` : res.status === 402 ? `Your ${aiP().name} account is out of credit.` : `${aiP().name} said: ${data?.error?.message || `error ${res.status}`}`);
    } else {
      const r = await api('ai/workout', { method: 'POST', body: { ...input, candidates: list } });
      if (r.status === 401) { if (acct.email) signedOut(); throw new Error('Signed out. Sign in again, or add your own key in Settings → AI coach.'); }
      if (r.status === 403) { aiServer = { mine: false }; throw new Error(r.data?.error || 'Add your own key in Settings → AI coach.'); }
      if (!r.ok) throw new Error(r.data?.error || 'Couldn’t reach the AI. Try again.');
      data = r.data;
    }
    ui.ai.result = aiParse(replyText(data), list.map((c) => c[0]));
  } catch (e) { ui.ai.err = e.message || 'Something went wrong. Try again.'; }
  ui.ai.busy = false; render();
}

// The AI's sessions as the app's own: refs become your exercises (library copies are made once).
const aiItems = (ses) => ses.items.map((it) => ({ ex: resolveRef(it.ref), sets: it.sets })).filter((x) => x.ex);
function aiSaveSessions(res) {
  const made = res.sessions.map((ses) => ({ id: uid(), name: ses.name, items: aiItems(ses).map((x) => ({ exId: x.ex.id, sets: x.sets })) }));
  S.routines.push(...made); save();
  return made;
}
function aiStart(res, i) {
  if (S.active) { tab('today'); return toast('Finish or discard the current workout first.'); }
  const ses = res.sessions[i], now = new Date().toISOString();
  S.active = { id: uid(), name: ses.name, routineId: null, date: now, note: ses.note || '', entries: aiItems(ses).map((x) => newEntry(x.ex, x.sets, now)) };
  ui.focusE = null; save(); keepAwake(true); tab('today'); toast('Workout started. Goals come from your history.');
}
function aiPlan(res) {
  const n = res.sessions.length;
  const days = res.days.length ? res.days : DEFAULT_DAYS[Math.max(2, Math.min(6, n))];
  const go2 = () => {
    S.plan = { id: uid(), templateId: null, name: res.title, goal: 'muscle', start: todayKey(), weeks: res.weeks || 8, days: [...days], sessions: res.sessions.map((x) => ({ name: x.name, items: x.items.map((it) => ({ ...it })), focus: [] })) };
    save(); ui.stack = [{ tab: 'plan' }, { name: 'schedule' }]; render(true); toast('Plan set. Your first session is on Train.');
  };
  return S.plan ? confirmSheet('Replace your plan?', 'Your workouts stay in your history.', 'Replace', go2) : go2();
}

function aiResult(res) {
  const many = res.sessions.length > 1;
  return `<section class="card stack-s ai-result" aria-live="polite">
    <span class="small-caps">Built for you</span>
    <h2 class="hero-card__t">${esc(res.title)}</h2>
    ${res.summary ? `<p class="small">${esc(res.summary)}</p>` : ''}
    ${res.days.length ? `<p class="muted small">${res.days.map((d) => WD[d]).join(', ')} · ${res.weeks} weeks</p>` : ''}
    <ol class="plain ai-sessions">${res.sessions.map((ses, i) => `<li class="ai-ses stack-s">
      <div class="sec-head"><b>${esc(ses.name)}</b>${many ? `<button class="btn" data-a="ai-start" data-i="${i}">Start</button>` : ''}</div>
      ${ses.note ? `<p class="muted small">${esc(ses.note)}</p>` : ''}
      <ul class="plain small">${ses.items.map((it) => `<li><span class="num">${it.sets}×</span> ${esc(refName(it.ref))}</li>`).join('')}</ul></li>`).join('')}</ol>
    ${res.dropped ? `<p class="muted small">Left out ${res.dropped} ${res.dropped === 1 ? 'pick' : 'picks'} the app doesn’t know.</p>` : ''}
    ${many
      ? `<button class="btn btn--primary btn--block btn--big" data-a="ai-plan">Make it my plan</button><button class="btn btn--block" data-a="ai-group">Save as a group (not scheduled)</button><button class="btn btn--block" data-a="ai-save">Save as ${res.sessions.length} separate sessions</button>`
      : `<button class="btn btn--primary btn--block btn--big" data-a="ai-start" data-i="0">Start it now</button><button class="btn btn--block" data-a="ai-save">Save as a session</button>`}
    <button class="btn btn--quiet btn--block" data-a="ai-again">Make another version</button></section>`;
}

// The describe-it form, shared by AI coach and Build a plan.
function aiForm({ label = 'Describe the workout you want', placeholder = 'Goal, time, days a week, injuries, what you like or hate…', ideas = AI_IDEAS, eq = true } = {}) {
  const a = (ui.ai ||= { desc: '', busy: false, err: '', result: null });
  if (aiServer === null && acct.email) askServer();
  const src = aiMine() ? 'Using this site’s AI key with your account.' : aiCfg.key ? `Using your ${aiP().name} key.` : '';
  const gate = `<p class="small">Add your own OpenRouter, DeepSeek or OpenAI key to use the AI coach.</p><button type="button" class="btn btn--primary btn--block" data-a="tab" data-t="settings">Use my own key</button>${acct.email ? '' : '<button type="button" class="btn btn--quiet btn--block" data-a="ai-auth" data-m="signin">Sign in</button>'}`;
  ui.aiIdeas = ideas;
  return `<form class="card stack-s" data-form="ai">
      <label class="field"><span class="h-sec">${esc(label)}</span>
        <textarea class="in" name="desc" id="ai-desc" rows="4" maxlength="${MAX_DESC}" placeholder="${esc(placeholder)}" ${a.busy ? 'disabled' : ''}>${esc(a.desc)}</textarea></label>
      ${a.desc ? '' : `<div class="row">${ideas.map((t, i) => `<button type="button" class="chip chip--btn" data-a="ai-idea" data-i="${i}">${esc(t)}</button>`).join('')}</div>`}
      ${eq ? `<p class="muted small">It picks only exercises in the app that your equipment allows (${esc(eqName())}). <button type="button" class="btn btn--quiet" data-a="go-equip">Change</button></p>` : '<p class="muted small">It picks only exercises your equipment above allows.</p>'}
      ${aiReady() || aiServer?.asking ? `<button class="btn btn--primary btn--block btn--big" ${a.busy ? 'disabled' : ''}>${a.busy ? 'Building…' : 'Build it'}</button><p class="muted small center">${esc(src)}</p>` : gate}
      ${a.err ? `<p class="small danger" role="alert">${esc(a.err)}</p>` : ''}
    </form>`;
}

function viewAI() {
  const a = (ui.ai ||= { desc: '', busy: false, err: '', result: null });
  return `${header('AI coach', { backBtn: true })}
  <main class="wrap stack">
    ${aiForm()}
    ${a.result ? aiResult(a.result) : ''}
  </main>`;
}

function aiSettings() {
  if (aiServer === null && acct.email) askServer();
  const p = aiP();
  if (aiMine()) return `<section class="card stack-s" id="ai-settings"><h2 class="h-sec">AI coach</h2>
    <p class="muted small">Your account uses this site’s AI key, so you don’t need one on this device.</p>
    <div class="row">${aiCfg.key ? '<button class="btn btn--quiet danger" data-a="ai-forget">Remove the key saved here</button>' : ''}<button class="btn" data-a="go-ai">Open AI coach</button></div></section>`;
  return `<section class="card stack-s" id="ai-settings"><h2 class="h-sec">AI coach</h2>
    <p class="muted small">Describe a workout and the AI builds it. Use my own key: add an API key below. It stays on this device: it isn’t synced, backed up or sent to this site’s server, only to ${esc(p.name)}.</p>
    <div class="field"><span>Provider</span><div class="seg seg--wrap" role="group" aria-label="AI provider">${Object.entries(PROVIDERS).map(([id, x]) => `<button class="seg__b ${aiCfg.provider === id ? 'is-on' : ''}" aria-pressed="${aiCfg.provider === id}" data-a="ai-provider" data-v="${id}">${esc(x.name)}</button>`).join('')}</div>
      <span class="muted small">${aiCfg.provider === DEFAULT_PROVIDER ? 'Default: DeepSeek through OpenRouter. ' : ''}Get a key at ${esc(p.keys)}. Switching provider removes the saved key.</span></div>
    <label class="field"><span>${esc(p.name)} API key</span><input class="in" type="password" autocomplete="off" spellcheck="false" data-f="ai-key" id="ai-key" placeholder="${aiCfg.key ? '•••• saved' : 'sk-…'}" value=""></label>
    <label class="field"><span>Model</span><input class="in" autocomplete="off" spellcheck="false" data-f="ai-model" id="ai-model" placeholder="${esc(p.model)}" value="${esc(aiCfg.model)}"><span class="muted small">Leave blank for ${esc(p.model)}.${aiCfg.provider === 'openrouter' ? ' Any OpenRouter model id that supports structured outputs works.' : ''}</span></label>
    <div class="row">${aiCfg.key ? '<button class="btn btn--quiet danger" data-a="ai-forget">Remove my key</button>' : ''}<button class="btn" data-a="go-ai">Open AI coach</button></div></section>`;
}

// ---------- render ----------
let lastPaint = Date.now();
function render(scrollTop = false) {
  heatCache = null; lastPaint = Date.now();
  const v = view();
  const main = document.getElementById('app');
  const html = v.tab === 'today' ? viewToday()
    : v.tab === 'plan' ? viewPlanTab()
    : v.tab === 'log' ? viewLog()
    : v.tab === 'history' ? viewHistory()
    : v.tab === 'progress' ? viewProgress()
    : v.tab === 'settings' ? viewSettings()
    : v.tab === 'body' ? viewBody()
    : v.name === 'muscle' ? viewMuscle(v.id)
    : v.name === 'lib' ? viewLib(v.id)
    : v.name === 'equip' ? viewEquip()
    : v.name === 'ai' ? viewAI()
    : v.name === 'plans' ? viewPlanTab()
    : v.name === 'browse' ? viewBrowse(v)
    : v.name === 'look' ? viewLook(v.id, v.mode)
    : v.name === 'plan-review' ? viewReview()
    : v.name === 'plan-build' ? viewPlanBuild()
    : v.name === 'schedule' ? viewSchedule()
    : v.name === 'welcome' ? viewWelcome()
    : v.name === 'auth' ? viewAuth()
    : v.name === 'password' ? viewPassword(false)
    : v.name === 'delete-acct' ? viewPassword(true)
    : v.name === 'summary' ? viewSummary(v.id)
    : v.name === 'session' ? (findSession(v.id) ? viewWorkout(findSession(v.id), false) : viewHistory())
    : v.name === 'exercise' ? viewExercise(v.id)
    : v.name === 'picker' ? viewPicker(v.target)
    : v.name === 'routine' ? viewRoutine(v.id)
    : v.name === 'group' ? viewGroup(v.id)
    : v.name === 'ex-edit' ? viewExEdit(v.id, v.target) : viewToday();
  const y = scrollY;
  main.innerHTML = html;
  document.body.classList.toggle('is-welcome', v.name === 'welcome');
  const rootTab = ui.stack[0].tab;
  document.querySelectorAll('.tabs [data-t]').forEach((b) => b.setAttribute('aria-current', b.dataset.t === rootTab ? 'page' : 'false'));
  document.querySelector('.tabs [data-t=today] .tabs__label').textContent = S.active ? 'Workout' : 'Train';
  scrollTo(0, scrollTop ? 0 : y);
  tick();
}

// ---------- events ----------
const entryOf = (d) => findSession(d.s)?.entries.find((e) => e.id === d.e);

function addToTarget(target, exId) {
  const ex = exById()[exId];
  const [kind, a, b] = target.split(':');
  if (kind === 'routine') {
    S.routines.find((r) => r.id === a)?.items.push({ exId, sets: ex.kind === 'cardio' ? 1 : 3 });
  } else {
    const s = findSession(a);
    if (!s) return;
    if (kind === 'session') s.entries.push(newEntry(ex, 3, s.date));
    if (kind === 'swap') { const i = s.entries.findIndex((e) => e.id === b); if (i >= 0) s.entries[i] = newEntry(ex, s.entries[i].sets?.length || 3, s.date); }
  }
  save();
}

// A tap on the body map that misses every muscle (a seam, the outline, a near miss) goes to the nearest one.
function snapMuscle(ev) {
  const svg = ev.target.closest?.('svg.fig--tap');
  const m = svg?.getScreenCTM?.();
  if (!m) return null;
  const p = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(m.inverse());
  const r = nearestRegion(svg.dataset.side, p.x, p.y);
  return r ? svg.querySelector(`[data-a="muscle"][data-id="${r}"]`) : null;
}

document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-a]') || snapMuscle(ev);
  if (!el) {
    if (ev.target.id === 'sheet') closeSheet();
    return;
  }
  const d = el.dataset;
  // Close any open options menu once one of its items is used.
  el.closest('details.menu')?.removeAttribute('open');
  switch (d.a) {
    case 'tab': return tab(d.t);
    case 'back': return back();
    case 'start': return startWorkout(d.id);
    case 'finish': return finishWorkout();
    case 'discard': return confirmSheet('Discard workout?', 'Nothing from this workout will be saved.', 'Discard', discardWorkout, true);
    case 'sheet-no': return closeSheet();
    case 'sheet-yes': { const fn = ui.confirm; closeSheet(); return fn?.(); }
    case 'set-done': {
      const e = entryOf(d), s = e?.sets[d.i];
      if (!s) return;
      if (!s.done && (s.w == null || s.w === '' || !(s.r > 0))) return toast('Enter weight and reps first.');
      s.done = !s.done;
      if (s.done) s.t = Date.now(); else delete s.t;
      save();
      const ex = exById()[e.exId], live = S.active?.id === d.s, rest = restFor(ex);
      if (!live) return render();
      if (!s.done) { delete e.restEnd; save(); stopRest(e.exId); return render(); }
      e.restEnd = Date.now() + rest * 1000; save();
      logged(ex);
      if (S.settings.focus && S.settings.rotate) return rotateOn(e);
      // Focus mode moves on to the next exercise once this one is done.
      if (S.settings.focus && !e.sets.some((x) => !x.done)) { ui.focusE = null; const nx = S.active.entries.find(isOpen); if (nx) ui.focusE = nx.id; }
      return render();
    }
    case 'cardio-done': {
      const e = entryOf(d);
      if (!e) return;
      if (!e.cardio.done && !(e.cardio.min > 0)) return toast('Enter minutes first.');
      e.cardio.done = !e.cardio.done; save();
      if (S.active?.id === d.s) { if (e.cardio.done) logged(exById()[e.exId]); else stopRest(e.exId); }
      return render();
    }
    case 'set-add': { const e = entryOf(d); const l = e.sets[e.sets.length - 1] || {}; e.sets.push({ w: l.w ?? null, r: l.r ?? null, rir: null, done: false }); save(); return render(); }
    case 'set-remove': { const e = entryOf(d); e.sets.pop(); save(); return render(); }
    case 'fx': {
      const e = entryOf(d), s = e?.sets[d.i], ex = exById()[e?.exId];
      if (!s) return;
      if (d.k === 'w') {
        const old = s.w, base = s.w ?? (isBarbell(ex) ? BAR[unit()] - Number(d.d) * (ex?.inc || 5) : 0);
        s.w = Math.max(0, round(base + Number(d.d) * (ex?.inc || 5), 0.25));
        e.sets.slice(Number(d.i) + 1).forEach((x) => { if (!x.done && x.w === old) x.w = s.w; });
      } else s.r = Math.max(1, (s.r || 0) + Number(d.d));
      save(); return render();
    }
    case 'fx-rir': { const s = entryOf(d)?.sets[d.i]; if (!s) return; const v = Number(d.v); s.rir = s.rir === v ? null : v; save(); return render(); }
    case 'fx-go': ui.focusE = d.e; return render(true);
    case 'fx-move': { const s = findSession(d.s); if (s) moveFocus(s, Number(d.d)); return render(true); }
    case 'focus-toggle': S.settings.focus = !S.settings.focus; save(); return render(true);
    case 'entry-up': case 'entry-down': {
      const s = findSession(d.s), i = s.entries.findIndex((e) => e.id === d.e), j = i + (d.a === 'entry-up' ? -1 : 1);
      [s.entries[i], s.entries[j]] = [s.entries[j], s.entries[i]]; save(); return render();
    }
    case 'entry-remove': {
      const s = findSession(d.s);
      return confirmSheet('Remove exercise?', 'Its sets in this workout will be removed.', 'Remove', () => { s.entries = s.entries.filter((e) => e.id !== d.e); save(); render(); }, true);
    }
    case 'ex-r': ui.exR = d.id; ui.exN = 24; return render();
    case 'ex-more': ui.exN = (ui.exN || 24) + 48; return render();
    case 'cool-all': return confirmSheet('Cool everything down?', 'Every muscle shows as ready again. Your logged workouts stay in Log.', 'Cool down', () => { S.settings.coolPrev = S.settings.coolAt || 0; S.settings.coolAt = Date.now(); save(); render(); });
    case 'cool-undo': S.settings.coolAt = S.settings.coolPrev || 0; delete S.settings.coolPrev; save(); return render();
    case 'session-delete':
      return confirmSheet('Delete workout?', 'This removes it from your history and progress for good.', 'Delete', () => { S.sessions = S.sessions.filter((s) => s.id !== d.id); tombstone(S, 'sessions', d.id); save(); back(); toast('Workout deleted.'); }, true);
    case 'pick': ui.filter = ''; return go({ name: 'picker', target: d.target });
    case 'muscle': ui.libFilter = 'p'; ui.fillSlot = null; if (!LIB) loadLib(); return go({ name: 'muscle', id: d.id });
    case 'lib': if (!LIB) loadLib(); return go({ name: 'lib', id: d.id });
    case 'lib-add': {
      if (ui.fillSlot && S.active?.entries.some((e) => e.id === ui.fillSlot.e)) {
        const f = ui.fillSlot; ui.fillSlot = null;
        fillSlot(f.s, f.e, ensureExercise(d.id)); tab('today');
        return setTimeout(() => document.getElementById(`e-${f.e}`)?.scrollIntoView({ block: 'center' }), 0);
      }
      return addSheet(d.id);
    }
    case 'qlog-lib': { if (!LIB_BY[d.id]) return; const ex = ensureExercise(d.id); return openQuick(ex); }
    case 'qlog': return openQuick(exById()[d.id]);
    case 'q-log': return quickLog();
    case 'q-undo': return quickUndo();
    case 'q-done': { const q = ui.quick; closeSheet(); ui.quick = null; return q?.undo && toast('Saved. Find it in Log.'); }
    case 'q-rir': { quickRead(); const v = Number(d.v); ui.quick.rir = ui.quick.rir === v ? null : v; return quickSheet(); }
    case 'q-step': {
      quickRead();
      const q = ui.quick, ex = exById()[q.exId], dir = Number(d.d);
      if (d.k === 'w') { const base = q.w ?? (isBarbell(ex) ? BAR[unit()] - dir * (ex?.inc || 5) : 0); q.w = Math.max(0, round(base + dir * (ex?.inc || 5), 0.25)); }
      else if (d.k === 'r') q.r = Math.max(1, (q.r || 0) + dir);
      else q.min = Math.max(0, (q.min || 0) + dir * 5);
      return quickSheet();
    }
    case 'quick-add': return buildR() ? addLibTo(ui.build, d.id) : addSheet(d.id);
    case 'add-to': return addLibTo(d.to, d.id || ui.addLib);
    case 'build-browse': ui.build = d.id; return tab('body');
    case 'build-end': { const r = buildR(); ui.build = null; render(); return r && toast(`${r.name} saved. Start it from Today, under Other workouts.`); }
    case 'session-plan': return sessionToPlan(d.s);
    case 'save-as-session': {
      const s = findSession(d.s);
      if (!s) return;
      const items = s.entries.filter((e) => !e.slot && exById()[e.exId]).map((e) => ({ exId: e.exId, sets: e.cardio ? 1 : Math.max(1, e.sets.length) }));
      const r = { id: uid(), name: s.name === 'Workout' ? `Session ${S.routines.length + 1}` : s.name, items };
      S.routines.push(r); save(); go({ name: 'routine', id: r.id });
      return toast('Saved. Rename it here if you like.');
    }
    case 'go-plans': return tab('plan');
    case 'log-seg': ui.logSeg = d.v; return render();
    case 'go-ai': return go({ name: 'ai' });
    case 'ai-auth': ui.authMode = d.m; ui.afterAuth = 'ai'; return go({ name: 'auth' });
    case 'ai-idea': { ui.ai.desc = (ui.aiIdeas || AI_IDEAS)[Number(d.i)]; render(); return document.getElementById('ai-desc')?.focus(); }
    case 'ai-again': return aiMake(ui.ai.desc);
    case 'ai-start': return ui.ai?.result && aiStart(ui.ai.result, Number(d.i));
    case 'ai-plan': return ui.ai?.result && aiPlan(ui.ai.result);
    case 'ai-group': { if (!ui.ai?.result) return; const res = ui.ai.result, made = aiSaveSessions(res); const g = { id: uid(), name: res.title, routineIds: made.map((r) => r.id), days: [...(res.days || [])] }; (S.groups ||= []).push(g); save(); ui.stack = [{ tab: 'plan' }, { name: 'group', id: g.id }]; render(true); return toast('Saved as a group. Nothing is scheduled.'); }
    case 'ai-save': { if (!ui.ai?.result) return; const m = aiSaveSessions(ui.ai.result); tab('today'); return toast(`${m.length === 1 ? m[0].name : `${m.length} sessions`} saved. Start from Today, under Other workouts.`); }
    case 'ai-provider': if (aiCfg.provider !== d.v) { aiCfg = { ...AI_BLANK, provider: d.v }; saveAi(); } return render();
    case 'ai-forget': aiCfg.key = ''; saveAi(); render(); return toast('Key removed from this device.');
    case 'go-plan-build': ui.draft = null; return go({ name: 'plan-build' });
    case 'go-schedule': ui.stack = [{ tab: 'plan' }, { name: 'schedule' }]; return render(true);
    case 'go-build': ui.bd ||= newDraft(); ui.bN = 24; if (!LIB) loadLib(); return go({ name: 'browse' });
    case 'go-browse-plan': ui.bSes = { id: d.id, i: 0 }; if (!LIB) loadLib(); return go({ name: 'browse', plan: d.id });
    case 'b-ses': ui.bSes.i = Number(d.i); return render();
    case 'look': { const v = view(), mode = v.name === 'look' ? v.mode : v.plan ? 'plan' : 'build'; ui.lookSets = 3; return go({ name: 'look', id: d.id, mode }); }
    case 'b-add': {
      const added = toggleItem(ui.bd ||= newDraft(), d.id, Number(d.sets) || 3);
      if (added && view().name === 'look') toast(`Added to ${ui.bd.workouts[ui.bd.cur].name}.`);
      return render();
    }
    case 'b-lsets': ui.lookSets = clampSets((ui.lookSets || 3) + Number(d.d)); return render();
    case 'b-more': ui.bN = (ui.bN || 24) + 48; return render();
    case 'b-wsheet': return workoutSheet();
    case 'b-wpick': ui.bd.cur = Number(d.i); closeSheet(); return render();
    case 'b-wnew': if (!addWorkout(ui.bd)) toast('That is the most workouts a plan can have.'); closeSheet(); return render();
    case 'b-filter': return filterPop();
    case 'b-fm': { const f = bf(); f.muscles = f.muscles.includes(d.id) ? f.muscles.filter((x) => x !== d.id) : [...f.muscles, d.id]; ui.bN = 24; return filterPop(); }
    case 'b-fclear': ui.bf = { ...NO_FILTER, q: bf().q, mine: true }; ui.bN = 24; return filterPop();
    case 'b-fshow': closeSheet(); return render();
    case 'b-clear': {
      const f = bf();
      if (d.k === 'muscle') f.muscles = f.muscles.filter((x) => x !== d.v);
      else if (d.k === 'equip') { f.mine = true; f.equip = null; }
      else if (d.k === 'level') f.level = 0;
      else if (d.k === 'type') f.type = '';
      ui.bN = 24; return render();
    }
    case 'go-review': return go({ name: 'plan-review' });
    case 'bd-w': ui.bd.cur = Number(d.i); return render();
    case 'bd-add-w': if (!addWorkout(ui.bd)) toast('That is the most workouts a plan can have.'); return render();
    case 'bd-del-w': {
      const w = ui.bd.workouts[ui.bd.cur], drop = () => { removeWorkout(ui.bd, ui.bd.cur); render(); };
      return w.items.length ? confirmSheet(`Remove ${w.name}?`, `Its ${exCount(w.items.length)} come out of this plan.`, 'Remove', drop, true) : drop();
    }
    case 'bd-sets': stepSets(ui.bd, ui.bd.cur, Number(d.i), Number(d.d)); return render();
    case 'bd-move': moveItem(ui.bd, ui.bd.cur, Number(d.i), Number(d.d)); return render();
    case 'bd-del': removeItem(ui.bd, ui.bd.cur, Number(d.i)); return render();
    case 'bd-browse': ui.stack = [{ tab: 'plan' }, { name: 'browse' }]; return render(true);
    case 'when': return openWhen(d.src, d.id, d.m || 'schedule');
    case 'when-mode': ui.when.mode = d.v; return whenSheet();
    case 'when-idx': ui.when.idx = Number(d.i); return whenSheet();
    case 'when-day': { const w = ui.when, v = Number(d.v); w.days = w.days.includes(v) ? w.days.filter((x) => x !== v) : [...w.days, v]; return whenSheet(); }
    case 'when-weeks': ui.when.weeks = Number(d.v); return whenSheet();
    case 'when-go': {
      const w = ui.when;
      if (!w) return;
      if (!w.days.length) return toast('Pick at least one training day.');
      if (w.mode === 'now' && S.active) { closeSheet(); tab('today'); return toast('Finish or discard the current workout first.'); }
      const now = w.mode === 'now' ? w.idx : null;
      closeSheet();
      return w.src === 'tpl' ? choosePlan(w.id, w.days, w.weeks, now) : draftToPlan(w.days, w.weeks, now);
    }
    case 'plan-start': return startPlanSession(Number(d.i));
    case 'plan-end': return confirmSheet('End this plan?', 'Your workouts stay in your history.', 'End plan', () => { S.plan = null; save(); tab('plan'); }, true);
    case 'draft': {
      const dr = ui.draft, v = d.v;
      if (d.k === 'goal') { dr.goal = v; dr.intensity = GOALS[v].intensity; }
      else if (d.k === 'perWeek') { dr.perWeek = Number(v); dr.days = [...DEFAULT_DAYS[dr.perWeek]]; dr.split = splitFor(dr.perWeek); }
      else dr[d.k] = d.k === 'weeks' ? Number(v) : v;
      return render();
    }
    case 'draft-day': {
      const dr = ui.draft, w = Number(d.v);
      dr.days = dr.days.includes(w) ? dr.days.filter((x) => x !== w) : [...dr.days, w];
      dr.perWeek = Math.max(1, dr.days.length);
      return render();
    }
    case 'plan-create': {
      const dr = ui.draft;
      if (!dr.days.length) return toast('Pick at least one training day.');
      const go2 = () => {
        S.plan = { id: uid(), templateId: null, name: `${GOALS[dr.goal].name}: ${SPLITS[dr.split].name}`, goal: dr.goal, start: todayKey(), weeks: dr.weeks, days: [...dr.days], sessions: structuredClone(SPLITS[dr.split].sessions) };
        S.settings.intensity = dr.intensity; save(); if (!LIB) loadLib();
        ui.stack = [{ tab: 'plan' }, { name: 'schedule' }]; render(true); toast('Plan set. Exercises are picked for you; swap any from its Options.');
      };
      return S.plan ? confirmSheet('Replace your plan?', 'Your workouts stay in your history.', 'Replace', go2) : go2();
    }
    case 'intensity': S.settings.intensity = d.v; save(); return render();
    case 'slot-fill': {
      const ex = d.k === 'lib' ? ensureExercise(d.id) : exById()[d.id];
      if (ex) fillSlot(d.s, d.e, ex);
      return render();
    }
    case 'slot-skip': { const s = findSession(d.s); s.entries = s.entries.filter((e) => e.id !== d.e); save(); return render(); }
    case 'slot-more': ui.fillSlot = { s: d.s, e: d.e }; ui.libFilter = 'p'; return go({ name: 'muscle', id: d.r });
    case 'bonus': return addBonus([ui.bonus[Number(d.i)]]);
    case 'bonus-all': return addBonus(ui.bonus);
    case 'guest': acct.welcomed = true; saveAcct(); return tab('body');
    case 'go-auth': ui.authMode = d.m; ui.afterAuth = null; return go({ name: 'auth' });
    case 'auth-mode': ui.authMode = d.m; return render();
    case 'go-password': return go({ name: 'password' });
    case 'go-delete-acct': return go({ name: 'delete-acct' });
    case 'sync': toast('Syncing…'); return (acct.dirty ? syncNow() : pull()).then(() => { render(); toast(acct.dirty ? 'Couldn’t sync. Check your connection.' : 'Synced.'); });
    case 'signout': return confirmSheet('Sign out?', 'Your data stays in your account. This device is cleared and goes back to a fresh guest.', 'Sign out', signOut);
    case 'lib-filter': ui.libFilter = d.v; return render();
    case 'flip': return el.classList.toggle('is-paused');
    case 'go-equip': return go({ name: 'equip' });
    case 'eq': setEq(d.k); return render();
    case 'eq-default': S.settings.equipDefault = modeOf(d.k).id; setEq(d.k); save(); return render();
    case 'rh': case 'rh-default': {
      const cur = d.a === 'rh' ? hoursFor(d.id) : S.settings.recoveryH;
      const v = Math.max(24, Math.min(168, cur + Number(d.d)));
      if (d.a === 'rh') S.settings.regionH[d.id] = v; else S.settings.recoveryH = v;
      save(); return render();
    }
    case 'rh-reset': delete S.settings.regionH[d.id]; save(); return render();
    case 'hit-cycle': {
      const h = ui.editHits, r = d.r;
      if (h.p.includes(r)) { h.p = h.p.filter((x) => x !== r); h.s.push(r); }
      else if (h.s.includes(r)) h.s = h.s.filter((x) => x !== r);
      else h.p.push(r);
      h.t = (h.t || []).filter((x) => !h.p.includes(x) && !h.s.includes(x));
      el.outerHTML = regBtn(r);
      return;
    }
    case 'pick-lib': { const ex = ensureExercise(d.id); addToTarget(d.target, ex.id); ui.stack.pop(); render(); if (d.target.startsWith('session')) setTimeout(() => scrollTo(0, document.body.scrollHeight), 0); return; }
    case 'pick-ex': addToTarget(d.target, d.id); ui.stack.pop(); render(); if (d.target.startsWith('session')) setTimeout(() => scrollTo(0, document.body.scrollHeight), 0); return;
    case 'go-session': return go({ name: 'session', id: d.id });
    case 'go-ex': return go({ name: 'exercise', id: d.id });
    case 'edit-ex': ui.editHitsFor = undefined; return go({ name: 'ex-edit', id: d.id, target: d.target });
    case 'ex-delete':
      return confirmSheet('Delete exercise?', 'It will also be removed from any routine.', 'Delete', () => {
        S.exercises = S.exercises.filter((e) => e.id !== d.id); tombstone(S, 'exercises', d.id);
        S.routines.forEach((r) => { r.items = r.items.filter((i) => i.exId !== d.id); });
        save(); back();
      }, true);
    case 'go-group': return go({ name: 'group', id: d.id });
    case 'group-new': { const g = { id: uid(), name: `Group ${S.groups.length + 1}`, routineIds: [] }; S.groups.push(g); save(); return go({ name: 'group', id: g.id }); }
    case 'g-add': findGroup(d.id)?.routineIds.push(d.r); save(); return render();
    case 'g-remove': { const g = findGroup(d.id); g.routineIds = g.routineIds.filter((x) => x !== d.r); save(); return render(); }
    case 'g-move': {
      const g = findGroup(d.id), ids = groupRoutines(g, S.routines).map((r) => r.id), i = Number(d.i), j = i + Number(d.d);
      [ids[i], ids[j]] = [ids[j], ids[i]]; g.routineIds = ids; save(); return render();
    }
    case 'g-new-routine': { const r = { id: uid(), name: `Session ${S.routines.length + 1}`, items: [] }; S.routines.push(r); findGroup(d.id)?.routineIds.push(r.id); save(); return go({ name: 'routine', id: r.id }); }
    case 'g-day': { const dr = ui.gdraft, w = Number(d.v); dr.days = dr.days.includes(w) ? dr.days.filter((x) => x !== w) : [...dr.days, w]; return render(); }
    case 'g-weeks': ui.gdraft.weeks = Number(d.v); return render();
    case 'g-schedule': return scheduleGroup(findGroup(d.id));
    case 'g-delete': return confirmSheet('Delete group?', 'Its workouts stay in your saved sessions, and your history stays.', 'Delete', () => { S.groups = S.groups.filter((g) => g.id !== d.id); tombstone(S, 'groups', d.id); save(); back(); }, true);
    case 'new-routine': { const r = { id: uid(), name: `Session ${S.routines.length + 1}`, items: [] }; S.routines.push(r); save(); return go({ name: 'routine', id: r.id }); }
    case 'edit-routine': return go({ name: 'routine', id: d.id });
    case 'r-sets': { const it = S.routines.find((r) => r.id === d.id).items[d.i]; it.sets = Math.max(1, Math.min(10, it.sets + Number(d.d))); save(); return render(); }
    case 'r-move': { const items = S.routines.find((r) => r.id === d.id).items, i = Number(d.i), j = i + Number(d.d); [items[i], items[j]] = [items[j], items[i]]; save(); return render(); }
    case 'r-del-item': { S.routines.find((r) => r.id === d.id).items.splice(d.i, 1); save(); return render(); }
    case 'r-delete': return confirmSheet('Delete session?', 'Workouts you already logged with it stay in your history.', 'Delete', () => { S.routines = S.routines.filter((r) => r.id !== d.id); tombstone(S, 'routines', d.id); S.groups.forEach((g) => { g.routineIds = g.routineIds.filter((x) => x !== d.id); }); save(); back(); }, true);
    case 'unit': S.settings.unit = d.u; save(); return render();
    case 'reader': return document.querySelector('legible-reader')?.toggle(true);
    case 'export': return exportBackup();
    case 'wipe': return confirmSheet('Delete all data?', acct.email ? 'Every workout, routine and setting will be erased, on this device and in your account. Export a backup first if you might want it.' : 'Every workout, routine and setting on this device will be erased. Export a backup first if you might want it.', 'Delete everything', () => { S = fresh(); acct.force = true; saveAcct(); save(); tab('body'); toast('All data deleted.'); }, true);
  }
});

document.addEventListener('toggle', (ev) => {
  const id = ev.target.dataset?.how;
  if (id != null) (ui.howOpen ||= {})[id] = ev.target.open;
}, true);
document.addEventListener('focusin', (ev) => { if (ev.target.matches('input.in.num')) setTimeout(() => ev.target.select?.(), 0); });

document.addEventListener('input', (ev) => {
  const d = ev.target.dataset;
  if (d.f === 'ex-q') {
    ui.exQ = ev.target.value; ui.exN = 24;
    const tmp = document.createElement('div');
    tmp.innerHTML = exList();
    document.getElementById('ex-list')?.replaceWith(tmp.firstElementChild);
    return;
  }
  if (d.f === 'b-q') {
    bf().q = ev.target.value; ui.bN = 24;
    const tmp = document.createElement('div');
    tmp.innerHTML = browseGrid();
    document.getElementById('b-grid')?.replaceWith(tmp.firstElementChild);
    return;
  }
  if (d.f === 'bd-name') { if (ui.bd) ui.bd.name = ev.target.value; return; }
  if (d.f === 'filter') {
    ui.filter = ev.target.value;
    const tmp = document.createElement('div');
    tmp.innerHTML = viewPicker(view().target);
    document.getElementById('pick-list').replaceWith(tmp.querySelector('#pick-list'));
  }
});

const toNum = (v) => { const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) && n >= 0 ? n : null; };

document.addEventListener('change', async (ev) => {
  const t = ev.target, d = t.dataset;
  switch (d.f) {
    case 'b-fe': { const f = bf(), v = t.value; f.mine = v === 'mine'; f.equip = v === 'mine' || v === 'any' ? null : [v]; ui.bN = 24; return filterPop(); }
    case 'b-fl': bf().level = Number(t.value); ui.bN = 24; return filterPop();
    case 'b-ft': bf().type = t.value; ui.bN = 24; return filterPop();
    case 'w': case 'r': case 'rir': {
      const e = entryOf(d), s = e?.sets[d.i];
      if (!s) return;
      const old = s[d.f], val = toNum(t.value);
      s[d.f] = d.f === 'w' ? val : val == null ? null : Math.round(val);
      // A new weight on one set carries to the unchecked sets after it that still had the old weight.
      if (d.f === 'w') e.sets.slice(Number(d.i) + 1).forEach((x) => { if (!x.done && x.w === old) x.w = val; });
      save();
      if (d.f === 'w') document.querySelectorAll(`[data-f=w][data-e="${d.e}"]`).forEach((inp) => { inp.value = num(e.sets[inp.dataset.i].w); });
      return;
    }
    case 'c-min': case 'c-dist': case 'c-hr': { const e = entryOf(d); e.cardio[d.f.slice(2)] = toNum(t.value); return save(); }
    case 'note': { const s = findSession(d.s); if (s) { s.note = t.value; save(); } return; }
    case 'set-rest': S.settings.rest = Math.max(0, Math.round(toNum(t.value) ?? 180)); S.settings.restOwn = true; return save();
    case 'set-target': S.settings.target = Math.max(1, Math.round(toNum(t.value) ?? 10)); return save();
    case 'set-rir': S.settings.rir = t.checked; return save();
    case 'set-focus': S.settings.focus = t.checked; return save();
    case 'set-rotate': S.settings.rotate = t.checked; return save();
    case 'set-howto': S.settings.howTo = t.checked; return save();
    case 'set-restalert': {
      if (!t.checked) { S.settings.restAlert = false; return save(); }
      if (typeof Notification === 'undefined') { t.checked = false; return toast('This browser can’t show notifications. On iPhone, add the app to your Home Screen first.'); }
      const p = await Notification.requestPermission().catch(() => 'denied');
      S.settings.restAlert = p === 'granted'; t.checked = S.settings.restAlert; save();
      return toast(S.settings.restAlert ? 'Rest alerts on.' : 'Notifications are blocked. Allow them in your browser settings.');
    }
    case 'track': {
      const u = new Set(S.settings.untracked);
      if (t.checked) u.delete(d.id); else u.add(d.id);
      S.settings.untracked = [...u]; save(); return render();
    }
    case 'equip': {
      const e = new Set(modeEquip('gym', S.settings.equip));
      if (t.checked) e.add(d.id); else e.delete(d.id);
      S.settings.equip = EQUIPMENT.map((x) => x.id).filter((x) => x === 'bw' || e.has(x));
      if (S.settings.equip.length === EQUIPMENT.length) S.settings.equip = null;
      save(); return render();
    }
    case 'g-name': { const g = findGroup(d.id); g.name = t.value.trim() || 'Group'; return save(); }
    case 'r-name': { const r = S.routines.find((x) => x.id === d.id); r.name = t.value.trim() || 'Routine'; return save(); }
    case 'import': return importBackup(t.files[0]);
    case 'ai-key': { const k = t.value.trim(); if (!k) return; aiCfg.key = k; saveAi(); render(); return toast('Key saved on this device.'); }
    case 'ai-model': aiCfg.model = t.value.trim(); return saveAi();
  }
});

document.addEventListener('submit', (ev) => {
  ev.preventDefault();
  const f = ev.target;
  if (f.dataset.form === 'body') {
    const w = toNum(f.querySelector('#bw-in').value);
    if (!w) return toast('Enter a weight.');
    const today = localDate(Date.now());
    S.body = S.body.filter((b) => b.date !== today).concat({ date: today, w });
    save(); render(); return toast('Weight logged for today.');
  }
  if (['auth', 'password', 'delete-acct'].includes(f.dataset.form)) return submitAccount(f);
  if (f.dataset.form === 'ai') {
    const desc = String(new FormData(f).get('desc') || '').trim();
    if (desc.length < 3) return toast('Describe the workout you want.');
    return aiMake(desc);
  }
  if (f.dataset.form === 'new-session') {
    const r = { id: uid(), name: String(new FormData(f).get('name') || '').trim() || `Session ${S.routines.length + 1}`, items: [] };
    S.routines.push(r);
    return addLibTo(r.id, ui.addLib);
  }
  if (f.dataset.form === 'ex') {
    const fd = new FormData(f), g = (k) => fd.get(k);
    const kind = g('kind');
    const repMin = Math.max(1, Math.round(toNum(g('repMin')) ?? 8)), repMax = Math.max(repMin, Math.round(toNum(g('repMax')) ?? 12));
    const hits = ui.editHits || { p: [], s: [], t: [] };
    const data = { name: String(g('name')).trim(), kind, muscle: kind === 'cardio' ? 'Cardio' : REGION[hits.p[0]]?.name || 'Other', repMin, repMax, inc: toNum(g('inc')) ?? 5, rest: Math.round(toNum(g('rest')) ?? S.settings.rest), bw: g('bw') === 'on' };
    // Its own rest time only if it differs from the default (or it already had one).
    data.restOwn = data.rest > 0 && (data.rest !== S.settings.rest || !!exById()[f.dataset.id]?.restOwn);
    if (kind !== 'cardio') data.hits = hits;
    if (!data.name) return toast('Give the exercise a name.');
    if (kind !== 'cardio' && !hits.p.length) return toast('Pick at least one main muscle.');
    const id = f.dataset.id;
    if (id) Object.assign(S.exercises.find((e) => e.id === id), data);
    else {
      const ex = { id: uid(), ...data };
      S.exercises.push(ex);
      if (f.dataset.target) { addToTarget(f.dataset.target, ex.id); ui.stack.pop(); }
    }
    ui.editHitsFor = null; save(); back(); toast('Exercise saved.');
  }
});

async function submitAccount(f) {
  const fd = new FormData(f), errEl = f.querySelector('.auth-err'), btn = f.querySelector('button.btn');
  const fail = (m) => { errEl.textContent = m; errEl.hidden = false; btn.disabled = false; };
  if (!navigator.onLine) return fail('You’re offline. Connect to the internet and try again.');
  btn.disabled = true; errEl.hidden = true;
  try {
    if (f.dataset.form === 'auth') {
      const r = await api(ui.authMode === 'signup' ? 'signup' : 'login', { method: 'POST', body: { email: fd.get('email'), password: fd.get('password') } });
      if (!r.ok) return fail(r.data?.error || 'That didn’t work. Try again.');
      return afterSignIn(r.data.email);
    }
    if (f.dataset.form === 'password') {
      const r = await api('password', { method: 'POST', body: { old: fd.get('old'), password: fd.get('password') } });
      if (!r.ok) return fail(r.data?.error || 'That didn’t work. Try again.');
      back(); return toast('Password changed.');
    }
    const r = await api('account', { method: 'DELETE', body: { password: fd.get('old') } });
    if (!r.ok) return fail(r.data?.error || 'That didn’t work. Try again.');
    acct = { ...acct, email: null, rev: 0, dirty: false, syncedAt: 0 }; saveAcct();
    tab('settings'); toast('Account deleted. Your data is still on this device.');
  } catch { fail('Couldn’t reach the server. Try again.'); }
}

async function signOut() {
  if (acct.dirty) await syncNow();
  if (acct.dirty) return toast('Couldn’t save your latest changes. Connect to the internet, then sign out.');
  await api('logout', { method: 'POST', body: {} }).catch(() => {});
  acct = { email: null, rev: 0, dirty: false, syncedAt: 0, welcomed: false, force: false }; saveAcct(); aiServer = null;
  S = fresh(); save({ sync: false }); ui.prevHeat = null; ui.ai = null;
  aiCfg = { ...AI_BLANK }; saveAi(); // a shared device shouldn't keep the last person's key
  ui.stack = [{ tab: 'body' }, { name: 'welcome' }]; render(true);
}

function exportBackup() {
  const blob = new Blob([JSON.stringify(S, null, 1)], { type: 'application/json' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `hypertrophy-backup-${localDate(Date.now())}.json` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

async function importBackup(file) {
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!Array.isArray(data.sessions) || !Array.isArray(data.exercises) || !Array.isArray(data.routines)) throw new Error('shape');
    confirmSheet('Replace all data?', `This backup has ${data.sessions.length} workouts. Everything on this device will be replaced by it.`, 'Replace', () => {
      S = normalise(data); acct.force = true; saveAcct(); save(); tab('today'); toast('Backup imported.');
    }, true);
  } catch { toast('That file isn’t a Hypertrophy backup.'); }
}

// ---------- boot ----------
document.getElementById('rest').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-rest]'), t = timers.find((x) => x.key === b?.closest('[data-key]')?.dataset.key);
  if (!b || !t) return;
  clearRestNotice();
  if (b.dataset.rest === 'skip') return stopRest(t.key);
  t.end += Number(b.dataset.rest) * 1000; t.total = Math.max(t.total, (t.end - Date.now()) / 1000); t.beeped = false;
  saveTimers(); tick();
});
document.querySelector('.tabs').addEventListener('click', (ev) => { const b = ev.target.closest('[data-t]'); if (b) tab(b.dataset.t); });
document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && !document.getElementById('sheet').hidden) closeSheet();
  // The body-map muscles are SVG groups with role=button: make Enter and Space press them.
  if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.matches?.('g[role=button]')) { ev.preventDefault(); ev.target.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
});

// Live countdowns tick every second; the map recolours every 30 s while it is on screen.
setInterval(() => {
  const now = Date.now();
  document.querySelectorAll('[data-left]').forEach((el) => {
    const ms = Number(el.dataset.left) - now;
    el.textContent = el.dataset.fmt === 'long' ? longLeft(ms) : shortLeft(ms);
  });
  const v = view(), live = v.tab === 'body' || (v.tab === 'today' && !S.active) || v.name === 'muscle';
  const typing = document.activeElement?.matches?.('input, textarea, select');
  if (live && !typing && now - lastPaint > 30000 && document.getElementById('sheet').hidden) { lastPaint = now; render(); }
}, 1000);

// Legible Reader: drive it from Settings instead of its floating button, and keep the browser bar in step with the theme.
customElements.whenDefined('legible-reader').then(() => {
  const r = document.querySelector('legible-reader');
  try { const sh = new CSSStyleSheet(); sh.replaceSync('.aa{display:none!important}.panel{padding-top:calc(16px + env(safe-area-inset-top,0px));padding-bottom:calc(16px + env(safe-area-inset-bottom,0px))}'); r.shadowRoot.adoptedStyleSheets = [sh]; } catch { /* old browser: button stays */ }
});
const syncThemeColor = () => { const c = getComputedStyle(document.body).getPropertyValue('--bg').trim(); document.querySelector('meta[name=theme-color]')?.setAttribute('content', c || '#fafaf9'); };
// The reader only stores prefs on "Save as my default"; in an app every change should stick.
document.addEventListener('legible-change', (ev) => {
  try { localStorage.setItem('legible.prefs.v1', JSON.stringify(ev.detail.prefs)); } catch { /* storage blocked */ }
  setTimeout(syncThemeColor, 0);
});

if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
if (S.active) keepAwake(true);
if (S.active) ui.stack = [{ tab: 'today' }];
if (!acct.welcomed) ui.stack = [{ tab: 'body' }, { name: 'welcome' }];
render(true);
if (acct.email) { if (acct.dirty) syncNow(); else pull(); }
if (S.plan || S.active) loadLib();
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') pull(); else if (acct.dirty) syncNow(); });
syncThemeColor();
