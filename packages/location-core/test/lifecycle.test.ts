import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_SETTINGS,
  GeoMonitor,
  createMonitorState,
  dwellMs,
  ingestFix,
  ingestLeavePrompt,
} from '../src/index.ts';
import type { Clock, Fix, MonitorSettings, Zone } from '../src/index.ts';

const zone: Zone = {
  id: 'bar-1',
  kind: 'caution',
  center: { lat: 40.0, lng: -74.0 },
  radiusM: 100,
  enabled: true,
};

const fix: Fix = { lat: 40.0, lng: -74.0, accuracyM: 10, ts: 0, speedMps: 0 };

function clock(now: number, dayKey = '2026-12-10', localHour = 12): Clock {
  return { now, localHour, dayKey };
}

const settings: MonitorSettings = { ...DEFAULT_SETTINGS, quietHours: null };

test('a deleted zone is pruned from runtime state', () => {
  const first = ingestFix(createMonitorState('2026-12-10'), fix, [zone], settings, clock(0));
  assert.equal(first.state.zoneRuntime['bar-1']?.inside, true);

  const second = ingestFix(first.state, fix, [], settings, clock(60_000));
  assert.deepEqual(second.state.zoneRuntime, {});
  assert.equal(dwellMs(second.state, 'bar-1', 10 * 60_000), 0);
});

test('a reused zone id starts fresh, not inside', () => {
  const first = ingestFix(createMonitorState('2026-12-10'), fix, [zone], settings, clock(0));
  const removed = ingestFix(first.state, fix, [], settings, clock(60_000));
  const readded = ingestFix(removed.state, fix, [zone], settings, clock(120_000));
  assert.equal(readded.effects.some((e) => e.type === 'enter'), true);
  assert.equal(readded.state.zoneRuntime['bar-1']?.enteredAt, 120_000);
});

test('disabling a zone clears presence silently and stops dwell accrual', () => {
  const monitor = new GeoMonitor([zone], settings, '2026-12-10');
  monitor.ingest(fix, clock(0));
  monitor.ingest(fix, clock(9 * 60_000)); // dwell nudge fires here
  const nudges = monitor.getState().nudgesToday;
  assert.ok(nudges >= 1);

  monitor.setZones([{ ...zone, enabled: false }]);
  const effects = monitor.ingest(fix, clock(10 * 60_000));
  assert.deepEqual(effects, []); // no exit nag for a zone the user switched off
  assert.equal(monitor.getState().zoneRuntime['bar-1']?.inside, false);
  assert.equal(dwellMs(monitor.getState(), 'bar-1', 20 * 60_000), 0);
});

test('re-enabling a zone requires a fresh enter and a fresh dwell timer', () => {
  const monitor = new GeoMonitor([zone], settings, '2026-12-10');
  monitor.ingest(fix, clock(0));
  monitor.setZones([{ ...zone, enabled: false }]);
  monitor.ingest(fix, clock(60_000));
  monitor.setZones([zone]);
  const effects = monitor.ingest(fix, clock(120_000));
  assert.equal(effects.some((e) => e.type === 'enter'), true);
  assert.equal(monitor.getState().zoneRuntime['bar-1']?.enteredAt, 120_000);
});

test('cooldown survives a disable/enable toggle (no nudge spam)', () => {
  const monitor = new GeoMonitor([zone], settings, '2026-12-10');
  const first = monitor.ingest(fix, clock(0));
  assert.equal(first.some((e) => e.type === 'nudge'), true);

  monitor.setZones([{ ...zone, enabled: false }]);
  monitor.ingest(fix, clock(60_000));
  monitor.setZones([zone]);
  const second = monitor.ingest(fix, clock(120_000));
  assert.equal(second.some((e) => e.type === 'enter'), true);
  assert.equal(second.some((e) => e.type === 'nudge'), false); // still cooling down
});

test('leave prompt rolls the daily counter over at midnight', () => {
  const inside = ingestFix(createMonitorState('2026-12-10'), fix, [zone], settings, clock(0));
  const capped: typeof inside.state = { ...inside.state, nudgesToday: 3 };
  const result = ingestLeavePrompt(capped, zone, settings, clock(60_000, '2026-12-11', 12));
  assert.equal(result.state.dayKey, '2026-12-11');
  assert.equal(result.state.nudgesToday, 0);
  assert.equal(result.effects[0]?.type, 'nudge');
});
