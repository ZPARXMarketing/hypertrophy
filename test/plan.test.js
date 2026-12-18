import { test } from 'node:test';
import assert from 'node:assert/strict';
import { schedule, setsFor, bonusSets, focusOf, PLANS, SPLITS, rotation, freshest } from '../plan.js';
import { merge, tombstone } from '../sync.js';
import { STARTER_HITS } from '../body.js';
import { EXERCISES } from '../data.js';

const plan = { start: '2026-11-09', weeks: 2, days: [1, 3, 5], sessions: [{ name: 'A' }, { name: 'B' }, { name: 'C' }] };

test('schedule rotates sessions on training days and marks missed days', () => {
  const days = schedule(plan, [{ date: '2026-11-09T18:00:00', idx: 0 }], '2026-11-13');
  assert.equal(days.length, 6);
  assert.deepEqual(days.slice(0, 3).map((d) => d.state), ['done', 'missed', 'today']);
  // A missed day doesn't skip a session: Friday gets B, the next one after A.
  assert.equal(days[2].session, 1);
  assert.deepEqual(days.slice(3).map((d) => d.session), [2, 0, 1]);
});

test('a workout on a rest day still shows as done', () => {
  const days = schedule(plan, [{ date: '2026-11-10T09:00:00', idx: 0 }], '2026-11-10');
  assert.equal(days[1].date, '2026-11-10');
  assert.equal(days[1].state, 'done');
  assert.equal(days[0].state, 'missed');
});

test('intensity shifts sets, never below one', () => {
  assert.equal(setsFor(3, 'light'), 2);
  assert.equal(setsFor(3, 'hard'), 4);
  assert.equal(setsFor(1, 'light'), 1);
});

test('bonus sets: today\'s main muscles that are not red, coolest first', () => {
  const exById = { bench: { id: 'bench', kind: 'weight' }, curl: { id: 'curl', kind: 'weight' } };
  const entries = [
    { id: 'a', exId: 'bench', sets: [{ w: 1, r: 1, done: true }] },
    { id: 'b', exId: 'curl', sets: [{ w: 1, r: 1, done: true }] },
  ];
  const out = bonusSets(entries, exById, { chest: { heat: 1 }, biceps: { heat: 0.33 } });
  assert.deepEqual(out.map((o) => o.region), ['biceps']);
  assert.equal(out[0].entryId, 'b');
});

test('ready-made gym plans only use starter exercises; custom splits have focus', () => {
  const ids = new Set(EXERCISES.map((e) => e.id));
  for (const p of PLANS.filter((x) => x.equip === 'gym')) for (const s of p.sessions) for (const it of s.items) assert.ok(ids.has(it.ref), it.ref);
  for (const sp of Object.values(SPLITS)) for (const s of sp.sessions) assert.ok(s.focus.length >= 5);
  assert.deepEqual(focusOf(PLANS[0].sessions[0], (ref) => ({ id: ref, hits: STARTER_HITS[ref] })).slice(0, 2), ['quads', 'glutes']);
});

test('merge keeps guest and account data, local wins, deletions stick', () => {
  const local = { sessions: [{ id: 'g1', date: '2026-01-02' }, { id: 'both', date: '2026-01-01', v: 'local' }], exercises: [], routines: [], body: [{ date: '2026-01-01', w: 180 }], settings: { unit: 'kg' }, deleted: {} };
  const remote = { sessions: [{ id: 'r1', date: '2026-01-03' }, { id: 'both', date: '2026-01-01', v: 'remote' }, { id: 'gone', date: '2025-12-01' }], exercises: [], routines: [], body: [], settings: { unit: 'lb', rest: 90 }, deleted: {} };
  tombstone(local, 'sessions', 'gone');
  const m = merge(local, remote);
  assert.deepEqual(m.sessions.map((s) => s.id), ['both', 'g1', 'r1']);
  assert.equal(m.sessions[0].v, 'local');
  assert.deepEqual(m.settings, { unit: 'kg', rest: 90 });
  assert.equal(m.body.length, 1);
  assert.deepEqual(m.deleted.sessions, ['gone']);
});

test('rotation: a session done out of order does not skip the one it replaced', () => {
  const nth = rotation([0, 2], 3);
  assert.deepEqual([nth(0), nth(1), nth(2)], [1, 0, 1]);
  const all = rotation([0, 1, 2], 3);
  assert.equal(all(0), 0);
  const days = schedule(plan, [{ date: '2026-11-09T18:00:00', idx: 2 }], '2026-11-11');
  assert.deepEqual(days.slice(1, 4).map((d) => d.session), [0, 1, 0]);
});

test('freshest: offers the coolest other option when the planned one is still red', () => {
  const opts = [{ focus: ['chest', 'triceps'] }, { focus: ['quads', 'glutes'] }, { focus: ['lats', 'biceps'] }];
  const heat = { chest: { heat: 0.9 }, triceps: { heat: 0.2 }, quads: { heat: 0.1 }, glutes: { heat: 0 }, lats: { heat: 0.7 } };
  assert.deepEqual(freshest(opts, 0, heat), { hot: ['chest'], alt: 1 });
  assert.deepEqual(freshest(opts, 1, heat), { hot: [], alt: null });
});

test('floor group: floor-only moves that cover the whole body except what needs a pull', async () => {
  const { readFileSync } = await import('node:fs');
  const { EXTRAS } = await import('../body.js');
  const { GROUP } = await import('../plan.js');
  const lib = Object.fromEntries([...JSON.parse(readFileSync(new URL('../library.json', import.meta.url))), ...EXTRAS].map((x) => [x.id, x]));
  const g = GROUP['floor-fb3'];
  assert.equal(g.sessions.length, 3);
  const hit = new Set();
  for (const s of g.sessions) for (const it of s.items) {
    const x = lib[it.ref];
    assert.ok(x, it.ref);
    assert.equal(x.e, 'bw', it.ref);
    for (const r of [...x.p, ...x.s]) hit.add(r);
  }
  for (const r of ['chest', 'shoulders', 'triceps', 'abs', 'traps', 'lowerback', 'glutes', 'quads', 'adductors', 'hamstrings', 'calves']) assert.ok(hit.has(r), r);
});

test('a group schedules as a plan of its sessions, in order, skipping deleted ones', async () => {
  const { groupPlan } = await import('../plan.js');
  const routines = [{ id: 'b', name: 'B', items: [{ exId: 'squat', sets: 3 }] }, { id: 'a', name: 'A', items: [{ exId: 'bench', sets: 2 }] }];
  const p = groupPlan({ id: 'g', name: 'G', routineIds: ['a', 'gone', 'b'] }, routines, { id: 'p', start: '2026-11-09', days: [1, 4], weeks: 4 });
  assert.deepEqual(p.sessions.map((s) => s.name), ['A', 'B']);
  assert.deepEqual(p.sessions[0].items, [{ ref: 'bench', sets: 2 }]);
  assert.equal(p.groupId, 'g');
  assert.equal(schedule(p, [], '2026-11-09').length, 8);
});

test('merge joins groups and keeps group deletions', () => {
  const base = { sessions: [], exercises: [], routines: [], body: [], settings: {}, deleted: {} };
  const local = { ...base, groups: [{ id: 'g1' }, { id: 'g2' }] }, remote = { ...base, groups: [{ id: 'g3' }] };
  tombstone(local, 'groups', 'g2');
  assert.deepEqual(merge(local, remote).groups.map((g) => g.id).sort(), ['g1', 'g3']);
});
