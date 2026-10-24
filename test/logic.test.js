import { test } from 'node:test';
import assert from 'node:assert/strict';
import { e1rm, suggest, suggestCardio, compare, findPRs, trend, weekStart, weekStats, bodyTrend, exerciseHistory } from '../logic.js';

const bench = { id: 'bench', name: 'Bench', muscle: 'Chest', kind: 'weight', repMin: 6, repMax: 10, inc: 5 };
const sets = (...pairs) => pairs.map(([w, r]) => ({ w, r, rir: null, done: true }));
const entry = (exId, ...pairs) => ({ id: 'e', exId, sets: sets(...pairs) });
const session = (date, ...entries) => ({ id: date, date, entries });

test('e1rm uses Epley and ignores empty sets', () => {
  assert.equal(e1rm(100, 0), 0);
  assert.equal(Math.round(e1rm(100, 10)), 133);
});

test('suggest: no history asks for a starting weight', () => {
  const s = suggest(bench, null, 3);
  assert.equal(s.kind, 'new');
  assert.equal(s.w, null);
  assert.deepEqual(s.reps, [6, 6, 6]);
});

test('suggest: below the top of the range adds a rep at the same weight', () => {
  const s = suggest(bench, entry('bench', [135, 10], [135, 9], [135, 8]), 3);
  assert.equal(s.kind, 'reps');
  assert.equal(s.w, 135);
  assert.deepEqual(s.reps, [10, 10, 9]);
});

test('suggest: every set at the top adds weight and resets reps', () => {
  const s = suggest(bench, entry('bench', [135, 10], [135, 10], [135, 10]), 3);
  assert.equal(s.kind, 'add');
  assert.equal(s.w, 140);
  assert.deepEqual(s.reps, [6, 6, 6]);
});

test('suggest: bodyweight sets (weight 0) progress by reps', () => {
  const pull = { ...bench, id: 'pull', repMin: 5, repMax: 10, bw: true };
  const s = suggest(pull, entry('pull', [0, 8], [0, 7]), 2);
  assert.equal(s.w, 0);
  assert.deepEqual(s.reps, [9, 8]);
});

test('compare: heavier or more volume is up, less is down', () => {
  const prev = entry('bench', [135, 8], [135, 8]);
  assert.equal(compare(entry('bench', [135, 9], [135, 8]), prev), 'up');
  assert.equal(compare(entry('bench', [135, 8], [135, 8]), prev), 'same');
  assert.equal(compare(entry('bench', [130, 8], [130, 8]), prev), 'down');
  assert.equal(compare(entry('bench', [135, 8]), null), 'first');
});

test('compare: cardio more minutes or distance is up', () => {
  const c = (min, dist) => ({ exId: 'run', cardio: { min, dist, done: true } });
  assert.equal(compare(c(31, 3), c(30, 3)), 'up');
  assert.equal(compare(c(30, 3.2), c(30, 3)), 'up');
  assert.equal(compare(c(25, 3), c(30, 3)), 'down');
});

test('findPRs flags a best estimate over every earlier session', () => {
  const all = [session('2026-10-01T10:00', entry('bench', [135, 8])), session('2026-10-04T10:00', entry('bench', [135, 10]))];
  const prs = findPRs(all, all[1]);
  assert.equal(prs.length, 1);
  assert.equal(prs[0].type, 'e1rm');
  assert.equal(findPRs(all, all[0]).length, 0, 'first session has nothing to beat');
});

test('trend: stalled after three sessions without beating the earlier best', () => {
  const h = (vals) => vals.map((r, i) => ({ session: { date: String(i) }, entry: entry('bench', [100, r]) }));
  assert.equal(trend(h([8, 8, 8, 9])), 'stalled'); // newest first
  assert.equal(trend(h([10, 9, 8, 8])), 'up');
  assert.equal(trend(h([9, 9])), 'holding');
  assert.equal(trend(h([9])), 'new');
});

test('exerciseHistory is newest first and respects before', () => {
  const all = [session('2026-10-01T10:00', entry('bench', [100, 8])), session('2026-10-08T10:00', entry('bench', [105, 8]))];
  assert.equal(exerciseHistory(all, 'bench')[0].session.date, '2026-10-08T10:00');
  assert.equal(exerciseHistory(all, 'bench', { before: '2026-10-08T10:00' }).length, 1);
});

test('weekStart is the Monday and weekStats counts sets per muscle', () => {
  assert.equal(weekStart('2026-10-24T12:00'), '2026-10-19'); // Saturday -> Monday
  assert.equal(weekStart('2026-10-19T08:00'), '2026-10-19');
  const all = [session('2026-10-20T10:00', entry('bench', [100, 8], [100, 8]), { exId: 'run', cardio: { min: 20, done: true } })];
  const st = weekStats(all, { bench, run: { id: 'run', kind: 'cardio', muscle: 'Cardio' } }, '2026-10-19');
  assert.equal(st.sets.Chest, 2);
  assert.equal(st.cardioMin, 20);
});

test('bodyTrend averages the trailing 7 days', () => {
  const t = bodyTrend([{ date: '2026-10-01', w: 200 }, { date: '2026-10-02', w: 202 }, { date: '2026-10-10', w: 198 }]);
  assert.equal(t[1].avg, 201);
  assert.equal(t[2].avg, 198);
});

test('suggestCardio adds a minute', () => {
  assert.equal(suggestCardio({ cardio: { min: 30, dist: 2 } }).min, 31);
  assert.equal(suggestCardio(null).kind, 'new');
});
