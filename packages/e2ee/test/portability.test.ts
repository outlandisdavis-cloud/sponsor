import test from 'node:test';
import assert from 'node:assert/strict';

// React Native / Hermes has no btoa/atob. Prove the envelope does not need
// them by deleting both for this entire test file (node --test isolates files
// in their own process, so this cannot affect other suites).
delete (globalThis as { btoa?: unknown }).btoa;
delete (globalThis as { atob?: unknown }).atob;

const { seal, open, generateKey, isSealed, keyFingerprint } = await import('../src/index.ts');

test('seal/open round-trips without btoa or atob', async () => {
  const key = generateKey();
  const sealed = await seal('today was hard', key);
  assert.equal(typeof sealed, 'string');
  assert.equal(isSealed(sealed), true);
  assert.equal(await open(sealed, key), 'today was hard');
});

test('unicode, emoji and empty plaintext round-trip', async () => {
  const key = generateKey();
  for (const plaintext of ['', 'café — naïve', '今天很难。でも大丈夫。', '💙🫶 recovery', 'a'.repeat(100_000)]) {
    const sealed = await seal(plaintext, key);
    assert.equal(await open(sealed, key), plaintext);
  }
});

test('base64 output is canonical and server-safe', async () => {
  const key = generateKey();
  const sealed = await seal('x'.repeat(257), key);
  assert.match(sealed, /^[A-Za-z0-9+/]+={0,2}$/);
  assert.equal(sealed.length % 4, 0);
});

test('tampered envelopes still fail closed without atob', async () => {
  const key = generateKey();
  const sealed = await seal('do not modify', key);
  const raw = Uint8Array.from(Buffer.from(sealed, 'base64'));
  const last = raw.length - 1;
  raw[last] = (raw[last] ?? 0) ^ 0xff;
  const tampered = Buffer.from(raw).toString('base64');
  await assert.rejects(() => open(tampered, key), { code: 'decrypt_failed' });
});

test('key fingerprint works without btoa', async () => {
  const key = generateKey();
  const fingerprint = await keyFingerprint(key);
  assert.match(fingerprint, /^[0-9a-f]{2}(:[0-9a-f]{2}){7}$/);
  assert.equal(await keyFingerprint(key), fingerprint);
});
