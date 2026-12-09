import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EQUIPMENT, modeEquip, migrateEquip, modeOf } from '../body.js';

const ALL = EQUIPMENT.map((e) => e.id);

test('each switch position allows the right equipment', () => {
  assert.deepEqual(modeEquip('none', null), ['bw']);
  assert.deepEqual(modeEquip('db', null), ['bw', 'db']);
  assert.deepEqual(modeEquip('gym', null), ALL);
  assert.deepEqual(modeEquip('gym', ['bw', 'db', 'bb']), ['bw', 'db', 'bb']);
  assert.deepEqual(modeEquip('db', ['bw', 'bb']), ['bw', 'db']);
});

test('unknown modes fall back to full gym', () => {
  assert.equal(modeOf('nope').id, 'gym');
  assert.equal(modeOf(undefined).id, 'gym');
});

test('old settings migrate: bodyweight only becomes the no-equipment default', () => {
  assert.deepEqual(migrateEquip({ equip: ['bw'] }), { equip: null, equipDefault: 'none' });
  assert.deepEqual(migrateEquip({ equip: null }), { equip: null, equipDefault: 'gym' });
  assert.deepEqual(migrateEquip({ equip: ['bw', 'db'] }), { equip: ['bw', 'db'], equipDefault: 'gym' });
  const set = { equip: ['bw'], equipDefault: 'db' };
  assert.equal(migrateEquip(set), set);
});
