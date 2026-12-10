import { haversineMeters, isValidFix } from './geo.ts';
import type {
  Clock,
  Effect,
  Fix,
  IngestResult,
  MonitorSettings,
  MonitorState,
  Zone,
  ZoneKind,
  ZoneRuntime,
} from './types.ts';

/**
 * Quiet defaults, deliberately boring:
 *   - max three nudges a day, one per zone per hour
 *   - quiet hours 23:00–07:00
 *   - a dwell nudge only after eight stationary minutes
 *   - ignore fixes worse than 100 m
 */
export const DEFAULT_SETTINGS: MonitorSettings = {
  quietHours: { startHour: 23, endHour: 7 },
  paused: false,
  sosActive: false,
  maxNudgesPerDay: 3,
  perZoneCooldownMs: 60 * 60 * 1000,
  dwellThresholdMs: 8 * 60 * 1000,
  exitBufferM: 40,
  maxAccuracyM: 100,
  stationarySpeedMps: 1,
};

const NUDGEABLE: ReadonlySet<ZoneKind> = new Set<ZoneKind>(['caution', 'event']);

export function createMonitorState(dayKey: string): MonitorState {
  return { zoneRuntime: {}, nudgesToday: 0, dayKey, lastFixTs: 0 };
}

function emptyRuntime(): ZoneRuntime {
  return { inside: false, enteredAt: null, lastNudgeAt: null, dwellNudged: false };
}

function inQuietHours(hour: number, quiet: MonitorSettings['quietHours']): boolean {
  if (!quiet) return false;
  if (quiet.startHour === quiet.endHour) return false;
  return quiet.startHour < quiet.endHour
    ? hour >= quiet.startHour && hour < quiet.endHour
    : hour >= quiet.startHour || hour < quiet.endHour;
}

function isStationary(fix: Fix, settings: MonitorSettings): boolean {
  // Unknown speed is treated as stationary; callers that care should provide it.
  return fix.speedMps === undefined || fix.speedMps <= settings.stationarySpeedMps;
}

function canNudge(
  state: MonitorState,
  zoneId: string,
  settings: MonitorSettings,
  clock: Clock,
): boolean {
  if (settings.paused || settings.sosActive) return false;
  if (inQuietHours(clock.localHour, settings.quietHours)) return false;
  if (state.nudgesToday >= settings.maxNudgesPerDay) return false;

  const runtime = state.zoneRuntime[zoneId];
  if (
    runtime?.lastNudgeAt != null &&
    clock.now - runtime.lastNudgeAt < settings.perZoneCooldownMs
  ) {
    return false;
  }
  return true;
}

/**
 * Fold one location fix into the monitor.
 *
 * Pure: same inputs always produce the same output, and the input state is not
 * mutated. Effects are decisions, not actions — the caller decides how to
 * notify. This is what makes the geofence logic testable without a phone.
 *
 * Hysteresis: enter at `radius`, leave at `radius + buffer`. Entering is
 * therefore never blocked by drift, and the buffer stops boundary flapping.
 */
export function ingestFix(
  state: MonitorState,
  fix: Fix,
  zones: readonly Zone[],
  settings: MonitorSettings,
  clock: Clock,
): IngestResult {
  const effects: Effect[] = [];

  // A bad fix must not move state, or a 2 km accuracy spike resets a dwell timer.
  if (!isValidFix(fix) || fix.accuracyM > settings.maxAccuracyM) {
    return { state, effects };
  }

  const runtime: Record<string, ZoneRuntime> = { ...state.zoneRuntime };
  const next: MonitorState = {
    zoneRuntime: runtime,
    nudgesToday: state.dayKey === clock.dayKey ? state.nudgesToday : 0,
    dayKey: clock.dayKey,
    lastFixTs: clock.now,
  };

  const enterCandidates: Zone[] = [];
  const dwellCandidates: Zone[] = [];
  const presentIds = new Set<string>();

  for (const zone of zones) {
    presentIds.add(zone.id);

    if (!zone.enabled || !Number.isFinite(zone.radiusM) || zone.radiusM <= 0) {
      // A disabled zone must not keep accruing dwell, and re-enabling it must
      // require a fresh enter. Clear presence silently (no exit nudge for a
      // zone the user switched off) but keep the cooldown so toggling a zone
      // cannot be used to spam nudges.
      const previous = runtime[zone.id];
      if (previous?.inside) {
        runtime[zone.id] = {
          inside: false,
          enteredAt: null,
          lastNudgeAt: previous.lastNudgeAt,
          dwellNudged: false,
        };
      }
      continue;
    }

    const previous = runtime[zone.id] ?? emptyRuntime();
    const distance = haversineMeters(fix, zone.center);
    const exitBuffer = Math.max(settings.exitBufferM, 2 * fix.accuracyM);
    const inside = previous.inside
      ? distance <= zone.radiusM + exitBuffer
      : distance <= zone.radiusM;

    if (inside && !previous.inside) {
      runtime[zone.id] = {
        inside: true,
        enteredAt: clock.now,
        lastNudgeAt: previous.lastNudgeAt,
        dwellNudged: false,
      };
      effects.push({ type: 'enter', zoneId: zone.id, kind: zone.kind });
      enterCandidates.push(zone);
      continue;
    }

    if (!inside && previous.inside) {
      runtime[zone.id] = {
        inside: false,
        enteredAt: null,
        lastNudgeAt: previous.lastNudgeAt,
        dwellNudged: false,
      };
      effects.push({ type: 'exit', zoneId: zone.id, kind: zone.kind });
      continue;
    }

    runtime[zone.id] = previous;

    if (
      inside &&
      !previous.dwellNudged &&
      previous.enteredAt !== null &&
      clock.now - previous.enteredAt >= settings.dwellThresholdMs &&
      isStationary(fix, settings)
    ) {
      dwellCandidates.push(zone);
    }
  }

  // Deleted zones must not leave stale presence behind: a removed zone that
  // was "inside" would otherwise report dwell forever and poison a future
  // zone that reuses the id.
  for (const id of Object.keys(runtime)) {
    if (!presentIds.has(id)) delete runtime[id];
  }

  // A safe zone suppresses caution nudges inside its area. The user told us this
  // is a good place; do not nag them about the bar next door.
  const inSafeZone = zones.some(
    (zone) => zone.enabled && zone.kind === 'safe' && runtime[zone.id]?.inside === true,
  );

  const fireNudge = (zone: Zone, reason: 'enter' | 'dwell'): void => {
    if (!NUDGEABLE.has(zone.kind)) return;
    if (inSafeZone) return;
    if (!canNudge(next, zone.id, settings, clock)) return;

    const previous = next.zoneRuntime[zone.id] ?? emptyRuntime();
    next.nudgesToday += 1;
    next.zoneRuntime[zone.id] = {
      ...previous,
      lastNudgeAt: clock.now,
      dwellNudged: reason === 'dwell' ? true : previous.dwellNudged,
    };
    effects.push({ type: 'nudge', reason, zoneId: zone.id, kind: zone.kind });
  };

  for (const zone of enterCandidates) fireNudge(zone, 'enter');
  for (const zone of dwellCandidates) fireNudge(zone, 'dwell');

  return { state: next, effects };
}

