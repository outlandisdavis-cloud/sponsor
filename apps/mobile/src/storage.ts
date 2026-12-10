/**
 * Persistence adapter. The app is local-first: this is the only place state
 * touches storage, and the backend is injectable so tests never need a DOM.
 *
 * PWA limitation, stated plainly: localStorage has no OS keychain. The journal
 * key lives beside the ciphertext, which protects against casual inspection of
 * exports and server-side reads, not against a forensic device image. The RN
 * shell moves the key to SecureStore/Keychain without touching this module's
 * callers.
 */

import { defaultState } from './state.ts';
import type { AppState } from './state.ts';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const STATE_KEY = 'sponsor.state.v1';

export function loadState(storage: StorageLike): AppState {
  const raw = storage.getItem(STATE_KEY);
  if (raw === null) return defaultState();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return defaultState();
    const candidate = parsed as Partial<AppState>;
    if (candidate.version !== 1) return defaultState();
    // Merge over defaults so a missing field can never crash a screen.
    const base = defaultState();
    return {
      ...base,
      ...candidate,
      version: 1,
      settings: {
        ...base.settings,
        ...candidate.settings,
        sync: { ...base.settings.sync, ...candidate.settings?.sync },
      },
      safetyPlan: { ...base.safetyPlan, ...candidate.safetyPlan },
      checkins: Array.isArray(candidate.checkins) ? candidate.checkins : [],
      cravings: Array.isArray(candidate.cravings) ? candidate.cravings : [],
      plans: Array.isArray(candidate.plans) ? candidate.plans : [],
      journal: Array.isArray(candidate.journal) ? candidate.journal : [],
      savedMeetingIds: Array.isArray(candidate.savedMeetingIds) ? candidate.savedMeetingIds : [],
    };
  } catch {
    // Corrupt storage must fail safe, not lock the user out of SOS.
    return defaultState();
  }
}

export function saveState(storage: StorageLike, state: AppState): void {
  storage.setItem(STATE_KEY, JSON.stringify(state));
}

export function wipeStorage(storage: StorageLike): void {
  storage.removeItem(STATE_KEY);
}

/** In-memory backend for tests. */
export function memoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}
