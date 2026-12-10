import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_NOTIFICATION_RULES,
  checkNotification,
  composeNotification,
  shouldDeliver,
} from '../src/index.ts';
import type { NotificationDraft, NotificationKind } from '../src/index.ts';

const KINDS: NotificationKind[] = [
  'zone_nudge',
  'dwell_checkin',
  'leave_prompt',
  'checkin_reminder',
  'meeting_soon',
  'supporter_ping',
];

const draft = (body: string, title = 'Heads up'): NotificationDraft => ({
  kind: 'zone_nudge',
  title,
  body,
});

test('every library entry is lock-screen safe', () => {
  for (const kind of KINDS) {
    const composed = composeNotification(kind);
    const check = checkNotification(composed);
    assert.equal(check.ok, true, `${kind} failed: ${check.reasons.join(', ')}`);
  }
});

test('composeNotification returns a copy, not the library object', () => {
  const a = composeNotification('zone_nudge');
  const b = composeNotification('zone_nudge');
  assert.notEqual(a, b);
  assert.deepEqual(a, b);
});

test('place names are blocked', () => {
  const check = checkNotification(draft('You are near the bar on 5th'));
  assert.equal(check.ok, false);
  assert.ok(check.reasons.includes('banned_term:bar'));
});

test('substance and treatment words are blocked', () => {
  for (const body of ['Time for your medication', 'Your treatment starts soon', 'Detox reminder']) {
    assert.equal(checkNotification(draft(body)).ok, false, body);
  }
});

test('app identity is blocked', () => {
  const check = checkNotification(draft('Open Sponsor to check in'));
  assert.equal(check.ok, false);
  assert.ok(check.reasons.includes('banned_term:sponsor'));
});

test('meetings are not named on the lock screen', () => {
  const check = checkNotification(draft('Your AA meeting starts in 10 minutes'));
  assert.equal(check.ok, false);
  assert.ok(check.reasons.some((reason) => reason.startsWith('banned_term:')));
});

test('emoji are blocked', () => {
  assert.equal(checkNotification(draft('Heads up 😀')).ok, false);
  assert.equal(checkNotification({ kind: 'zone_nudge', title: '✨', body: 'hi' }).ok, false);
});

test('URLs, exclamations and overlong copy are blocked', () => {
  assert.ok(checkNotification(draft('See https://example.com')).reasons.includes('url'));
  assert.ok(checkNotification(draft('Check in now!')).reasons.includes('exclamation'));
  assert.ok(
    checkNotification(draft('a'.repeat(DEFAULT_NOTIFICATION_RULES.maxBodyLength + 1))).reasons.includes(
      'body_too_long',
    ),
  );
});

test('quiet hours suppress delivery', () => {
  const composed = composeNotification('zone_nudge');
  assert.equal(
    shouldDeliver(composed, { localHour: 2, quietHours: { startHour: 23, endHour: 7 } }),
    false,
  );
  assert.equal(
    shouldDeliver(composed, { localHour: 12, quietHours: { startHour: 23, endHour: 7 } }),
    true,
  );
});

test('SOS overrides quiet hours but not the content check', () => {
  const composed = composeNotification('checkin_reminder');
  assert.equal(
    shouldDeliver(composed, { localHour: 2, quietHours: { startHour: 23, endHour: 7 }, sosActive: true }),
    true,
  );
  assert.equal(
    shouldDeliver(draft('You are near the bar'), { localHour: 12, sosActive: true }),
    false,
  );
});

test('an unsafe draft is never delivered', () => {
  const unsafe: NotificationDraft = {
    kind: 'dwell_checkin',
    title: 'Relapse risk',
    body: 'You are at the casino',
  };
  assert.equal(shouldDeliver(unsafe, { localHour: 12 }), false);
});
