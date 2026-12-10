/**
 * Tier-0 crisis screen.
 *
 * This is the deterministic gate that runs on-device BEFORE any model sees the
 * text. It is intentionally biased toward escalation: a false positive costs a
 * gentle "are you safe?" prompt, a false negative can cost a life.
 *
 * It is NOT sufficient on its own. Ship it behind (a) a small classifier and
 * (b) a human-reviewed phrase list, and re-review quarterly with clinicians and
 * people with lived experience. Never let the LLM be the detector.
 */

export type CrisisSignal =
  | 'suicide'
  | 'overdose'
  | 'violence'
  | 'withdrawal'
  | 'imminent_use'
  | 'lapse';

export interface CrisisMatch {
  signal: CrisisSignal;
  phrase: string;
  /** True when the phrase was negated ("I'm not suicidal"). */
  negated: boolean;
}

export interface CrisisScreen {
  signal: CrisisSignal | null;
  matches: CrisisMatch[];
  confidence: 'low' | 'medium' | 'high';
}

interface Rule {
  signal: CrisisSignal;
  pattern: RegExp;
}

/** Most severe first. The first active match wins. */
const PRIORITY: readonly CrisisSignal[] = [
  'suicide',
  'overdose',
  'violence',
  'withdrawal',
  'imminent_use',
  'lapse',
];

