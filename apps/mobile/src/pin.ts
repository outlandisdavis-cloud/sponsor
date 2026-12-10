/**
 * PIN lock with a duress PIN.
 *
 * Threat model (doc 05): the device may be inspected by a coercive partner.
 *   - The PIN is never stored; only SHA-256(salt:pin) is.
 *   - A duress PIN looks like a successful unlock but silently panic-wipes.
 *     Nothing in the UI distinguishes it from a normal unlock.
 *   - Repeated failures back off exponentially; the lock screen always keeps
 *     an emergency escape hatch (SOS is never PIN-gated).
 *
 * Hashing uses WebCrypto, available in secure-context browsers and Node.
 */

import type { PinRecord } from './state.ts';

export type UnlockResult = 'unlock' | 'duress' | 'wrong' | 'backoff';

function randomSalt(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function hashPin(salt: string, pin: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`${salt}:${pin}`),
  );
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function isValidPin(pin: string): boolean {
  return /^\d{4,8}$/.test(pin);
}

export async function createPinRecord(pin: string, duressPin?: string): Promise<PinRecord> {
  if (!isValidPin(pin)) throw new Error('PIN must be 4–8 digits');
  if (duressPin !== undefined && duressPin !== '' && !isValidPin(duressPin)) {
    throw new Error('Duress PIN must be 4–8 digits');
  }
  if (duressPin !== undefined && duressPin !== '' && duressPin === pin) {
    throw new Error('Duress PIN must differ from the PIN');
  }
  const salt = randomSalt();
  const record: PinRecord = { salt, hash: await hashPin(salt, pin), duressSalt: null, duressHash: null };
  if (duressPin !== undefined && duressPin !== '') {
    record.duressSalt = randomSalt();
    record.duressHash = await hashPin(record.duressSalt, duressPin);
  }
  return record;
}

/**
 * Backoff after repeated failures. Pure so the policy is testable:
 * first 4 failures are free, then 30s doubling to a 15-minute cap.
 */
export function backoffMs(failedAttempts: number): number {
  if (failedAttempts < 5) return 0;
  return Math.min(15 * 60_000, 30_000 * 2 ** (failedAttempts - 5));
}

export async function verifyPin(
  record: PinRecord,
  attempt: string,
  failedAttempts: number,
  now: number,
  lastFailureAt: number | null,
): Promise<UnlockResult> {
  const wait = backoffMs(failedAttempts);
  if (wait > 0 && lastFailureAt !== null && now - lastFailureAt < wait) return 'backoff';

  if (record.duressSalt !== null && record.duressHash !== null) {
    if ((await hashPin(record.duressSalt, attempt)) === record.duressHash) return 'duress';
  }
  if ((await hashPin(record.salt, attempt)) === record.hash) return 'unlock';
  return 'wrong';
}
