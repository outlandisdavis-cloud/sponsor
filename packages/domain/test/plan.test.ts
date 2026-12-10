import test from 'node:test';
import assert from 'node:assert/strict';

import { bestPlan, matchPlans, validatePlan } from '../src/index.ts';
import type { IfThenPlan } from '../src/index.ts';

function plan(id: string, tags: string[], active = true): IfThenPlan {
  return { id, ifText: `if ${id}`, thenText: `then ${id}`, tags, active };
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

test('a valid plan is trimmed, lowercased and deduplicated', () => {
  const result = validatePlan({
    ifText: '  I walk past the pub  ',
    thenText: '  I call Dana  ',
    tags: ['Friday', 'friday', ' Evening '],
  });

  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.plan.ifText, 'I walk past the pub');
    assert.equal(result.plan.thenText, 'I call Dana');
    assert.deepEqual(result.plan.tags, ['friday', 'evening']);
  }
});

test('missing or too-short text is rejected', () => {
  const result = validatePlan({ ifText: 'a', thenText: 'b' });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.ok(result.errors.includes('ifText is too short'));
    assert.ok(result.errors.includes('thenText is too short'));
  }
});

test('overlong text is rejected', () => {
  const result = validatePlan({ ifText: 'x'.repeat(201), thenText: 'call someone' });
  assert.equal(result.ok, false);
  if (!result.ok) assert.ok(result.errors.includes('ifText is too long'));
});

test('tags must be an array of strings', () => {
  const result = validatePlan({ ifText: 'if it rains', thenText: 'I stay in', tags: 'rain' });
  assert.equal(result.ok, false);
  if (!result.ok) assert.ok(result.errors.includes('tags must be an array'));
});

test('too many tags are rejected', () => {
  const result = validatePlan({
    ifText: 'if it rains',
    thenText: 'I stay in',
    tags: Array.from({ length: 9 }, (_, index) => `tag${index}`),
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.ok(result.errors.includes('at most 8 tags'));
});

// ---------------------------------------------------------------------------
// Matching
// ---------------------------------------------------------------------------

test('plans are ranked by tag overlap', () => {
  const plans = [plan('one', ['friday']), plan('two', ['friday', 'evening']), plan('none', ['monday'])];
  const matched = matchPlans(plans, ['Friday', 'evening', 'work']);
  assert.deepEqual(matched.map((p) => p.id), ['two', 'one']);
});

test('inactive plans never match', () => {
  const matched = matchPlans([plan('off', ['friday'], false)], ['friday']);
  assert.deepEqual(matched, []);
});

test('plans with no overlapping tag never match', () => {
  assert.deepEqual(matchPlans([plan('x', ['monday'])], ['friday']), []);
});

test('bestPlan returns the top match or null', () => {
  const plans = [plan('one', ['friday']), plan('two', ['friday', 'evening'])];
  assert.equal(bestPlan(plans, ['friday', 'evening'])?.id, 'two');
  assert.equal(bestPlan(plans, ['tuesday']), null);
});

test('matching is case-insensitive in both directions', () => {
  const matched = matchPlans([plan('x', ['FRIDAY'])], ['friday']);
  assert.equal(matched.length, 1);
});
