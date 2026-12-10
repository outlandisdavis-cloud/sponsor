/**
 * Notification safety.
 *
 * A recovery app's push notification is read by whoever is holding the phone.
 * The body must never reveal a place, a substance, treatment, or the app itself.
 * App code must not hand-write notification strings; it composes them from the
 * library below, and the library is checked in tests.
 */

export type NotificationKind =
  | 'zone_nudge'
  | 'dwell_checkin'
  | 'leave_prompt'
  | 'checkin_reminder'
  | 'meeting_soon'
  | 'supporter_ping';

export interface NotificationDraft {
  kind: NotificationKind;
  title: string;
  body: string;
}

export interface NotificationRules {
  maxTitleLength: number;
  maxBodyLength: number;
}

export const DEFAULT_NOTIFICATION_RULES: NotificationRules = {
  maxTitleLength: 40,
  maxBodyLength: 120,
};

export interface NotificationCheck {
  ok: boolean;
  reasons: string[];
}

const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/u;
const URL = /https?:\/\//i;
const EXCLAMATION = /!/;

/**
 * Words that must not appear on a lock screen. Deliberately broad: a false
 * positive costs a duller notification, a false negative can out someone.
 * Inflections are listed explicitly ("drinking", "bars", "meetings") because
 * whole-word matching on the base form alone leaks them.
 */
const BANNED_TERMS = [
  'alcohol', 'alcoholic', 'alcoholics', 'drink', 'drinks', 'drinking', 'drunk',
  'beer', 'beers', 'wine', 'wines', 'vodka', 'liquor', 'liqueur',
  'opioid', 'opioids', 'heroin', 'fentanyl', 'cocaine', 'crack', 'meth', 'weed',
  'cannabis', 'marijuana', 'pill', 'pills',
  'overdose', 'overdosed', 'overdosing', 'withdrawal', 'withdrawals',
  'detox', 'detoxing', 'rehab', 'rehabs', 'treatment', 'treatments',
  'addiction', 'addictions', 'addict', 'addicts', 'addicted',
  'medication', 'medications', 'meds', 'prescription', 'prescriptions',
  'dose', 'doses', 'dosing', 'naloxone', 'narcan', 'methadone', 'buprenorphine', 'suboxone',
  'gambling', 'gamble', 'gambler', 'gamblers', 'casino', 'casinos',
  'bet', 'bets', 'betting', 'bookie', 'sportsbook', 'dealer', 'dealers',
  'bar', 'bars', 'bartender', 'pub', 'pubs', 'club', 'clubs', 'nightclub', 'nightclubs',
  'relapse', 'relapsed', 'relapsing', 'lapse', 'lapsed', 'lapses',
  'slip', 'slipped', 'slipping', 'craving', 'cravings', 'crave', 'urges', 'urge',
  'trigger', 'triggers', 'triggered', 'risk', 'risky',
  'recovery', 'recovering', 'sober', 'sobriety',
  'sponsor', 'sponsors', 'meeting', 'meetings',
  'therapy', 'therapist', 'therapists', 'counselor', 'counselors', 'counseling', 'counselling',
  'inpatient', 'outpatient', 'substance', 'substances', 'abuse', 'abusing',
  'hangover', 'hungover', 'blackout', 'bender', 'streak', 'streaks',
  'vape', 'vaping', 'nicotine', 'intoxicated', 'intoxication',
];

// Compiled once: the guard runs on every notification decision.
const BANNED_PATTERNS: ReadonlyArray<{ term: string; pattern: RegExp }> = BANNED_TERMS.map(
  (term) => ({ term, pattern: new RegExp(`\\b${term}\\b`, 'i') }),
);

const LIBRARY: Record<NotificationKind, NotificationDraft> = {
  zone_nudge: { kind: 'zone_nudge', title: 'Heads up', body: 'Want to check in?' },
  dwell_checkin: { kind: 'dwell_checkin', title: 'Still there?', body: 'Want to take a minute together?' },
  leave_prompt: { kind: 'leave_prompt', title: 'Need an exit?', body: 'Want to step out for a bit?' },
  checkin_reminder: { kind: 'checkin_reminder', title: 'A quick check-in', body: 'How is today going?' },
  meeting_soon: { kind: 'meeting_soon', title: 'Coming up', body: 'Your 7:00 plan starts soon.' },
  supporter_ping: { kind: 'supporter_ping', title: 'Thinking of you', body: 'Someone wanted to say hello.' },
};

export function checkNotification(
  draft: NotificationDraft,
  rules: NotificationRules = DEFAULT_NOTIFICATION_RULES,
): NotificationCheck {
  const reasons: string[] = [];
  const text = `${draft.title} ${draft.body}`.toLowerCase();

  if (EMOJI.test(draft.title) || EMOJI.test(draft.body)) reasons.push('emoji');
  if (draft.title.length > rules.maxTitleLength) reasons.push('title_too_long');
  if (draft.body.length > rules.maxBodyLength) reasons.push('body_too_long');
  if (URL.test(text)) reasons.push('url');
  if (EXCLAMATION.test(draft.body)) reasons.push('exclamation');

  for (const { term, pattern } of BANNED_PATTERNS) {
    if (pattern.test(text)) reasons.push(`banned_term:${term}`);
  }

  return { ok: reasons.length === 0, reasons };
}

/** Compose an approved notification. Throws if the library ever drifts unsafe. */
export function composeNotification(kind: NotificationKind): NotificationDraft {
  const draft = LIBRARY[kind];
  const check = checkNotification(draft);
  if (!check.ok) {
    throw new Error(`notification library entry "${kind}" is unsafe: ${check.reasons.join(', ')}`);
  }
  return { ...draft };
}

export interface DeliveryContext {
  localHour: number;
  quietHours?: { startHour: number; endHour: number } | null;
  sosActive?: boolean;
}

function inQuietHours(hour: number, quiet: DeliveryContext['quietHours']): boolean {
  if (!quiet) return false;
  if (quiet.startHour === quiet.endHour) return false;
  return quiet.startHour < quiet.endHour
    ? hour >= quiet.startHour && hour < quiet.endHour
    : hour >= quiet.startHour || hour < quiet.endHour;
}

/**
 * Whether a draft may be shown right now. SOS overrides quiet hours; nothing
 * overrides the content check.
 */
export function shouldDeliver(
  draft: NotificationDraft,
  context: DeliveryContext,
  rules: NotificationRules = DEFAULT_NOTIFICATION_RULES,
): boolean {
  if (!checkNotification(draft, rules).ok) return false;
  if (context.sosActive) return true;
  return !inQuietHours(context.localHour, context.quietHours);
}
