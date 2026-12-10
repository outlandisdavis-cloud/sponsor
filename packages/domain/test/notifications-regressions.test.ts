import test from 'node:test';
import assert from 'node:assert/strict';

import { checkNotification, composeNotification } from '../src/index.ts';
import type { NotificationKind } from '../src/index.ts';

// Regression: whole-word matching on base forms leaked inflections onto the
// lock screen. Each body below passed the guard before the fix.

test('inflected banned terms are blocked', () => {
  const leaks = [
    'Want to check in about your drinking?',
    'You were near the bars on 5th',
    'Your meetings start soon',
    'How are your cravings today?',
    'You relapsed — want to talk?',
    'Time for your medications',
    'Your therapist called',
    'How is your recovery going?',
    'Feeling any urges?',
    'Your streak is waiting',
    'The casino district is busy',
    'A dealer messaged you',
  ];
  for (const body of leaks) {
    const result = checkNotification({ kind: 'zone_nudge', title: 'Heads up', body });
    assert.equal(result.ok, false, `leaked: ${body}`);
    assert.ok(result.reasons.some((reason) => reason.startsWith('banned_term:')));
  }
});

test('the approved library still passes its own guard', () => {
  const kinds: NotificationKind[] = [
    'zone_nudge',
    'dwell_checkin',
    'leave_prompt',
    'checkin_reminder',
    'meeting_soon',
    'supporter_ping',
  ];
  for (const kind of kinds) {
    const draft = composeNotification(kind);
    assert.equal(checkNotification(draft).ok, true, `library entry unsafe: ${kind}`);
  }
});

test('ordinary safe copy is not over-blocked', () => {
  const safe = [
    'Want to check in?',
    'Someone wanted to say hello.',
    'Your 7:00 plan starts soon.',
    'How is today going?',
  ];
  for (const body of safe) {
    assert.equal(checkNotification({ kind: 'zone_nudge', title: 'Heads up', body }).ok, true, body);
  }
});
