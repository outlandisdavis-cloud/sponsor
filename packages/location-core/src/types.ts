export interface LatLng {
  lat: number;
  lng: number;
}

export type ZoneKind = 'safe' | 'caution' | 'meeting' | 'transit' | 'event';

export interface Zone {
  id: string;
  kind: ZoneKind;
  center: LatLng;
  radiusM: number;
  enabled: boolean;
}

export interface Fix {
  lat: number;
  lng: number;
  /** Horizontal accuracy in metres, as reported by the OS. */
  accuracyM: number;
  /** Epoch milliseconds. */
  ts: number;
  /** Metres per second, if the platform provides it. */
  speedMps?: number;
}

export interface QuietHours {
  /** Local hour 0–23, inclusive. */
  startHour: number;
  /** Local hour 0–23, exclusive. Windows may wrap midnight. */
  endHour: number;
}

export interface MonitorSettings {
  quietHours: QuietHours | null;
  paused: boolean;
  sosActive: boolean;
  maxNudgesPerDay: number;
  perZoneCooldownMs: number;
  dwellThresholdMs: number;
  /** Extra metres required to leave a zone. Prevents flapping at the boundary. */
  exitBufferM: number;
  /** Fixes less accurate than this are ignored for zone decisions. */
  maxAccuracyM: number;
  /** At or below this speed the user is considered stationary. */
  stationarySpeedMps: number;
}

export interface ZoneRuntime {
  inside: boolean;
  enteredAt: number | null;
  lastNudgeAt: number | null;
  /** Set once a dwell nudge has fired for the current visit. */
  dwellNudged: boolean;
}

export interface MonitorState {
  zoneRuntime: Record<string, ZoneRuntime>;
  nudgesToday: number;
  /** Caller-supplied local calendar day, e.g. "2026-12-10". */
  dayKey: string;
  lastFixTs: number;
}

export interface Clock {
  now: number;
  /** Local hour 0–23. */
  localHour: number;
  /** Local calendar day key. */
  dayKey: string;
}

export type Effect =
  | { type: 'enter'; zoneId: string; kind: ZoneKind }
  | { type: 'exit'; zoneId: string; kind: ZoneKind }
  | {
      type: 'nudge';
      reason: 'enter' | 'dwell' | 'leave';
      zoneId: string;
      kind: ZoneKind;
    };

export interface IngestResult {
  state: MonitorState;
  effects: Effect[];
}