/** Milliseconds the user has been continuously inside a zone. */
export function dwellMs(state: MonitorState, zoneId: string, now: number): number {
  const runtime = state.zoneRuntime[zoneId];
  if (!runtime?.inside || runtime.enteredAt === null) return 0;
  return Math.max(0, now - runtime.enteredAt);
}

/**
 * The leave prompt is a caller decision because it needs a craving signal the
 * monitor does not own. Keep the threshold in one place.
 */
export function shouldPromptToLeave(
  state: MonitorState,
  zoneId: string,
  now: number,
  craving: number,
  options: { minDwellMs?: number; cravingThreshold?: number } = {},
): boolean {
  const minDwellMs = options.minDwellMs ?? 20 * 60 * 1000;
  const cravingThreshold = options.cravingThreshold ?? 6;
  return dwellMs(state, zoneId, now) >= minDwellMs && craving >= cravingThreshold;
}

/**
 * Emit a leave prompt. This deliberately bypasses the per-zone cooldown and the
 * daily cap: if the user is inside a flagged place with a high craving, a nudge
 * is the point. Pause, SOS, and quiet hours still apply.
 */
export function ingestLeavePrompt(
  state: MonitorState,
  zone: Zone,
  settings: MonitorSettings,
  clock: Clock,
): IngestResult {
  const effects: Effect[] = [];
  const runtime = state.zoneRuntime[zone.id];

  if (!NUDGEABLE.has(zone.kind)) return { state, effects };
  if (!runtime?.inside) return { state, effects };
  if (settings.paused || settings.sosActive) return { state, effects };
  if (inQuietHours(clock.localHour, settings.quietHours)) return { state, effects };

  const next: MonitorState = {
    ...state,
    nudgesToday: state.dayKey === clock.dayKey ? state.nudgesToday : 0,
    dayKey: clock.dayKey,
    zoneRuntime: {
      ...state.zoneRuntime,
      [zone.id]: { ...runtime, lastNudgeAt: clock.now },
    },
    lastFixTs: clock.now,
  };
  effects.push({ type: 'nudge', reason: 'leave', zoneId: zone.id, kind: zone.kind });
  return { state: next, effects };
}

/** Thin stateful wrapper for app code. All decisions still live in ingestFix. */
export class GeoMonitor {
  private zones: readonly Zone[];
  private settings: MonitorSettings;
  private state: MonitorState;

  constructor(
    zones: readonly Zone[],
    settings: MonitorSettings = DEFAULT_SETTINGS,
    dayKey = '1970-01-01',
  ) {
    this.zones = zones;
    this.settings = settings;
    this.state = createMonitorState(dayKey);
  }

  setZones(zones: readonly Zone[]): void {
    this.zones = zones;
  }

  setSettings(settings: MonitorSettings): void {
    this.settings = settings;
  }

  ingest(fix: Fix, clock: Clock): Effect[] {
    const result = ingestFix(this.state, fix, this.zones, this.settings, clock);
    this.state = result.state;
    return result.effects;
  }

  leavePrompt(zone: Zone, clock: Clock): Effect[] {
    const result = ingestLeavePrompt(this.state, zone, this.settings, clock);
    this.state = result.state;
    return result.effects;
  }

  getState(): MonitorState {
    return this.state;
  }
}
