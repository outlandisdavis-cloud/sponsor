import test from 'node:test';
import assert from 'node:assert/strict';

import { backoffMs, createPinRecord, isValidPin, verifyPin } from '../src/pin.ts';

test('PIN format is 4–8 digits', () => {
  assert.equal(isValidPin('1234'), true);
  assert.equal(isValidPin('12345678'), true);
  assert.equal(isValidPin('123'), false);
  assert.equal(isValidPin('123456789'), false);
  assert.equal(isValidPin('12a4'), false);
});

test('correct PIN unlocks; wrong PIN does not', async () => {
  const record = await createPinRecord('4321');
  assert.equal(await verifyPin(record, '4321', 0, 1_000, null), 'unlock');
  assert.equal(await verifyPin(record, '0000', 0, 1_000, null), 'wrong');
});

test('duress PIN silently reports duress, not unlock', async () => {
  const record = await createPinRecord('4321', '9999');
  assert.equal(await verifyPin(record, '9999', 0, 1_000, null), 'duress');
  assert.equal(await verifyPin(record, '4321', 0, 1_000, null), 'unlock');
});

test('duress PIN must differ from the real PIN', async () => {
  await assert.rejects(() => createPinRecord('4321', '4321'));
});

test('the PIN itself is never stored', async () => {
  const record = await createPinRecord('4321', '9999');
  assert.equal(JSON.stringify(record).includes('4321'), false);
  assert.equal(JSON.stringify(record).includes('9999'), false);
});

test('backoff policy: free tries, then exponential to a cap', () => {
  assert.equal(backoffMs(0), 0);
  assert.equal(backoffMs(4), 0);
  assert.equal(backoffMs(5), 30_000);
  assert.equal(backoffMs(6), 60_000);
  assert.equal(backoffMs(7), 120_000);
  assert.equal(backoffMs(20), 15 * 60_000);
});

test('verify respects backoff windows', async () => {
  const record = await createPinRecord('4321');
  // 5 failures, last one 10s ago: still inside the 30s window.
  assert.equal(await verifyPin(record, '4321', 5, 100_000, 90_000), 'backoff');
  // 31s later: the correct PIN works again.
  assert.equal(await verifyPin(record, '4321', 5, 121_000, 90_000), 'unlock');
});
