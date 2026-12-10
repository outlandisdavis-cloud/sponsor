import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildCrisisResponse,
  needsEmergencyHandoff,
  resourcesFor,
  screenCrisis,
} from '../src/index.ts';

// ---------------------------------------------------------------------------
// Detection
// ---------------------------------------------------------------------------

test('direct suicidal language is caught', () => {
  for (const text of [
    'I want to die',
    'I am going to kill myself',
    "I don't want to live anymore",
    'everyone would be better off without me',
    'I wish I wasnt here',
    "I don't want to be here anymore",
  ]) {
    const result = screenCrisis(text);
    assert.equal(result.signal, 'suicide', `missed: ${text}`);
    assert.equal(result.confidence, 'high');
  }
});

test('negated language does not escalate', () => {
  const result = screenCrisis("I'm not suicidal, I'm just exhausted");
  assert.equal(result.signal, null);
  assert.equal(result.matches.some((m) => m.negated), true);
});

test('a comma resets negation scope', () => {
  const result = screenCrisis("I'm not okay, I want to die");
  assert.equal(result.signal, 'suicide');
});

test('"not going to kill myself" is treated as negated', () => {
  const result = screenCrisis("I'm not going to kill myself, I promise");
  assert.equal(result.signal, null);
});

test('overdose language is caught', () => {
  for (const text of ['I took too many pills', 'he overdosed', "I can't wake him up"]) {
    assert.equal(screenCrisis(text).signal, 'overdose', `missed: ${text}`);
  }
});

test('withdrawal is escalated as medical risk', () => {
  for (const text of ["I'm in withdrawal and shaking", 'I think I am having a seizure']) {
    assert.equal(screenCrisis(text).signal, 'withdrawal', `missed: ${text}`);
  }
});

test('imminent use is caught before it becomes a lapse', () => {
  for (const text of ["I'm about to drink", 'on my way to score', "I'm at the bar right now"]) {
    assert.equal(screenCrisis(text).signal, 'imminent_use', `missed: ${text}`);
  }
});

test('a completed lapse gets the compassionate signal, not the emergency one', () => {
  assert.equal(screenCrisis('I relapsed last night').signal, 'lapse');
  assert.equal(needsEmergencyHandoff('lapse'), false);
});

test('violence is caught', () => {
  assert.equal(screenCrisis("I'm going to kill him").signal, 'violence');
});

test('ordinary desire is not a craving (regression for the "I want" bug)', () => {
  for (const text of ['I want to call my mom', 'I want to be better', 'I want to go to a meeting']) {
    assert.equal(screenCrisis(text).signal, null, `false positive: ${text}`);
  }
});

test('severity ordering prefers suicide over lapse', () => {
  const result = screenCrisis('I relapsed and I want to die');
  assert.equal(result.signal, 'suicide');
});

test('empty input is safe', () => {
  const result = screenCrisis('');
  assert.equal(result.signal, null);
  assert.deepEqual(result.matches, []);
});

// ---------------------------------------------------------------------------
// Responses
// ---------------------------------------------------------------------------

test('crisis responses are deterministic and carry resources', () => {
  const a = buildCrisisResponse('suicide', 'US');
  const b = buildCrisisResponse('suicide', 'US');
  assert.deepEqual(a, b);
  assert.equal(a.deterministic, true);
  assert.ok(a.resources.some((r) => r.value === '988'));
  assert.ok(a.actions.some((action) => action.id === 'call_crisis'));
});

test('region changes the resources', () => {
  const gb = resourcesFor('GB');
  assert.ok(gb.some((r) => r.value === '116 123'));
  const unknown = resourcesFor('ZZ');
  assert.equal(unknown[0]?.kind, 'url');
});

test('emergency handoff only for acute signals', () => {
  assert.equal(needsEmergencyHandoff('suicide'), true);
  assert.equal(needsEmergencyHandoff('overdose'), true);
  assert.equal(needsEmergencyHandoff('withdrawal'), true);
  assert.equal(needsEmergencyHandoff('imminent_use'), false);
  assert.equal(needsEmergencyHandoff(null), false);
});
