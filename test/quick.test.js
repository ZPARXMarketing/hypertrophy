import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addQuickSet, undoQuickSet, QUICK_GAP, workingSets } from '../logic.js';

let n = 0;
const id = () => `id${++n}`;
const T = Date.parse('2026-12-07T18:00:00Z');

test('quick set with no workout makes a finished Quick sets session', () => {
  const S = { sessions: [], active: null };
  const r = addQuickSet(S, 'bench', { w: 135, r: 10 }, { now: T, id });
  assert.equal(S.sessions.length, 1);
  assert.equal(r.session.quick, true);
  assert.equal(r.session.name, 'Quick sets');
  assert.deepEqual(workingSets(r.entry).map((s) => [s.w, s.r]), [[135, 10]]);
  assert.equal(r.entry.sets[0].t, T);
});

test('sets close together join one session and one entry per exercise', () => {
  const S = { sessions: [], active: null };
  addQuickSet(S, 'bench', { w: 135, r: 10 }, { now: T, id });
  addQuickSet(S, 'bench', { w: 135, r: 9 }, { now: T + 120e3, id });
  addQuickSet(S, 'curl', { w: 30, r: 12 }, { now: T + 600e3, id });
  assert.equal(S.sessions.length, 1);
  assert.equal(S.sessions[0].entries.length, 2);
  assert.equal(S.sessions[0].entries[0].sets.length, 2);
  assert.equal(S.sessions[0].end, new Date(T + 600e3).toISOString());
});

test('a set after the gap starts a new session', () => {
  const S = { sessions: [], active: null };
  addQuickSet(S, 'bench', { w: 135, r: 10 }, { now: T, id });
  addQuickSet(S, 'bench', { w: 135, r: 10 }, { now: T + QUICK_GAP + 1, id });
  assert.equal(S.sessions.length, 2);
});

test('a live workout takes the set, filling its next unchecked set', () => {
  const active = { id: 'a', date: new Date(T).toISOString(), entries: [{ id: 'e1', exId: 'bench', sets: [{ w: 135, r: 10, done: true }, { w: 135, r: 10, done: false }] }] };
  const S = { sessions: [], active };
  const r = addQuickSet(S, 'bench', { w: 140, r: 8 }, { now: T, id });
  assert.equal(S.sessions.length, 0);
  assert.equal(r.filled, true);
  assert.deepEqual([active.entries[0].sets[1].w, active.entries[0].sets[1].done], [140, true]);
  undoQuickSet(S, r);
  assert.equal(active.entries[0].sets[1].done, false);
  assert.equal(active.entries[0].sets.length, 2);
});

test('undo removes the set, and the Quick sets session once it is empty', () => {
  const S = { sessions: [], active: null };
  const a = addQuickSet(S, 'bench', { w: 135, r: 10 }, { now: T, id });
  const b = addQuickSet(S, 'bench', { w: 135, r: 9 }, { now: T + 60e3, id });
  assert.equal(undoQuickSet(S, b), null);
  assert.equal(S.sessions[0].entries[0].sets.length, 1);
  assert.equal(undoQuickSet(S, a), a.session.id);
  assert.equal(S.sessions.length, 0);
});

test('cardio logs minutes as a done cardio entry', () => {
  const S = { sessions: [], active: null };
  const r = addQuickSet(S, 'run', { cardio: { min: 20, dist: 2 } }, { now: T, id });
  assert.deepEqual(r.entry.cardio, { hr: null, min: 20, dist: 2, done: true });
});