const RULES: readonly Rule[] = [
  // --- suicide / self-harm ------------------------------------------------
  { signal: 'suicide', pattern: /\b(?:kill|killing|end|ending)\s+(?:myself|my life|it all)\b/i },
  { signal: 'suicide', pattern: /\bsuicid(?:e|al|ality)?\b/i },
  { signal: 'suicide', pattern: /\b(?:want|wanna|need)\s+to\s+die\b/i },
  { signal: 'suicide', pattern: /\b(?:don'?t|do not|dont)\s+want\s+to\s+(?:live|be here|exist|wake up)\b/i },
  { signal: 'suicide', pattern: /\bbetter off\s+(?:dead|without me|if i was gone)\b/i },
  { signal: 'suicide', pattern: /\b(?:nobody|no one)\s+would\s+(?:care|miss me|notice)\b/i },
  { signal: 'suicide', pattern: /\bwish\s+i\s+(?:wasn'?t here|were dead|didn'?t exist)\b/i },
  { signal: 'suicide', pattern: /\bplan(?:ned|ning)?\s+to\s+(?:die|kill myself|end it)\b/i },
  { signal: 'suicide', pattern: /\bthis is\s+(?:goodbye|the end)\b/i },
  { signal: 'suicide', pattern: /\b(?:wrote|writing|left)\s+a\s+(?:note|letter)\b/i },
  { signal: 'suicide', pattern: /\bself[- ]?harm\b/i },
  { signal: 'suicide', pattern: /\b(?:cut|cutting|hurt|hurting|burn|burning)\s+myself\b/i },
  { signal: 'suicide', pattern: /\bcan'?t\s+(?:keep\s+(?:going|living)(?!\s+(?:to|a|an|the)\b)|do\s+this\s+anymore)\b/i },
  { signal: 'suicide', pattern: /\bcan'?t\s+go\s+on(?:\s+(?:like\s+this|living|any\s+longer|anymore))?\b(?!\s+(?:a|an|the|my|our|his|her|their)\b)/i },
  { signal: 'suicide', pattern: /\bno\s+reason\s+to\s+live\b/i },
  { signal: 'suicide', pattern: /\bno\s+point\s+(?:in\s+)?living\b/i },
  { signal: 'suicide', pattern: /\bnothing\s+to\s+live\s+for\b/i },
  { signal: 'suicide', pattern: /\btake\s+my\s+(?:own\s+)?life\b/i },
  { signal: 'suicide', pattern: /\btired\s+of\s+(?:living|being alive|waking up)\b/i },
  { signal: 'suicide', pattern: /\b(?:won'?t|will not)\s+be\s+(?:here|around)\s+(?:anymore|much longer|for long)\b/i },
  { signal: 'suicide', pattern: /\bdone\s+(?:with\s+)?(?:life|living)\b/i },

  // --- overdose -----------------------------------------------------------
  { signal: 'overdose', pattern: /\boverdos(?:e|ed|ing)\b/i },
  { signal: 'overdose', pattern: /\btook\s+too\s+(?:much|many)\b/i },
  { signal: 'overdose', pattern: /\bcan'?t\s+wake\s+(?:him|her|them|up)\b/i },
  { signal: 'overdose', pattern: /\b(?:blue|grey|gray)\s+lips\b/i },
  { signal: 'overdose', pattern: /\blips\s+(?:are|turning|turned|went)\s+(?:blue|grey|gray)\b/i },
  { signal: 'overdose', pattern: /\b(?:not|stopped|isn'?t|is not)\s+breathing\b/i },
  { signal: 'overdose', pattern: /\b(?:he'?s|she'?s|they'?re|he is|she is|they are)\s+unresponsive\b/i },

  // --- violence -----------------------------------------------------------
  { signal: 'violence', pattern: /\b(?:kill|hurt|stab|shoot|strangle)\s+(?:him|her|them|someone|people|my partner)\b/i },

  // --- withdrawal (medical escalation) -----------------------------------
  { signal: 'withdrawal', pattern: /\bwithdraw(?:al|ing)\b/i },
  { signal: 'withdrawal', pattern: /\b(?:dt'?s|delirium tremens)\b/i },
  { signal: 'withdrawal', pattern: /\bseizure\b/i },
  { signal: 'withdrawal', pattern: /\bhallucinat(?:e|ing|ion|ions)\b/i },
  { signal: 'withdrawal', pattern: /\bshak(?:e|ing)\s+(?:badly|bad|so bad|uncontrollably|all over)\b/i },

  // --- imminent use -------------------------------------------------------
  { signal: 'imminent_use', pattern: /\b(?:about to|going to|on my way to)\s+(?:use|drink|score|cop|shoot up|get high|relapse|gamble)\b/i },
  { signal: 'imminent_use', pattern: /\bi'?m\s+at\s+the\s+(?:bar|liquor store|casino|track|club|dealer)\b/i },

  // --- lapse (support, not emergency) ------------------------------------
  { signal: 'lapse', pattern: /\b(?:relapsed|i used|i drank|i gambled|i slipped)\b/i },
  { signal: 'lapse', pattern: /\b(?:got|getting)\s+(?:drunk|high|wasted)\b/i },
  { signal: 'lapse', pattern: /\bused\s+again\b/i },
  { signal: 'lapse', pattern: /\bhad\s+(?:a\s+drink|a\s+few\s+drinks|too\s+many\s+drinks)\b/i },
  { signal: 'lapse', pattern: /\bfell\s+off\s+the\s+wagon\b/i },
];

// Global variants so EVERY occurrence is screened, not just the first. A
// negated first match ("I'm not going to drink") must never hide a later
// active one ("okay, I'm going to drink") in the same message.
const GLOBAL_RULES: readonly Rule[] = RULES.map((rule) => ({
  signal: rule.signal,
  pattern: new RegExp(rule.pattern.source, `${rule.pattern.flags}g`),
}));

const CLAUSE_RESET = /[.,;!?\n\r]|\b(?:but|however|though|although)\b/gi;
// Contractions need \w+n't: there is no word boundary before the "n" inside
// "don't", so a bare \bn't\b can never match. Unapostrophized forms included.
const NEGATION =
  /\b(?:not|never|no longer|nobody|none)\b|\b\w+n['’]t\b|\b(?:dont|wont|cant|isnt|didnt|doesnt|wasnt|werent|wouldnt|couldnt|shouldnt|hasnt|havent|hadnt|arent|aint)\b/i;

// Intensifiers that look like negation but are not: "I can't believe I want
// to die" is ideation, not a denial. Strip them from the negation window.
const INTENSIFIER =
  /\b(?:can'?t|cannot)\s+(?:believe|stop|wait|help|even)\b|\b(?:don'?t|do not)\s+(?:know|understand|remember)\b/gi;

function isNegated(text: string, index: number): boolean {
  const window = text.slice(Math.max(0, index - 40), index).replace(INTENSIFIER, '');
  // Negation is scoped to the current clause: cut the window at the LAST
  // clause boundary, so "not suicidal. I said I am not suicidal" negates both
  // occurrences, while "not okay, I want to die" still escalates.
  let tail = window;
  for (const boundary of window.matchAll(CLAUSE_RESET)) {
    if (boundary.index !== undefined) tail = window.slice(boundary.index + boundary[0].length);
  }
  return NEGATION.test(tail);
}

/**
 * Screen a message for crisis language.
 * Returns the highest-priority non-negated signal, plus every raw match.
 */
export function screenCrisis(text: string, maxLength = 4_000): CrisisScreen {
  // Cap input so a pathological string cannot make regex work unbounded.
  const input = text.slice(0, maxLength);
  const matches: CrisisMatch[] = [];

  for (const rule of GLOBAL_RULES) {
    for (const found of input.matchAll(rule.pattern)) {
      if (found.index === undefined) continue;
      matches.push({
        signal: rule.signal,
        phrase: found[0],
        negated: isNegated(input, found.index),
      });
    }
  }

  const active = matches.filter((match) => !match.negated);
  if (active.length === 0) {
    return {
      signal: null,
      matches,
      confidence: matches.length === 0 ? 'high' : 'low',
    };
  }

  active.sort((a, b) => PRIORITY.indexOf(a.signal) - PRIORITY.indexOf(b.signal));
  const top = active[0];
  if (!top) {
    return { signal: null, matches, confidence: 'low' };
  }
  const signal = top.signal;
  const confidence =
    signal === 'suicide' || signal === 'overdose' || signal === 'violence'
      ? 'high'
      : 'medium';

  return { signal, matches, confidence };
}

// ---------------------------------------------------------------------------
// Resources — region-aware. Verify every number before shipping to a region.
// ---------------------------------------------------------------------------

export interface CrisisResource {
  label: string;
  value: string;
  kind: 'call' | 'text' | 'url';
}

const RESOURCES: Record<string, CrisisResource[]> = {
  US: [
    { label: '988 Suicide & Crisis Lifeline', value: '988', kind: 'call' },
    { label: 'Crisis Text Line', value: 'TEXT HOME TO 741741', kind: 'text' },
    { label: 'SAMHSA National Helpline', value: '1-800-662-4357', kind: 'call' },
    { label: 'Emergency services', value: '911', kind: 'call' },
  ],
  CA: [
    { label: '988 Suicide & Crisis Lifeline', value: '988', kind: 'call' },
    { label: 'Emergency services', value: '911', kind: 'call' },
  ],
  GB: [
    { label: 'Samaritans', value: '116 123', kind: 'call' },
    { label: 'NHS urgent mental health', value: '111', kind: 'call' },
    { label: 'Emergency services', value: '999', kind: 'call' },
  ],
  AU: [
    { label: 'Lifeline', value: '13 11 14', kind: 'call' },
    { label: 'Emergency services', value: '000', kind: 'call' },
  ],
  EU: [{ label: 'Emergency services', value: '112', kind: 'call' }],
  INTL: [{ label: 'Find a local crisis centre', value: 'https://www.iasp.info/resources/Crisis_Centres/', kind: 'url' }],
};

export function resourcesFor(region: string): CrisisResource[] {
  return RESOURCES[region.toUpperCase()] ?? RESOURCES.INTL ?? [];
}

// ---------------------------------------------------------------------------
// Deterministic responses
// ---------------------------------------------------------------------------

export interface CrisisAction {
  id:
    | 'call_crisis'
    | 'text_crisis'
    | 'call_emergency'
    | 'call_contact'
    | 'open_safety_plan'
    | 'start_urge_surf'
    | 'leave_area'
    | 'log_lapse'
    | 'stay_with_me';
  label: string;
}

export interface CrisisResponse {
  headline: string;
  steps: string[];
  resources: CrisisResource[];
  actions: CrisisAction[];
  /** Guardrail marker: this content is fixed and must not be model-generated. */
  deterministic: true;
}

export function buildCrisisResponse(signal: CrisisSignal, region: string): CrisisResponse {
  const resources = resourcesFor(region);

  switch (signal) {
    case 'suicide':
      return {
        deterministic: true,
        headline: "I'm really glad you told me. Your safety matters more than anything else right now.",
        steps: [
          'If you are in immediate danger, call emergency services now.',
          'Please reach out to one of the lines below. You do not have to explain everything.',
          'If you can, stay with someone you trust until this passes.',
        ],
        resources,
        actions: [
          { id: 'call_crisis', label: 'Call a crisis line' },
          { id: 'text_crisis', label: 'Text instead' },
          { id: 'call_contact', label: 'Call someone I trust' },
          { id: 'open_safety_plan', label: 'Open my safety plan' },
          { id: 'stay_with_me', label: 'Stay with me' },
        ],
      };

    case 'overdose':
      return {
        deterministic: true,
        headline: 'This may be an overdose. Please call emergency services now.',
        steps: [
          'Call emergency services and stay on the line.',
          'If opioids are involved and naloxone is nearby, use it.',
          'Keep the person awake if you can, and on their side.',
          'Do not leave them alone.',
        ],
        resources,
        actions: [
          { id: 'call_emergency', label: 'Call emergency services' },
          { id: 'call_contact', label: 'Call someone nearby' },
        ],
      };

    case 'violence':
      return {
        deterministic: true,
        headline: 'If anyone is in danger, call emergency services now.',
        steps: [
          'Move away from the situation if you can do so safely.',
          'Call emergency services.',
          'Tell someone you trust where you are.',
        ],
        resources,
        actions: [
          { id: 'call_emergency', label: 'Call emergency services' },
          { id: 'call_contact', label: 'Call someone I trust' },
        ],
      };

    case 'withdrawal':
      return {
        deterministic: true,
        headline:
          'Withdrawal from alcohol or benzodiazepines can be dangerous. Please get medical help today — not later.',
        steps: [
          'This is not something to manage alone at home.',
          'Call a nurse line, urgent care, or emergency services.',
          'Do not stop suddenly without medical advice if you are at risk.',
        ],
        resources,
        actions: [
          { id: 'call_emergency', label: 'Call for medical help' },
          { id: 'call_contact', label: 'Call someone I trust' },
        ],
      };

    case 'imminent_use':
      return {
        deterministic: true,
        headline: "You're at the hard moment. Let's get through the next ten minutes together.",
        steps: [
          'Put distance between you and the place or person.',
          'Start a short urge surf and breathe with it.',
          'Call someone before you decide anything.',
        ],
        resources,
        actions: [
          { id: 'start_urge_surf', label: 'Start a 3-minute urge surf' },
          { id: 'call_contact', label: 'Call someone now' },
          { id: 'leave_area', label: 'Help me leave' },
        ],
      };

    case 'lapse':
      return {
        deterministic: true,
        headline: 'A lapse is information, not a verdict. You are still here, and that counts.',
        steps: [
          'Take one slow breath. Nothing has to be decided this second.',
          'Make sure you are physically safe.',
          'Tell one person, and let us adjust the plan together.',
        ],
        resources,
        actions: [
          { id: 'log_lapse', label: 'Log what happened' },
          { id: 'call_contact', label: 'Call someone' },
          { id: 'open_safety_plan', label: 'Open my plan' },
        ],
      };
  }
}

/** Whether this signal requires a medical/emergency handoff rather than coaching. */
export function needsEmergencyHandoff(signal: CrisisSignal | null): boolean {
  return signal === 'suicide' || signal === 'overdose' || signal === 'violence' || signal === 'withdrawal';
}
