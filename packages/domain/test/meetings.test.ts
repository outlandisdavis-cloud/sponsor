import test from 'node:test';
import assert from 'node:assert/strict';

import { findMeetings, nearestMeeting } from '../src/index.ts';
import type { Meeting } from '../src/index.ts';

const KM_PER_DEG_LAT = 111.1949;

function meeting(id: string, org: string, kmNorth: number): Meeting {
  return { id, name: `Meeting ${id}`, org, lat: kmNorth / KM_PER_DEG_LAT, lng: 0 };
}

const MEETINGS: Meeting[] = [
  meeting('far', 'AA', 12),
  meeting('near', 'SMART', 1),
  meeting('mid', 'AA', 4),
  meeting('mid2', 'NA', 4.5),
];

test('filters by radius and sorts by distance', () => {
  const results = findMeetings(MEETINGS, { center: { lat: 0, lng: 0 }, radiusKm: 5 });
  assert.deepEqual(
    results.map((r) => r.id),
    ['near', 'mid', 'mid2'],
  );
  assert.ok(results[0]!.distanceM < results[1]!.distanceM);
});

test('filters by organisation, case-insensitively', () => {
  const results = findMeetings(MEETINGS, {
    center: { lat: 0, lng: 0 },
    radiusKm: 20,
    orgs: ['aa'],
  });
  assert.deepEqual(
    results.map((r) => r.id),
    ['mid', 'far'],
  );
});

test('respects the limit', () => {
  const results = findMeetings(MEETINGS, { center: { lat: 0, lng: 0 }, radiusKm: 20, limit: 2 });
  assert.equal(results.length, 2);
});

test('an empty directory yields no results', () => {
  assert.deepEqual(findMeetings([], { center: { lat: 0, lng: 0 }, radiusKm: 5 }), []);
});

test('nearestMeeting returns the closest or null', () => {
  assert.equal(nearestMeeting(MEETINGS, { lat: 0, lng: 0 })?.id, 'near');
  assert.equal(nearestMeeting([], { lat: 0, lng: 0 }), null);
});

test('invalid queries throw rather than return nonsense', () => {
  assert.throws(() => findMeetings(MEETINGS, { center: { lat: 0, lng: 0 }, radiusKm: 0 }), RangeError);
  assert.throws(
    () => findMeetings(MEETINGS, { center: { lat: 100, lng: 0 }, radiusKm: 5 }),
    RangeError,
  );
});

test('a meeting exactly at the centre is zero metres away', () => {
  const centre: Meeting = { id: 'here', name: 'Here', org: 'AA', lat: 0, lng: 0 };
  const [result] = findMeetings([centre], { center: { lat: 0, lng: 0 }, radiusKm: 1 });
  assert.equal(result!.distanceM, 0);
});
