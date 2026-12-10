/**
 * If-then plans (implementation intentions).
 *
 * The plan is written when the user is calm and replayed when a trigger fires.
 * Keep the model pure: validation, normalization, and matching live here so the
 * UI, the AI, and the geofence nudge all agree on what a plan matches.
 */

export interface IfThenPlan {
  id: string;
  ifText: string;
  thenText: string;
  tags: string[];
  active: boolean;
}

export interface PlanDraft {
  ifText: string;
  thenText: string;
  tags: string[];
}

export type PlanValidation =
  | { ok: true; plan: PlanDraft }
  | { ok: false; errors: string[] };

const MIN_TEXT = 3;
const MAX_TEXT = 200;
const MAX_TAGS = 8;
const MAX_TAG_LENGTH = 32;

function isText(value: unknown): value is string {
  return typeof value === 'string';
}

export function validatePlan(input: {
  ifText: unknown;
  thenText: unknown;
  tags?: unknown;
}): PlanValidation {
  const errors: string[] = [];

  const ifText = isText(input.ifText) ? input.ifText.trim() : '';
  const thenText = isText(input.thenText) ? input.thenText.trim() : '';

  if (ifText.length < MIN_TEXT) errors.push('ifText is too short');
  if (ifText.length > MAX_TEXT) errors.push('ifText is too long');
  if (thenText.length < MIN_TEXT) errors.push('thenText is too short');
  if (thenText.length > MAX_TEXT) errors.push('thenText is too long');

  let tags: string[] = [];
  if (input.tags !== undefined) {
    if (!Array.isArray(input.tags)) {
      errors.push('tags must be an array');
    } else {
      const raw = input.tags;
      if (raw.some((tag) => !isText(tag))) errors.push('tags must be strings');
      const cleaned = raw
        .filter(isText)
        .map((tag) => tag.trim().toLowerCase())
        .filter((tag) => tag.length > 0);
      if (cleaned.length > MAX_TAGS) errors.push(`at most ${MAX_TAGS} tags`);
      if (cleaned.some((tag) => tag.length > MAX_TAG_LENGTH)) {
        errors.push(`each tag must be at most ${MAX_TAG_LENGTH} characters`);
      }
      tags = [...new Set(cleaned)];
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, plan: { ifText, thenText, tags } };
}

/**
 * Plans whose tags overlap the situation, ranked by overlap. Inactive plans and
 * plans with no matching tag are never returned.
 */
export function matchPlans(
  plans: readonly IfThenPlan[],
  tags: readonly string[],
): IfThenPlan[] {
  const needle = new Set(tags.map((tag) => tag.trim().toLowerCase()).filter(Boolean));

  return plans
    .filter((plan) => plan.active)
    .map((plan) => {
      const score = plan.tags.filter((tag) => needle.has(tag.toLowerCase())).length;
      return { plan, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.plan);
}

export function bestPlan(
  plans: readonly IfThenPlan[],
  tags: readonly string[],
): IfThenPlan | null {
  return matchPlans(plans, tags)[0] ?? null;
}
