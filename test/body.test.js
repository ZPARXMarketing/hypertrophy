import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recovery, workEvents, intensity, heatColor, hitsOf, exercisesFor, isDue, statusOf, shortLeft, longLeft, regionSets, equipLabel, REGIONS } from '../body.js';

const H = 3600e3, D = 24 * H;
const ex = {
  bench: { id: 'bench', kind: 'weight', muscle: 'Chest' },
  curl: { id: 'curl', kind: 'weight', muscle: 'Biceps' },
  custom: { id: 'c', kind: 'weight', muscle: 'Back' },
  run: { id: 'run', kind: 'cardio', muscle: 'Cardio' },
};
const sets = (n, t) => Array.from({ length: n }, () => ({ w: 100, r: 8, done: true, ...(t ? { t } : {}) }));
const session = (date, ...entries) => ({ id: date, date: new Date(date).toISOString(), end: new Date(date + H).toISOString(), entries });

test('three main sets heat a muscle to full red; helpers get less', () => {
  const t0 = Date.UTC(2026, 0, 5, 12);
  const ev = workEvents([session(t0, { exId: 'bench', sets: sets(3) })], null, ex);
  const st = recovery(ev, { now: t0 + H });
  assert.equal(st.chest.heat, 1);
  assert.equal(st.triceps.heat, 0.5, 'a helper gets half');
  assert.equal(st.biceps.heat, 0);
  assert.equal(st.chest.left, 72 * H);
});

test('heat clears in a straight line over the recovery window', () => {
  const t0 = Date.UTC(2026, 0, 5, 12), end = t0 + H;
  const ev = workEvents([session(t0, { exId: 'bench', sets: sets(3) })], null, ex);
  assert.equal(recovery(ev, { now: end + 1.5 * D }).chest.heat, 0.5);
  assert.equal(recovery(ev, { now: end + 3 * D }).chest.heat, 0);
  assert.equal(recovery(ev, { now: end + 1.5 * D, hours: () => 48 }).chest.heat, 0.25);
});

test('training again while fatigued stacks, capped at 1', () => {
  const t0 = Date.UTC(2026, 0, 5, 12);
  const ev = workEvents([session(t0, { exId: 'curl', sets: sets(1) }), session(t0 + 6 * H, { exId: 'curl', sets: sets(1) })], null, ex);
  const st = recovery(ev, { now: t0 + 7 * H });
  assert.ok(st.biceps.heat > intensity(1), 'two light sessions are hotter than one');
  assert.ok(st.biceps.heat <= 1);
});

test('light stabiliser work warms a muscle but does not count as trained', () => {
  const t0 = Date.UTC(2026, 0, 5, 12);
  const st = recovery([{ t: t0, region: 'calves', sets: 0.75 }], { now: t0 });
  assert.equal(st.calves.heat, 0.25);
  assert.equal(st.calves.last, null);
});

test('the live workout heats muscles as sets are checked', () => {
  const now = Date.UTC(2026, 0, 5, 12);
  const active = { date: new Date(now - 600e3).toISOString(), entries: [{ exId: 'curl', sets: [...sets(2, now - 60e3), { w: 50, r: 8, done: false }] }] };
  const st = recovery(workEvents([], active, ex, now), { now });
  assert.ok(Math.abs(st.biceps.heat - 2 / 3) < 0.01, 'two of three sets checked is orange');
});

test('cardio and unknown exercises add no heat; old labels still map', () => {
  assert.deepEqual(hitsOf(ex.run).p, []);
  assert.deepEqual(hitsOf(ex.custom).p, ['lats', 'traps']);
  assert.deepEqual(hitsOf({ id: 'z', hits: { p: ['calves'] } }), { p: ['calves'], s: [], t: [] });
});

test('due, status and countdown text', () => {
  const now = Date.UTC(2026, 0, 10);
  const never = { heat: 0, last: null, window: 72 * H };
  assert.equal(isDue(never, now), true);
  assert.equal(statusOf(never, now), 'Not trained yet');
  assert.equal(statusOf({ heat: 0, last: now - D, window: 72 * H }, now), 'Ready');
  assert.equal(statusOf({ heat: 0, last: now - 7 * D, window: 72 * H }, now), 'Due');
  assert.equal(statusOf({ heat: 0.9 }, now), 'Just worked');
  assert.equal(shortLeft(D + 4 * H + 1), '1d 4h');
  assert.equal(shortLeft(43 * 60e3), '43m');
  assert.equal(shortLeft(0), 'Ready');
  assert.equal(longLeft(D + 3723e3), '1d 01:02:03');
});

test('heat colours run blue to red', () => {
  assert.equal(heatColor(0), '#2f6bff');
  assert.equal(heatColor(1), '#ff2b2b');
  assert.equal(heatColor(2), '#ff2b2b');
});

test('exercise lists respect equipment and put main-target moves first', () => {
  const lib = [
    { id: 'a', n: 'Push-up', e: 'bw', p: ['chest'], s: ['triceps'], l: 1 },
    { id: 'b', n: 'Bench', e: 'bb', p: ['chest'], s: [], l: 1 },
    { id: 'c', n: 'Dip', e: 'bar', p: ['triceps'], s: ['chest'], l: 2 },
    { id: 'd', n: 'Close push-up', e: 'bw', p: ['triceps'], s: ['chest'], l: 1 },
  ];
  assert.deepEqual(exercisesFor(lib, 'chest', ['bw']).map((x) => x.id), ['a', 'd']);
  assert.deepEqual(exercisesFor(lib, 'chest', ['bw', 'bar', 'bb']).map((x) => x.id), ['b', 'a', 'd', 'c']);
  assert.equal(equipLabel(['bw']), 'No equipment');
  assert.equal(equipLabel(['bw', 'db']), 'Bodyweight, Dumbbells');
});

test('weekly region sets count helpers as half', () => {
  const rs = regionSets([session(Date.UTC(2026, 0, 5), { exId: 'bench', sets: sets(4) })], ex, () => true);
  assert.equal(rs.chest, 4);
  assert.equal(rs.triceps, 2);
  assert.equal(Object.keys(rs).length, REGIONS.length);
});

test('cooling everything down zeroes heat but keeps "last trained"; later work heats again', () => {
  const t0 = Date.UTC(2026, 0, 5, 12);
  const ev = workEvents([session(t0, { exId: 'bench', sets: sets(3) })], null, ex);
  const st = recovery(ev, { now: t0 + 2 * H, cool: t0 + 1.5 * H });
  assert.equal(st.chest.heat, 0);
  assert.equal(st.chest.last, t0 + H, 'still counts as trained');
  const ev2 = workEvents([session(t0, { exId: 'bench', sets: sets(3) }), session(t0 + 3 * H, { exId: 'bench', sets: sets(3) })], null, ex);
  assert.equal(recovery(ev2, { now: t0 + 5 * H, cool: t0 + 1.5 * H }).chest.heat > 0.9, true);
});
