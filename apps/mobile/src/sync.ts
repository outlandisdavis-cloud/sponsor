/**
 * Optional, user-controlled sync. Off by default; the app is fully functional
 * without it (doc 04 §7). Rules enforced here:
 *
 *   - Check-in timestamps are coarsened to the hour before they leave (doc 04
 *     §5: reduce inference risk).
 *   - Journal entries leave only as ciphertext — sealed on device by e2ee.
 *   - Nothing syncs without an explicit enable plus a server consent record.
 *   - The watermark advances only over items the server actually accepted.
 */

import type { SponsorClient } from '@sponsor/api-client';
import type { AppState, Checkin, SealedEntry } from './state.ts';

export const HOUR_MS = 3_600_000;

export function coarsenTs(ts: number): number {
  return Math.floor(ts / HOUR_MS) * HOUR_MS;
}

export interface PendingSync {
  checkins: Checkin[];
  journal: SealedEntry[];
}

export function pendingSync(state: AppState): PendingSync {
  const watermark = state.settings.sync.watermarkTs;
  return {
    checkins: state.checkins.filter((row) => row.ts > watermark).sort((a, b) => a.ts - b.ts),
    journal: state.journal.filter((row) => row.ts > watermark).sort((a, b) => a.ts - b.ts),
  };
}

export interface SyncOutcome {
  state: AppState;
  pushed: number;
  error: string | null;
}

export async function runSync(client: SponsorClient, state: AppState): Promise<SyncOutcome> {
  if (!state.settings.sync.enabled) {
    return { state, pushed: 0, error: null };
  }

  const pending = pendingSync(state);
  let pushed = 0;
  let watermark = state.settings.sync.watermarkTs;

  try {
    await client.setConsent({ scope: 'cloud_sync', granted: true, version: 'mobile-1' });

    for (const checkin of pending.checkins) {
      await client.checkin({
        ts: coarsenTs(checkin.ts),
        mood: checkin.mood,
        craving: checkin.craving,
        sleepHours: checkin.sleepHours,
        halt: checkin.halt,
      });
      pushed += 1;
      watermark = Math.max(watermark, checkin.ts);
    }

    for (const entry of pending.journal) {
      await client.journal({
        ts: coarsenTs(entry.ts),
        bodyCiphertext: entry.ciphertext,
        ...(entry.moodTag === undefined ? {} : { moodTag: entry.moodTag }),
      });
      pushed += 1;
      watermark = Math.max(watermark, entry.ts);
    }

    return {
      state: {
        ...state,
        settings: { ...state.settings, sync: { ...state.settings.sync, watermarkTs: watermark } },
      },
      pushed,
      error: null,
    };
  } catch (error) {
    // Keep the watermark at the last accepted item so a retry resumes cleanly.
    return {
      state: {
        ...state,
        settings: { ...state.settings, sync: { ...state.settings.sync, watermarkTs: watermark } },
      },
      pushed,
      error: error instanceof Error ? error.message : 'sync failed',
    };
  }
}
