import test from 'node:test';
import assert from 'node:assert/strict';

import { PHASE_LABEL, URGE_DURATION_MS, breathAt, surfCopy } from '../src/urge.ts';

test('breathing cycle is 4 in, 4 hold, 6 out', () => {
  assert.equal(breathAt(0).phase, 'inhale');
  assert.equal(breathAt(3_999).phase, 'inhale');
  assert.equal(breathAt(4_000).phase, 'hold');
  assert.equal(breathAt(7_999).phase, 'hold');
  assert.equal(breathAt(8_000).phase, 'exhale');
  assert.equal(breathAt(13_999).phase, 'exhale');
  assert.equal(breathAt(14_000).phase, 'inhale'); // next cycle
});

test('progress and countdown are monotonic and bounded', () => {
  assert.equal(breathAt(-5).progress, 0);
  assert.equal(breathAt(URGE_DURATION_MS / 2).progress, 0.5);
  assert.equal(breathAt(URGE_DURATION_MS).done, true);
  assert.equal(breathAt(URGE_DURATION_MS).progress, 1);
  assert.equal(breathAt(URGE_DURATION_MS).secondsLeft, 0);
  assert.equal(breathAt(URGE_DURATION_MS + 60_000).done, true);
  assert.equal(breathAt(1_000).secondsLeft, 179);
});

test('phase progress stays within 0–1', () => {
  for (let elapsed = 0; elapsed <= URGE_DURATION_MS; elapsed += 250) {
    const state = breathAt(elapsed);
    assert.ok(state.phaseProgress >= 0 && state.phaseProgress <= 1);
    assert.ok(PHASE_LABEL[state.phase].length > 0);
  }
});

test('surf copy covers the whole wave and never shames', () => {
  for (const progress of [0, 0.3, 0.6, 0.9, 1]) {
    const copy = surfCopy(progress);
    assert.ok(copy.length > 0);
    assert.equal(/failed|failure|disappoint|weak/i.test(copy), false);
  }
});
