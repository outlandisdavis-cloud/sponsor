/**
 * End-to-end encryption envelope.
 *
 * Health content leaves the device sealed. The server stores an opaque base64
 * blob: a one-byte version, a 96-bit random IV, and AES-256-GCM ciphertext
 * (with its 128-bit auth tag appended, as WebCrypto produces it).
 *
 *   seal("today was hard", key) -> "AQb3...=="  (valid base64)
 *   open("AQb3...==", key)      -> "today was hard"
 *
 * Design choices:
 *   - AES-GCM because it is one authenticated primitive in every target runtime.
 *   - A fresh IV per message; reusing one is catastrophic, so it is never an
 *     input.
 *   - The envelope is base64 (not dotted) so it drops straight into the API's
 *     `*_ciphertext` columns with no extra encoding.
 *   - The server cannot detect tampering itself, which is the point: only the
 *     holder of the key learns that a blob was modified.
 *
 * This is the reference envelope for a single symmetric key (one device or one
 * shared thread key). Key distribution is deliberately out of scope; the schema
 * carries device public keys for a real X25519 sealed-box upgrade.
 */

const VERSION = 1;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;
const HEADER_BYTES = 1 + IV_BYTES;

export type E2EEErrorCode = 'invalid_key' | 'invalid_envelope' | 'decrypt_failed';

export class E2EEError extends Error {
  readonly code: E2EEErrorCode;

  constructor(code: E2EEErrorCode, message: string) {
    super(message);
    this.name = 'E2EEError';
    this.code = code;
  }
}

// ---------------------------------------------------------------------------
// Encoding helpers. Pure JS: no Buffer (Node-only), no btoa/atob (missing in
// React Native/Hermes). This must run unchanged in the browser, on a phone,
// and in Node.
// ---------------------------------------------------------------------------

const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const b0 = bytes[index]!;
    const b1 = bytes[index + 1];
    const b2 = bytes[index + 2];
    out += B64_ALPHABET.charAt(b0 >> 2);
    out += B64_ALPHABET.charAt(((b0 & 0x03) << 4) | ((b1 ?? 0) >> 4));
    out += b1 === undefined ? '=' : B64_ALPHABET.charAt(((b1 & 0x0f) << 2) | ((b2 ?? 0) >> 6));
    out += b2 === undefined ? '=' : B64_ALPHABET.charAt(b2 & 0x3f);
  }
  return out;
}

function base64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const clean = value.replace(/=+$/, '');
  const bytes = new Uint8Array(Math.floor((clean.length * 6) / 8));
  let buffer = 0;
  let bits = 0;
  let index = 0;
  for (const char of clean) {
    const sextet = B64_ALPHABET.indexOf(char);
    if (sextet < 0) throw new E2EEError('invalid_envelope', 'invalid base64 character');
    buffer = (buffer << 6) | sextet;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes[index] = (buffer >> bits) & 0xff;
      index += 1;
    }
  }
  return bytes;
}

function isBase64(value: string): boolean {
  return value.length > 0 && value.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(value);
}

async function importKey(keyBase64: string): Promise<CryptoKey> {
  if (!isBase64(keyBase64)) throw new E2EEError('invalid_key', 'key must be base64');
  const raw = base64ToBytes(keyBase64);
  if (raw.length !== KEY_BYTES) {
    throw new E2EEError('invalid_key', `key must be ${KEY_BYTES} bytes`);
  }
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** A fresh 256-bit key, base64. Store it in the OS keychain, not in the app DB. */
export function generateKey(): string {
  const raw = new Uint8Array(KEY_BYTES);
  crypto.getRandomValues(raw);
  return bytesToBase64(raw);
}

/** Seal plaintext into a base64 envelope. */
export async function seal(plaintext: string, keyBase64: string): Promise<string> {
  const key = await importKey(keyBase64);
  const iv = new Uint8Array(IV_BYTES);
  crypto.getRandomValues(iv);

  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      new TextEncoder().encode(plaintext),
    ),
  );

  const envelope = new Uint8Array(HEADER_BYTES + ciphertext.length);
  envelope[0] = VERSION;
  envelope.set(iv, 1);
  envelope.set(ciphertext, HEADER_BYTES);
  return bytesToBase64(envelope);
}

/** Open a sealed envelope. Throws E2EEError on tamper, wrong key or bad shape. */
export async function open(sealed: string, keyBase64: string): Promise<string> {
  const key = await importKey(keyBase64);

  if (!isBase64(sealed)) throw new E2EEError('invalid_envelope', 'envelope must be base64');
  const envelope = base64ToBytes(sealed);
  if (envelope.length < HEADER_BYTES + TAG_BYTES) {
    throw new E2EEError('invalid_envelope', 'envelope is too short');
  }
  if (envelope[0] !== VERSION) {
    throw new E2EEError('invalid_envelope', `unsupported envelope version ${envelope[0]}`);
  }

  const iv = envelope.slice(1, HEADER_BYTES);
  const ciphertext = envelope.slice(HEADER_BYTES);

  try {
    const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
    return new TextDecoder().decode(plaintext);
  } catch {
    throw new E2EEError('decrypt_failed', 'wrong key or tampered envelope');
  }
}

/** Whether a string looks like an envelope we produced. Does not verify the tag. */
export function isSealed(value: unknown): value is string {
  if (typeof value !== 'string' || !isBase64(value)) return false;
  try {
    const bytes = base64ToBytes(value);
    return bytes.length >= HEADER_BYTES + TAG_BYTES && bytes[0] === VERSION;
  } catch {
    return false;
  }
}

/** Short, stable identifier for a key, for "compare these out of band" screens. */
export async function keyFingerprint(keyBase64: string): Promise<string> {
  if (!isBase64(keyBase64)) throw new E2EEError('invalid_key', 'key must be base64');
  const raw = base64ToBytes(keyBase64);
  if (raw.length !== KEY_BYTES) {
    throw new E2EEError('invalid_key', `key must be ${KEY_BYTES} bytes`);
  }
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', raw));
  return [...digest.slice(0, 8)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join(':');
}
