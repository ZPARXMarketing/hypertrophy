import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextUp } from '../logic.js';

const set = (done) => ({ w: 100, r: 10, rir: null, done });
const ent = (id, done, total, restEnd) => ({ id, exId: id, sets: Array.from({ length: total }, (_, i) => set(i < done)), ...(restEnd ? { restEnd } : {}) });
const P = { bench: ['chest'], fly: ['chest'], row: ['lats'], squat: ['quads'], curl: ['biceps'] };
const prim = (e) => P[e.exId] || [];
const now = 1_000_000;

test('after a set, moves to a ready exercise for other muscles', () => {
  const es = [ent('bench', 1, 3, now + 120e3), ent('fly', 0, 3), ent('row', 0, 3)];
  const n = nextUp(es, { now, lastId: 'bench', prim });
  assert.equal(n.entry.id, 'row');
  assert.equal(n.wait, 0);
});

test('comes back to the first exercise once its rest is over', () => {
  const es = [ent('bench', 1, 3, now - 1), ent('row', 1, 3, now + 60e3), ent('squat', 0, 3)];
  assert.equal(nextUp(es, { now, lastId: 'row', prim }).entry.id, 'bench');
});

test('keeps to a few exercises at a time', () => {
  const es = [ent('bench', 1, 3, now + 50e3), ent('row', 1, 3, now + 30e3), ent('squat', 1, 3, now + 90e3), ent('curl', 0, 3)];
  const n = nextUp(es, { now, lastId: 'squat', prim, cap: 3 });
  assert.equal(n.entry.id, 'row');
  assert.equal(n.wait, 30e3);
  assert.equal(nextUp(es, { now, lastId: 'squat', prim, cap: 4 }).entry.id, 'curl');
});

test('a finished exercise frees a slot; nothing left returns null', () => {
  const es = [ent('bench', 3, 3), ent('row', 1, 3, now + 30e3), ent('squat', 1, 3, now + 90e3), ent('curl', 0, 3)];
  assert.equal(nextUp(es, { now, lastId: 'bench', prim }).entry.id, 'curl');
  assert.equal(nextUp([ent('bench', 3, 3)], { now, prim }), null);
});

test('same muscle only when nothing else is ready', () => {
  const es = [ent('bench', 1, 3, now + 120e3), ent('fly', 0, 3)];
  assert.equal(nextUp(es, { now, lastId: 'bench', prim }).entry.id, 'fly');
});

test('avoids muscles that are still resting from an earlier exercise', () => {
  const es = [ent('bench', 1, 3, now + 100e3), ent('row', 1, 3, now + 60e3), ent('fly', 0, 3), ent('squat', 0, 3)];
  assert.equal(nextUp(es, { now, lastId: 'row', prim }).entry.id, 'squat');
});
