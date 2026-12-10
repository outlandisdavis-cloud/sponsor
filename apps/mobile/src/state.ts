/**
 * App state: pure shape + transitions. No DOM, no storage, no clock — every
 * function takes what it needs and returns a new state. The UI layer and the
 * tests drive the same transitions, so what ships is what was tested.
 */

import { validatePlan } from '@sponsor/domain';
import type { IfThenPlan, PlanDraft } from '@sponsor/domain';
import type { Region } from '@sponsor/api-client';

export interface Halt {
  hungry: number;
  angry: number;
  lonely: number;
  tired: number;
}

export interface Checkin {
  id: string;
  ts: number;
  mood: number;
  craving: number;
  sleepHours: number;
  halt: Halt;
}

export interface CravingEvent {
  id: string;
  ts: number;
  intensity: number;
  outcome: 'rode_it_out' | 'used' | 'unknown';
  skillIds: string[];
}

/** Journal entries are sealed at rest. Plaintext never touches storage. */
export interface SealedEntry {
  id: string;
  ts: number;
  ciphertext: string;
  moodTag?: string;
}

export interface SafetyPlan {
  warningSigns: string[];
  coping: string[];
  people: { name: string; phone: string }[];
  places: string[];
  reasons: string[];
}

export interface PinRecord {
  salt: string;
  hash: string;
  duressSalt: string | null;
  duressHash: string | null;
}

export interface SyncSettings {
  enabled: boolean;
  baseUrl: string;
  token: string;
  /** Highest ts already pushed; check-ins/journal newer than this sync. */
  watermarkTs: number;
}

export interface Settings {
  region: Region;
  quietHours: { startHour: number; endHour: number } | null;
  aiConsent: boolean;
  discreet: boolean;
  sync: SyncSettings;
}

export interface AppState {
  version: 1;
  settings: Settings;
  pin: PinRecord | null;
  /** Base64 AES-256-GCM device key for the journal. Wiped by panic wipe. */
  journalKey: string | null;
  checkins: Checkin[];
  cravings: CravingEvent[];
  plans: IfThenPlan[];
  journal: SealedEntry[];
  safetyPlan: SafetyPlan;
  savedMeetingIds: string[];
}

export function defaultState(): AppState {
  return {
    version: 1,
    settings: {
      region: 'US',
      quietHours: { startHour: 23, endHour: 7 },
      aiConsent: false,
      discreet: false,
      sync: { enabled: false, baseUrl: '', token: '', watermarkTs: 0 },
    },
    pin: null,
    journalKey: null,
    checkins: [],
    cravings: [],
    plans: [],
    journal: [],
    safetyPlan: { warningSigns: [], coping: [], people: [], places: [], reasons: [] },
    savedMeetingIds: [],
  };
}

export function addCheckin(
  state: AppState,
  input: { id: string; ts: number; mood: number; craving: number; sleepHours: number; halt: Halt },
): AppState {
  const checkin: Checkin = {
    id: input.id,
    ts: input.ts,
    mood: clampInt(input.mood, 1, 5),
    craving: clampInt(input.craving, 0, 10),
    sleepHours: clamp(input.sleepHours, 0, 24),
    halt: {
      hungry: clampInt(input.halt.hungry, 1, 5),
      angry: clampInt(input.halt.angry, 1, 5),
      lonely: clampInt(input.halt.lonely, 1, 5),
      tired: clampInt(input.halt.tired, 1, 5),
    },
  };
  return { ...state, checkins: [...state.checkins, checkin].slice(-500) };
}

export function addCraving(
  state: AppState,
  input: { id: string; ts: number; intensity: number; outcome: CravingEvent['outcome']; skillIds?: string[] },
): AppState {
  const event: CravingEvent = {
    id: input.id,
    ts: input.ts,
    intensity: clampInt(input.intensity, 0, 10),
    outcome: input.outcome,
    skillIds: input.skillIds ?? [],
  };
  return { ...state, cravings: [...state.cravings, event].slice(-500) };
}

export type PlanResult = { ok: true; state: AppState } | { ok: false; errors: string[] };

export function addPlan(
  state: AppState,
  input: { id: string; ifText: unknown; thenText: unknown; tags?: unknown },
): PlanResult {
  const validation = validatePlan(input);
  if (!validation.ok) return { ok: false, errors: validation.errors };
  const draft: PlanDraft = validation.plan;
  const plan: IfThenPlan = { id: input.id, ...draft, active: true };
  return { ok: true, state: { ...state, plans: [...state.plans, plan] } };
}

export function togglePlan(state: AppState, planId: string): AppState {
  return {
    ...state,
    plans: state.plans.map((plan) =>
      plan.id === planId ? { ...plan, active: !plan.active } : plan,
    ),
  };
}

export function removePlan(state: AppState, planId: string): AppState {
  return { ...state, plans: state.plans.filter((plan) => plan.id !== planId) };
}

export function addJournalEntry(state: AppState, entry: SealedEntry): AppState {
  return { ...state, journal: [entry, ...state.journal].slice(0, 1_000) };
}

export function removeJournalEntry(state: AppState, entryId: string): AppState {
  return { ...state, journal: state.journal.filter((entry) => entry.id !== entryId) };
}

export function toggleSavedMeeting(state: AppState, meetingId: string): AppState {
  const saved = state.savedMeetingIds.includes(meetingId)
    ? state.savedMeetingIds.filter((id) => id !== meetingId)
    : [...state.savedMeetingIds, meetingId];
  return { ...state, savedMeetingIds: saved };
}

/**
 * Tags describing the situation right now, derived from the latest check-in.
 * These feed the if-then matcher so the plan the user wrote when calm is the
 * plan that shows up when it matters.
 */
export function situationTags(checkin: Checkin | undefined, localHour: number): string[] {
  if (!checkin) return [];
  const tags: string[] = [];
  if (checkin.craving >= 6) tags.push('craving');
  if (checkin.mood <= 2) tags.push('low-mood');
  if (checkin.sleepHours < 6) tags.push('tired');
  if (checkin.halt.hungry >= 4) tags.push('hungry');
  if (checkin.halt.angry >= 4) tags.push('angry');
  if (checkin.halt.lonely >= 4) tags.push('lonely');
  if (checkin.halt.tired >= 4) tags.push('tired');
  if (localHour >= 22 || localHour < 5) tags.push('late-night');
  return [...new Set(tags)];
}

/** Everything the user owns, in one portable object. Used by export. */
export function exportBundle(state: AppState): Record<string, unknown> {
  return {
    exportedAt: new Date().toISOString(),
    note: 'Journal entries are end-to-end encrypted; they can only be opened with the device key.',
    settings: state.settings,
    checkins: state.checkins,
    cravings: state.cravings,
    plans: state.plans,
    journalCiphertext: state.journal,
    safetyPlan: state.safetyPlan,
    savedMeetingIds: state.savedMeetingIds,
  };
}

/** Panic wipe: a fresh state, nothing retained. The old key is gone with it. */
export function wipedState(): AppState {
  return defaultState();
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function clampInt(value: number, min: number, max: number): number {
  return Math.round(clamp(value, min, max));
}
