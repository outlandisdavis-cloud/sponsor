import test from 'node:test';
import assert from 'node:assert/strict';

import {
  E2EEError,
  generateKey,
  isSealed,
  keyFingerprint,
  open,
  seal,
} from '../src/index.ts';

test('a sealed message round-trips', async () => {
  const key = generateKey();
  const sealed = await seal('today was hard, but I called Dana', key);

  assert.equal(isSealed(sealed), true);
  assert.equal(await open(sealed, key), 'today was hard, but I called Dana');
});

test('the envelope is pure base64 and contains no plaintext', async () => {
  const key = generateKey();
  const plaintext = 'Friday night at the usual place';
  const sealed = await seal(plaintext, key);

  assert.match(sealed, /^[A-Za-z0-9+/]+={0,2}$/);
  assert.equal(sealed.length % 4, 0);
  assert.equal(sealed.includes('Friday'), false);
  assert.equal(Buffer.from(sealed, 'base64').toString('utf8').includes(plaintext), false);
});

test('unicode, emoji and empty strings survive', async () => {
  const key = generateKey();
  for (const text of ['', 'héllo wörld', '🌧️ hard night — 3am', 'a'.repeat(10_000)]) {
    assert.equal(await open(await seal(text, key), key), text);
  }
});

test('the same plaintext seals to different ciphertext each time', async () => {
  const key = generateKey();
  const first = await seal('same', key);
  const second = await seal('same', key);
  assert.notEqual(first, second);
});

test('a tampered ciphertext is rejected, not silently decoded', async () => {
  const key = generateKey();
  const sealed = await seal('I am safe', key);
  const bytes = Buffer.from(sealed, 'base64');
  bytes[bytes.length - 1]! ^= 0x01;
  const tampered = bytes.toString('base64');

  await assert.rejects(open(tampered, key), (error: unknown) => {
    assert.ok(error instanceof E2EEError);
    assert.equal(error.code, 'decrypt_failed');
    return true;
  });
});

test('a tampered header/version is rejected', async () => {
  const key = generateKey();
  const sealed = await seal('hello', key);
  const bytes = Buffer.from(sealed, 'base64');
  bytes[0] = 9;
  await assert.rejects(open(bytes.toString('base64'), key), /unsupported envelope version/);
});

test('the wrong key cannot open the envelope', async () => {
  const sealed = await seal('private', generateKey());
  await assert.rejects(open(sealed, generateKey()), (error: unknown) => {
    assert.ok(error instanceof E2EEError);
    assert.equal(error.code, 'decrypt_failed');
    return true;
  });
});

test('invalid keys are refused up front', async () => {
  await assert.rejects(seal('x', 'not-base64!'), /key must be base64/);
  await assert.rejects(seal('x', Buffer.alloc(16).toString('base64')), /key must be 32 bytes/);
  await assert.rejects(keyFingerprint('nope'), E2EEError);
});

test('malformed envelopes are rejected before decryption', async () => {
  const key = generateKey();
  assert.equal(isSealed('hello'), false);
  assert.equal(isSealed(''), false);
  assert.equal(isSealed('===='), false);
  assert.equal(isSealed(42), false);
  await assert.rejects(open('aGVsbG8=', key), /too short/);
});

test('key fingerprints are stable and distinguish keys', async () => {
  const a = generateKey();
  const b = generateKey();
  assert.equal(await keyFingerprint(a), await keyFingerprint(a));
  assert.notEqual(await keyFingerprint(a), await keyFingerprint(b));
  assert.match(await keyFingerprint(a), /^([0-9a-f]{2}:){7}[0-9a-f]{2}$/);
});
