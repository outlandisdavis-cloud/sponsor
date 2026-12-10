import test from 'node:test';
import assert from 'node:assert/strict';

import {
  addCheckin,
  addCraving,
  addJournalEntry,
  addPlan,
  defaultState,
  exportBundle,
  removeJournalEntry,
  removePlan,
  situationTags,
  togglePlan,
  toggleSavedMeeting,
  wipedState,
} from '../src/state.ts';
import type { Checkin } from '../src/state.ts';

const halt = { hungry: 1, angry: 1, lonely: 1, tired: 1 };

function checkin(overrides: Partial<Checkin> = {}): Checkin {
  return { id: 'c1', ts: 1_000, mood: 3, craving: 2, sleepHours: 7, halt, ...overrides };
}

test('check-ins are clamped to safe ranges and capped in history', () => {
  let state = defaultState();
  state = addCheckin(state, { id: 'x', ts: 1, mood: 99, craving: -4, sleepHours: 40, halt });
  const row = state.checkins[0]!;
  assert.equal(row.mood, 5);
  assert.equal(row.craving, 0);
  assert.equal(row.sleepHours, 24);

  for (let index = 0; index < 600; index += 1) {
    state = addCheckin(state, { id: `c${index}`, ts: index, mood: 3, craving: 1, sleepHours: 7, halt });
  }
  assert.equal(state.checkins.length, 500);
});

test('plans validate through the shared domain engine', () => {
  const state = defaultState();
  const bad = addPlan(state, { id: 'p1', ifText: 'x', thenText: '' });
  assert.equal(bad.ok, false);

  const good = addPlan(state, {
    id: 'p1',
    ifText: 'If I drive past the bar',
    thenText: 'Then I call Sam and keep driving',
    tags: ['Driving', 'bar', 'bar'],
  });
  assert.equal(good.ok, true);
  if (good.ok) {
    assert.deepEqual(good.state.plans[0]?.tags, ['driving', 'bar']);
    assert.equal(state.plans.length, 0, 'input state must not be mutated');
  }
});

test('plan toggle and remove are immutable', () => {
  const added = addPlan(defaultState(), { id: 'p1', ifText: 'If stressed', thenText: 'Then walk' });
  assert.ok(added.ok);
  if (!added.ok) return;
  const toggled = togglePlan(added.state, 'p1');
  assert.equal(toggled.plans[0]?.active, false);
  assert.equal(added.state.plans[0]?.active, true);
  assert.equal(removePlan(toggled, 'p1').plans.length, 0);
});

test('journal entries are stored sealed and removable', () => {
  const state = addJournalEntry(defaultState(), { id: 'j1', ts: 5, ciphertext: 'AQ==' });
  assert.equal(state.journal[0]?.ciphertext, 'AQ==');
  assert.equal(removeJournalEntry(state, 'j1').journal.length, 0);
});

test('situation tags drive plan matching', () => {
  const tags = situationTags(
    checkin({ craving: 8, mood: 2, sleepHours: 4, halt: { hungry: 1, angry: 5, lonely: 4, tired: 1 } }),
    23,
  );
  for (const expected of ['craving', 'low-mood', 'tired', 'angry', 'lonely', 'late-night']) {
    assert.ok(tags.includes(expected), `missing tag ${expected}`);
  }
  assert.deepEqual(situationTags(undefined, 12), []);
});

test('saved meetings toggle', () => {
  const once = toggleSavedMeeting(defaultState(), 'm01');
  assert.deepEqual(once.savedMeetingIds, ['m01']);
  assert.deepEqual(toggleSavedMeeting(once, 'm01').savedMeetingIds, []);
});

test('craving events record the outcome without shame fields', () => {
  const state = addCraving(defaultState(), { id: 'k1', ts: 9, intensity: 8, outcome: 'rode_it_out', skillIds: ['urge_surf'] });
  assert.equal(state.cravings[0]?.outcome, 'rode_it_out');
  assert.deepEqual(state.cravings[0]?.skillIds, ['urge_surf']);
});

test('export carries ciphertext, never plaintext; wipe retains nothing', () => {
  let state = addJournalEntry(defaultState(), { id: 'j1', ts: 5, ciphertext: 'AQ==' });
  state = addCheckin(state, { id: 'c1', ts: 1, mood: 3, craving: 2, sleepHours: 7, halt });
  const bundle = exportBundle(state);
  assert.ok(Array.isArray(bundle.journalCiphertext));
  assert.equal(JSON.stringify(bundle).includes('plaintext'), false);

  const wiped = wipedState();
  assert.deepEqual(wiped, defaultState());
  assert.equal(wiped.journalKey, null);
  assert.equal(wiped.journal.length, 0);
});
