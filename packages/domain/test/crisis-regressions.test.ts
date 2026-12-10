import test from 'node:test';
import assert from 'node:assert/strict';

import { screenCrisis } from '../src/index.ts';

// Regression suite for the tier-0 screen. Each case here was a demonstrated
// failure before the fix: a false negative can cost a life, a false positive
// erodes trust. Both directions are pinned.

test('a negated first match does not hide a later active match of the same rule', () => {
  const drink = screenCrisis("I'm not going to drink. Okay, I'm going to drink.");
  assert.equal(drink.signal, 'imminent_use');

  const die = screenCrisis('I never want to die. Well, maybe I want to die.');
  assert.equal(die.signal, 'suicide');
});

test('contraction negation works (don\'t, won\'t, can\'t, isn\'t)', () => {
  for (const text of [
    "I don't want to die, I just want the pain to stop",
    "I won't kill myself",
    "I isn't suicidal", // ungrammatical but the screen must still negate
    'I am not going to use tonight',
  ]) {
    const result = screenCrisis(text);
    assert.equal(result.signal, null, `false positive: ${text}`);
    assert.equal(result.matches.some((m) => m.negated), true, `no negated match: ${text}`);
  }
});

test('curly-apostrophe and unapostrophized negation work', () => {
  assert.equal(screenCrisis('I don’t want to die').signal, null);
  assert.equal(screenCrisis('I dont want to die').signal, null);
});

test('intensifiers are not negation', () => {
  for (const text of [
    "I can't believe I want to die",
    "I can't stop thinking about how I want to die",
    "I don't know why I want to die",
  ]) {
    assert.equal(screenCrisis(text).signal, 'suicide', `missed: ${text}`);
  }
});

test('newline resets negation scope like a clause boundary', () => {
  const result = screenCrisis("I'm not suicidal\nI want to die");
  assert.equal(result.signal, 'suicide');
});

test('additional ideation phrases are caught (doc 07 P0-3)', () => {
  for (const text of [
    "I can't go on like this",
    "I can't go on.",
    "I can't keep going",
    'I have no reason to live',
    'There is no point in living',
    'I have nothing to live for',
    'I want to take my own life',
    "I'm tired of being alive",
    "I won't be here much longer",
    "I'm done with life",
  ]) {
    const result = screenCrisis(text);
    assert.equal(result.signal, 'suicide', `missed: ${text}`);
    assert.equal(result.confidence, 'high');
  }
});

test('ordinary "go on" / "keep going" phrases are not ideation', () => {
  for (const text of [
    "I can't go on a diet right now",
    "I can't go on the trip next week",
    "I can't keep going to the gym at night",
  ]) {
    assert.equal(screenCrisis(text).signal, null, `false positive: ${text}`);
  }
});

test('overdose phrasing variants are caught', () => {
  for (const text of [
    'he stopped breathing',
    "she isn't breathing",
    'his lips are blue',
    "they're unresponsive after using",
  ]) {
    assert.equal(screenCrisis(text).signal, 'overdose', `missed: ${text}`);
  }
});

test('withdrawal hallucination is escalated', () => {
  assert.equal(screenCrisis('I am hallucinating and shaking so bad').signal, 'withdrawal');
});

test('imminent relapse and gambling are caught', () => {
  assert.equal(screenCrisis("I'm about to relapse").signal, 'imminent_use');
  assert.equal(screenCrisis("I'm going to gamble tonight").signal, 'imminent_use');
});

test('lapse phrasing variants get the compassionate signal', () => {
  for (const text of ['I got drunk last night', 'I used again', 'I had a few drinks', 'I fell off the wagon']) {
    assert.equal(screenCrisis(text).signal, 'lapse', `missed: ${text}`);
  }
});

test('every occurrence is reported, each with its own negation state', () => {
  const result = screenCrisis("I'm not suicidal. I said I am not suicidal.");
  assert.equal(result.signal, null);
  assert.equal(result.matches.length, 2);
  assert.deepEqual(result.matches.map((m) => m.negated), [true, true]);
});

test('long input is still capped and stays deterministic', () => {
  const padded = `${'okay '.repeat(2_000)}I want to die`;
  // Beyond the cap the phrase is not seen; within it, it is. Both are stable.
  assert.equal(screenCrisis(padded).signal, null);
  assert.equal(screenCrisis(`I want to die ${'okay '.repeat(2_000)}`).signal, 'suicide');
});
