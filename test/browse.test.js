import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { filterLib, filterCount, similar, coverRefs, newDraft, draftFromSession, toggleItem, inWorkout, draftSize, stepSets, moveItem, addWorkout, removeWorkout, filledWorkouts, NO_FILTER } from '../browse.js';
import { PLANS } from '../plan.js';

const LIB = JSON.parse(readFileSync(new URL('../library.json', import.meta.url)));

test('no filter keeps everything', () => {
  assert.equal(filterLib(LIB, NO_FILTER).length, LIB.length);
});

test('filters combine: muscle, equipment, level, type and search', () => {
  const chest = filterLib(LIB, { ...NO_FILTER, muscles: ['chest'] });
  assert.ok(chest.length > 0 && chest.every((x) => x.p.includes('chest')));
  const db = filterLib(LIB, { ...NO_FILTER, muscles: ['chest'], equip: ['db'], level: 1 });
  assert.ok(db.length > 0 && db.every((x) => x.e === 'db' && x.l === 1 && x.p.includes('chest')));
  const q = filterLib(LIB, { ...NO_FILTER, q: 'BENCH press' });
  assert.ok(q.length > 0 && q.every((x) => x.n.toLowerCase().includes('bench press')));
  const two = filterLib(LIB, { ...NO_FILTER, muscles: ['chest', 'calves'] });
  assert.ok(two.some((x) => x.p.includes('calves')) && two.some((x) => x.p.includes('chest')));
  assert.ok(filterLib(LIB, { ...NO_FILTER, type: 'cardio' }).every((x) => x.c === 'cardio'));
});

test('filter count ignores search and "what I have"', () => {
  assert.equal(filterCount({ ...NO_FILTER, q: 'x' }), 0);
  assert.equal(filterCount({ ...NO_FILTER, muscles: ['chest', 'abs'], level: 2, equip: ['db'] }, true), 3);
  assert.equal(filterCount({ ...NO_FILTER, equip: ['db'] }, false), 1);
});

test('similar: same main muscle, allowed equipment, never itself', () => {
  const x = LIB.find((y) => y.p[0] === 'chest' && y.e === 'db');
  const out = similar(LIB, x, ['db', 'bw']);
  assert.ok(out.length > 0 && out.length <= 6);
  assert.ok(out.every((y) => y.id !== x.id && y.p[0] === 'chest' && ['db', 'bw'].includes(y.e)));
});

test('cover takes from every session', () => {
  const p = PLANS[0], refs = coverRefs(p);
  assert.equal(refs.length, 4);
  assert.equal(new Set(refs).size, 4);
  assert.deepEqual(refs.slice(0, 3), p.sessions.map((s) => s.items[0].ref).slice(0, 3));
});

test('draft: add, toggle off, sets, order, workouts', () => {
  const d = newDraft();
  assert.equal(toggleItem(d, 'a'), true);
  toggleItem(d, 'b', 2);
  assert.ok(inWorkout(d, 'a'));
  assert.equal(toggleItem(d, 'a'), false);
  assert.ok(!inWorkout(d, 'a'));
  toggleItem(d, 'a');
  moveItem(d, 0, 1, -1);
  assert.deepEqual(d.workouts[0].items.map((i) => i.id), ['a', 'b']);
  moveItem(d, 0, 0, -1); // out of range: nothing happens
  assert.deepEqual(d.workouts[0].items.map((i) => i.id), ['a', 'b']);
  stepSets(d, 0, 1, -5);
  assert.equal(d.workouts[0].items[1].sets, 1);
  addWorkout(d);
  assert.equal(d.cur, 1);
  assert.equal(d.workouts[1].name, 'Workout B');
  toggleItem(d, 'c');
  assert.equal(draftSize(d), 3);
  addWorkout(d);
  assert.equal(filledWorkouts(d).length, 2);
  removeWorkout(d, 0);
  assert.deepEqual(d.workouts.map((w) => w.name), ['Workout A', 'Workout B']);
  assert.deepEqual(d.workouts[0].items.map((i) => i.id), ['c']);
});

test('a logged workout becomes a one-workout draft, skipping empties and repeats', () => {
  const entries = [{ exId: 'a', n: 3 }, { slot: 'chest' }, { exId: 'b', n: 0 }, { exId: 'a', n: 2 }, { exId: 'gone', n: 3 }];
  const d = draftFromSession('Push day', entries, (e) => (e.slot || e.exId === 'gone' ? null : { id: e.exId, sets: e.n }));
  assert.equal(d.name, 'Push day');
  assert.deepEqual(d.workouts[0].items, [{ id: 'a', sets: 3 }, { id: 'b', sets: 1 }]);
});
