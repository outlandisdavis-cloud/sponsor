import test from 'node:test';
import assert from 'node:assert/strict';

import { STATE_KEY, loadState, memoryStorage, saveState, wipeStorage } from '../src/storage.ts';
import { addCheckin, defaultState } from '../src/state.ts';

const halt = { hungry: 1, angry: 1, lonely: 1, tired: 1 };

test('state round-trips through storage', () => {
  const storage = memoryStorage();
  const state = addCheckin(defaultState(), { id: 'c1', ts: 1, mood: 4, craving: 2, sleepHours: 7, halt });
  saveState(storage, state);
  assert.deepEqual(loadState(storage), state);
});

test('missing storage yields defaults', () => {
  assert.deepEqual(loadState(memoryStorage()), defaultState());
});

test('corrupt JSON fails safe to defaults (SOS must never crash)', () => {
  const storage = memoryStorage();
  storage.setItem(STATE_KEY, '{not json');
  assert.deepEqual(loadState(storage), defaultState());
});

test('unknown version fails safe', () => {
  const storage = memoryStorage();
  storage.setItem(STATE_KEY, JSON.stringify({ version: 99, checkins: [] }));
  assert.deepEqual(loadState(storage), defaultState());
});

test('partial state merges over defaults without crashing', () => {
  const storage = memoryStorage();
  storage.setItem(STATE_KEY, JSON.stringify({ version: 1, settings: { region: 'GB' } }));
  const state = loadState(storage);
  assert.equal(state.settings.region, 'GB');
  assert.equal(state.settings.aiConsent, false);
  assert.deepEqual(state.plans, []);
});

test('wipe removes the state key entirely', () => {
  const storage = memoryStorage();
  saveState(storage, defaultState());
  wipeStorage(storage);
  assert.equal(storage.getItem(STATE_KEY), null);
});
