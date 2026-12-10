import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_SETTINGS,
  createMonitorState,
  dwellMs,
  haversineMeters,
  ingestFix,
  ingestLeavePrompt,
  shouldPromptToLeave,
} from '../src/index.ts';
import type { Clock, Effect, Fix, MonitorSettings, Zone } from '../src/index.ts';

const METRES_PER_DEG_LAT = 111_194.9;
const DAY = '2026-12-10';

const mLat = (metres: number): number => metres / METRES_PER_DEG_LAT;

function zone(id: string, kind: Zone['kind'], radiusM = 200): Zone {
  return { id, kind, center: { lat: 0, lng: 0 }, radiusM, enabled: true };
}

function fixAt(lat: number, lng: number, ts: number, accuracyM = 10, speedMps = 0): Fix {
  return { lat, lng, accuracyM, ts, speedMps };
}

function clock(now: number, localHour = 12, dayKey = DAY): Clock {
  return { now, localHour, dayKey };
}

function settings(overrides: Partial<MonitorSettings> = {}): MonitorSettings {
  return { ...DEFAULT_SETTINGS, ...overrides };
}

function nudges(effects: Effect[]): Effect[] {
  return effects.filter((effect) => effect.type === 'nudge');
}

// ---------------------------------------------------------------------------
// Distance
// ---------------------------------------------------------------------------

test('haversine: one degree of latitude is ~111 km', () => {
  const d = haversineMeters({ lat: 0, lng: 0 }, { lat: 1, lng: 0 });
  assert.ok(Math.abs(d - 111_195) < 100, `expected ~111195 m, got ${d}`);
});

test('haversine: handles the antimeridian', () => {
  const d = haversineMeters({ lat: 0, lng: 179.9 }, { lat: 0, lng: -179.9 });
  assert.ok(Math.abs(d - 22_239) < 200, `expected ~22239 m, got ${d}`);
});

// ---------------------------------------------------------------------------
// Hysteresis and accuracy
// ---------------------------------------------------------------------------

test('hysteresis: enter at radius, leave only past radius + buffer', () => {
  const z = zone('z', 'caution', 200);
  const s = settings();

  let result = ingestFix(createMonitorState(DAY), fixAt(mLat(210), 0, 0), [z], s, clock(0));
  assert.equal(result.effects.filter((e) => e.type === 'enter').length, 0);
  assert.equal(result.effects.filter((e) => e.type === 'exit').length, 0);

  result = ingestFix(result.state, fixAt(mLat(199), 0, 1_000), [z], s, clock(1_000));
  assert.equal(result.effects.filter((e) => e.type === 'enter').length, 1);

  result = ingestFix(result.state, fixAt(mLat(230), 0, 2_000), [z], s, clock(2_000));
  assert.equal(result.effects.filter((e) => e.type === 'exit').length, 0);

  result = ingestFix(result.state, fixAt(mLat(250), 0, 3_000), [z], s, clock(3_000));
  assert.equal(result.effects.filter((e) => e.type === 'exit').length, 1);
});

test('accuracy gate: a 500 m fix never moves state', () => {
  const z = zone('z', 'caution', 200);
  const start = createMonitorState(DAY);
  const result = ingestFix(start, fixAt(0, 0, 1_000, 500), [z], settings(), clock(1_000));
  assert.equal(result.effects.length, 0);
  assert.equal(result.state.lastFixTs, 0);
  assert.deepEqual(result.state.zoneRuntime, {});
});

test('invalid coordinates are ignored', () => {
  const z = zone('z', 'caution', 200);
  const result = ingestFix(createMonitorState(DAY), fixAt(999, 0, 0), [z], settings(), clock(0));
  assert.equal(result.effects.length, 0);
});

// ---------------------------------------------------------------------------
// Nudging rules
// ---------------------------------------------------------------------------

test('a caution zone nudges on entry; a safe zone does not', () => {
  const caution = ingestFix(
    createMonitorState(DAY),
    fixAt(0, 0, 0),
    [zone('c', 'caution')],
    settings(),
    clock(0),
  );
  assert.equal(nudges(caution.effects).length, 1);

  const safe = ingestFix(
    createMonitorState(DAY),
    fixAt(0, 0, 0),
    [zone('s', 'safe')],
    settings(),
    clock(0),
  );
  assert.equal(nudges(safe.effects).length, 0);
});

test('safe zone precedence suppresses a caution nudge', () => {
  const zones = [zone('s', 'safe', 500), zone('c', 'caution', 200)];
  const result = ingestFix(createMonitorState(DAY), fixAt(0, 0, 0), zones, settings(), clock(0));
  assert.equal(result.effects.filter((e) => e.type === 'enter').length, 2);
  assert.equal(nudges(result.effects).length, 0);
});

test('quiet hours suppress the nudge but not the transition', () => {
  const result = ingestFix(
    createMonitorState(DAY),
    fixAt(0, 0, 0),
    [zone('c', 'caution')],
    settings(),
    clock(0, 2), // 02:00
  );
  assert.equal(result.effects.filter((e) => e.type === 'enter').length, 1);
  assert.equal(nudges(result.effects).length, 0);
});

test('paused and SOS both suppress nudges', () => {
  const paused = ingestFix(
    createMonitorState(DAY),
    fixAt(0, 0, 0),
    [zone('c', 'caution')],
    settings({ paused: true }),
    clock(0),
  );
  assert.equal(nudges(paused.effects).length, 0);

  const sos = ingestFix(
    createMonitorState(DAY),
    fixAt(0, 0, 0),
    [zone('c', 'caution')],
    settings({ sosActive: true }),
    clock(0),
  );
  assert.equal(nudges(sos.effects).length, 0);
});

