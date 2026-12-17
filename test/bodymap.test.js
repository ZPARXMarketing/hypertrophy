import test from 'node:test';
import assert from 'node:assert/strict';
import { nearestRegion } from '../bodymap.js';

test('a tap inside a muscle picks that muscle', () => {
  assert.equal(nearestRegion('front', 40, 50), 'chest');
  assert.equal(nearestRegion('back', 40, 110), 'glutes');
});

test('a near miss snaps to the closest muscle', () => {
  assert.equal(nearestRegion('front', 49.5, 48), 'chest'); // seam between the pecs
  assert.equal(nearestRegion('front', -1, 100), 'forearms'); // just outside the left hand
});

test('far from every muscle, or on the head, nothing is picked', () => {
  assert.equal(nearestRegion('front', 50, -20), null);
  assert.equal(nearestRegion('front', 50, 10), null);
});
