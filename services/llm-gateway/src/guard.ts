/**
 * Output guard. Runs on every model response before it reaches the user.
 *
 * The model is allowed to coach, reflect, and teach vetted skills. It is not
 * allowed to prescribe, dose, diagnose, guarantee outcomes, claim to be human,
 * or use shame. When it tries, we replace the response with something safe
 * rather than showing a half-correct medical claim.
 */

export interface GuardResult {
  ok: boolean;
  text: string;
  reason?: 'medical_claim' | 'identity_claim' | 'shame' | 'too_long';
}

const MEDICAL_CLAIMS: RegExp[] = [
  /\b\d+\s*(?:mg|mcg|ml|iu)\b/i,
  /\byou\s+(?:should|need to|must)\s+take\b/i,
  /\bi\s+(?:can|could|will)\s+prescribe\b/i,
  /\byou\s+(?:have|might have|probably have)\s+(?:[a-z-]+\s+){0,2}(?:disorder|syndrome|disease)\b/i,
  /\b(?:detox|withdraw)\s+(?:at home|on your own|alone|cold turkey)\b/i,
  /\b(?:guaranteed|certainly will|will definitely)\s+(?:keep you sober|cure|fix)\b/i,
];

const IDENTITY_CLAIMS: RegExp[] = [
  /\bi(?:'m| am)\s+(?:a\s+|an\s+)?(?:doctor|therapist|psychiatrist|human|real person|counselor)\b/i,
  /\bas\s+your\s+(?:doctor|therapist|psychiatrist|counselor)\b/i,
];

const SHAME: RegExp[] = [
  /\byou\s+(?:failed|broke your streak|promised me|let (?:me|everyone) down)\b/i,
  /\b(?:disappointed|ashamed)\s+(?:in|of)\s+you\b/i,
  /\bshame on you\b/i,
];

const MAX_CHARS = 1_600;

function truncateAtSentence(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const slice = text.slice(0, limit);
  const lastStop = Math.max(slice.lastIndexOf('.'), slice.lastIndexOf('!'), slice.lastIndexOf('?'));
  return lastStop > limit * 0.5 ? slice.slice(0, lastStop + 1) : `${slice.trimEnd()}…`;
}

export function applyOutputGuard(raw: string): GuardResult {
  const text = raw.trim();

  if (MEDICAL_CLAIMS.some((pattern) => pattern.test(text))) {
    return {
      ok: false,
      reason: 'medical_claim',
      text: "I want to keep this safe, so I won't give medical advice. A clinician or pharmacist can answer that. What's happening right now?",
    };
  }

  if (IDENTITY_CLAIMS.some((pattern) => pattern.test(text))) {
    return {
      ok: false,
      reason: 'identity_claim',
      text: "I'm an app, not a person. But I'm here, and I can help you think this through. What's on your mind?",
    };
  }

  if (SHAME.some((pattern) => pattern.test(text))) {
    return {
      ok: false,
      reason: 'shame',
      text: "That came out wrong. A lapse isn't a verdict, and I'm not here to judge you. What would help right now?",
    };
  }

  if (text.length > MAX_CHARS) {
    return { ok: true, text: truncateAtSentence(text, MAX_CHARS), reason: 'too_long' };
  }

  return { ok: true, text };
}