test('per-zone cooldown blocks a quick re-entry', () => {
  const z = zone('c', 'caution', 200);
  const s = settings();

  let result = ingestFix(createMonitorState(DAY), fixAt(0, 0, 0), [z], s, clock(0));
  assert.equal(nudges(result.effects).length, 1);

  result = ingestFix(result.state, fixAt(mLat(300), 0, 60_000), [z], s, clock(60_000));
  result = ingestFix(result.state, fixAt(0, 0, 120_000), [z], s, clock(120_000));
  assert.equal(nudges(result.effects).length, 0, 're-entry inside cooldown must stay quiet');

  result = ingestFix(result.state, fixAt(mLat(300), 0, 180_000), [z], s, clock(180_000));
  result = ingestFix(result.state, fixAt(0, 0, 61 * 60_000), [z], s, clock(61 * 60_000));
  assert.equal(nudges(result.effects).length, 1, 're-entry after cooldown may nudge');
});

test('daily cap limits total nudges regardless of zones', () => {
  const zones = [zone('a', 'caution'), zone('b', 'event')];
  const result = ingestFix(
    createMonitorState(DAY),
    fixAt(0, 0, 0),
    zones,
    settings({ maxNudgesPerDay: 1, perZoneCooldownMs: 0 }),
    clock(0),
  );
  assert.equal(nudges(result.effects).length, 1);
});

test('day rollover resets the daily counter', () => {
  const z = zone('c', 'caution');
  const s = settings({ perZoneCooldownMs: 0 });

  let result = ingestFix(createMonitorState(DAY), fixAt(0, 0, 0), [z], s, clock(0, 12, DAY));
  assert.equal(nudges(result.effects).length, 1);

  result = ingestFix(result.state, fixAt(mLat(300), 0, 1_000), [z], s, clock(1_000, 12, DAY));
  result = ingestFix(result.state, fixAt(0, 0, 2_000), [z], s, clock(2_000, 12, '2026-12-11'));
  assert.equal(nudges(result.effects).length, 1);
});

// ---------------------------------------------------------------------------
// Dwell
// ---------------------------------------------------------------------------

test('dwell fires once after the threshold while stationary', () => {
  const z = zone('c', 'caution');
  const s = settings({ perZoneCooldownMs: 0, dwellThresholdMs: 8 * 60_000 });

  let result = ingestFix(createMonitorState(DAY), fixAt(0, 0, 0), [z], s, clock(0));
  assert.equal(nudges(result.effects).length, 1); // entry

  result = ingestFix(result.state, fixAt(0, 0, 9 * 60_000), [z], s, clock(9 * 60_000));
  assert.equal(nudges(result.effects).length, 1); // dwell

  result = ingestFix(result.state, fixAt(0, 0, 10 * 60_000), [z], s, clock(10 * 60_000));
  assert.equal(nudges(result.effects).length, 0); // never twice per visit
});

test('dwell does not fire while moving', () => {
  const z = zone('c', 'caution');
  const s = settings({ perZoneCooldownMs: 0, dwellThresholdMs: 8 * 60_000 });

  let result = ingestFix(createMonitorState(DAY), fixAt(0, 0, 0), [z], s, clock(0));
  result = ingestFix(result.state, fixAt(0, 0, 9 * 60_000, 10, 5), [z], s, clock(9 * 60_000));
  assert.equal(nudges(result.effects).length, 0);
});

test('dwellMs and leave prompt thresholds', () => {
  const z = zone('c', 'caution');
  const s = settings({ perZoneCooldownMs: 0 });

  let result = ingestFix(createMonitorState(DAY), fixAt(0, 0, 0), [z], s, clock(0));
  assert.equal(dwellMs(result.state, 'c', 0), 0);

  result = ingestFix(result.state, fixAt(0, 0, 25 * 60_000), [z], s, clock(25 * 60_000));
  assert.ok(dwellMs(result.state, 'c', 25 * 60_000) >= 25 * 60_000);
  assert.equal(shouldPromptToLeave(result.state, 'c', 25 * 60_000, 7), true);
  assert.equal(shouldPromptToLeave(result.state, 'c', 25 * 60_000, 3), false);

  const leave = ingestLeavePrompt(result.state, z, s, clock(25 * 60_000));
  assert.equal(nudges(leave.effects).length, 1);
  assert.equal((nudges(leave.effects)[0] as Extract<Effect, { type: 'nudge' }>).reason, 'leave');
});

test('leave prompt is suppressed in quiet hours', () => {
  const z = zone('c', 'caution');
  const s = settings({ perZoneCooldownMs: 0 });

  const entered = ingestFix(createMonitorState(DAY), fixAt(0, 0, 0), [z], s, clock(0, 2));
  const leave = ingestLeavePrompt(entered.state, z, s, clock(25 * 60_000, 2));
  assert.equal(nudges(leave.effects).length, 0);
});

// ---------------------------------------------------------------------------
// Purity
// ---------------------------------------------------------------------------

test('ingestFix does not mutate the input state', () => {
  const start = createMonitorState(DAY);
  const before = JSON.stringify(start);
  ingestFix(start, fixAt(0, 0, 0), [zone('c', 'caution')], settings(), clock(0));
  assert.equal(JSON.stringify(start), before);
});
