import test from 'node:test';
import assert from 'node:assert/strict';

import type { SponsorClient } from '@sponsor/api-client';
import { addCheckin, addJournalEntry, defaultState } from '../src/state.ts';
import { coarsenTs, pendingSync, runSync } from '../src/sync.ts';

const halt = { hungry: 1, angry: 1, lonely: 1, tired: 1 };

interface FakeCall {
  method: string;
  input: Record<string, unknown>;
}

function fakeClient(options: { failOnCall?: number } = {}): { client: SponsorClient; calls: FakeCall[] } {
  const calls: FakeCall[] = [];
  let index = 0;
  const record = (method: string, input: Record<string, unknown>): Promise<never> => {
    calls.push({ method, input });
    index += 1;
    if (options.failOnCall === index) return Promise.reject(new Error('server down'));
    return Promise.resolve(undefined as never);
  };
  const client = {
    setConsent: (input: object) => record('setConsent', input as Record<string, unknown>),
    checkin: (input: object) => record('checkin', input as Record<string, unknown>),
    journal: (input: object) => record('journal', input as Record<string, unknown>),
  } as unknown as SponsorClient;
  return { client, calls };
}

function seededState() {
  let state = defaultState();
  state = addCheckin(state, { id: 'c1', ts: 3_600_000 + 123, mood: 3, craving: 4, sleepHours: 6, halt });
  state = addJournalEntry(state, { id: 'j1', ts: 7_200_000 + 456, ciphertext: 'AQID' });
  return {
    ...state,
    settings: {
      ...state.settings,
      sync: { enabled: true, baseUrl: 'http://localhost', token: 't', watermarkTs: 0 },
    },
  };
}

test('timestamps are coarsened to the hour', () => {
  assert.equal(coarsenTs(3_600_000 + 123), 3_600_000);
  assert.equal(coarsenTs(0), 0);
  assert.equal(coarsenTs(7_199_999), 3_600_000);
});

test('pending sync only contains items newer than the watermark', () => {
  const state = seededState();
  const pending = pendingSync(state);
  assert.equal(pending.checkins.length, 1);
  assert.equal(pending.journal.length, 1);

  const synced = { ...state, settings: { ...state.settings, sync: { ...state.settings.sync, watermarkTs: 8_000_000 } } };
  assert.equal(pendingSync(synced).checkins.length, 0);
  assert.equal(pendingSync(synced).journal.length, 0);
});

test('sync pushes coarsened check-ins and sealed journal, then advances the watermark', async () => {
  const { client, calls } = fakeClient();
  const outcome = await runSync(client, seededState());
  assert.equal(outcome.error, null);
  assert.equal(outcome.pushed, 2);
  assert.equal(outcome.state.settings.sync.watermarkTs, 7_200_000 + 456);

  assert.equal(calls[0]?.method, 'setConsent');
  const checkinCall = calls.find((call) => call.method === 'checkin');
  assert.equal(checkinCall?.input.ts, 3_600_000); // coarsened
  const journalCall = calls.find((call) => call.method === 'journal');
  assert.equal(journalCall?.input.bodyCiphertext, 'AQID');
  assert.equal('body' in (journalCall?.input ?? {}), false);
});

test('a mid-sync failure keeps the watermark at the last accepted item', async () => {
  const { client } = fakeClient({ failOnCall: 3 }); // consent ok, checkin ok, journal fails
  const outcome = await runSync(client, seededState());
  assert.equal(outcome.pushed, 1);
  assert.ok(outcome.error);
  assert.equal(outcome.state.settings.sync.watermarkTs, 3_600_000 + 123);
  // A retry resumes with only the journal entry.
  assert.equal(pendingSync(outcome.state).checkins.length, 0);
  assert.equal(pendingSync(outcome.state).journal.length, 1);
});

test('disabled sync makes no calls at all', async () => {
  const { client, calls } = fakeClient();
  const state = seededState();
  const disabled = { ...state, settings: { ...state.settings, sync: { ...state.settings.sync, enabled: false } } };
  const outcome = await runSync(client, disabled);
  assert.equal(calls.length, 0);
  assert.equal(outcome.pushed, 0);
});
