import {
  buildCrisisResponse,
  needsEmergencyHandoff,
  screenCrisis,
} from '@sponsor/domain';
import type { CrisisResponse } from '@sponsor/domain';
import { applyOutputGuard } from './guard.ts';
import type { ChatMessage, Completion, Provider } from './provider.ts';
import { redactPII } from './redact.ts';

export const SYSTEM_PROMPT = `You are Sponsor, a recovery support companion.

You are not a clinician. You do not diagnose, prescribe, give dosing advice, or
give detox instructions. If a question needs medical or legal expertise, say so
plainly and point to a human.

Voice: warm, brief, non-judgmental, and autonomy-supportive. Reflect before you
advise. Ask one question at a time. Never shame. Never use a streak as leverage.
Never claim to be human or to have lived experience. Never promise an outcome.

Keep replies under 120 words unless the user asks for more. Prefer suggesting
one vetted skill over inventing advice. If the user is in crisis, the app has
already shown them resources; do not compete with them.`;

export interface CoachContext {
  framework?: string;
  /** Coarse label only: 'home' | 'work' | 'transit' | 'near_flagged_place'. */
  coarseContext?: string;
  values?: string[];
  triggers?: string[];
  plans?: string[];
  /** Names the app knows, so they can be redacted before the call. */
  entities?: string[];
}

export interface CoachInput {
  userId: string;
  message: string;
  region?: string;
  context?: CoachContext;
  timeoutMs?: number;
}

export type RefusalReason =
  | 'consent'
  | 'timeout'
  | 'provider_error'
  | 'unsafe_output'
  | 'empty_message';

export type CoachResult =
  | { kind: 'crisis'; response: CrisisResponse; deterministic: true }
  | { kind: 'reply'; text: string; model: string }
  | { kind: 'refused'; reason: RefusalReason; message: string };

export interface ConsentChecker {
  isGranted(userId: string, scope: 'ai_processing'): boolean;
}

export interface UsageSink {
  record(
    userId: string,
    model: string,
    purpose: string,
    tokensIn: number,
    tokensOut: number,
  ): void;
}

export interface AuditSink {
  /** Meta must never contain message content. */
  record(userId: string, action: string, meta: Record<string, unknown>): void;
}

export interface GatewayDeps {
  provider: Provider;
  consent: ConsentChecker;
  usage: UsageSink;
  audit: AuditSink;
  defaultTimeoutMs?: number;
}

class TimeoutError extends Error {}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new TimeoutError()), ms);
    // Do not keep the process alive just for a pending timeout.
    (timer as { unref?: () => void }).unref?.();
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export function buildContextBlock(context: CoachContext | undefined): string {
  if (!context) return '';
  const lines: string[] = [];
  if (context.framework) lines.push(`Preferred framework: ${context.framework}`);
  if (context.coarseContext) {
    lines.push(
      `Coarse context: ${context.coarseContext}. Do not describe it as monitoring or surveillance.`,
    );
  }
  if (context.values?.length) lines.push(`Reasons that matter to them: ${context.values.join('; ')}`);
  if (context.triggers?.length) lines.push(`Known triggers: ${context.triggers.join('; ')}`);
  if (context.plans?.length) lines.push(`Their if-then plans: ${context.plans.join('; ')}`);
  return lines.join('\n');
}

export interface PreparedCall {
  system: string;
  messages: ChatMessage[];
  redactionCount: number;
  redactionKinds: string[];
}

/** Redact the message and the context, then assemble the provider payload. */
export function prepareCall(input: CoachInput): PreparedCall {
  const entities = input.context?.entities ?? [];
  const message = redactPII(input.message, entities);
  const contextBlock = redactPII(buildContextBlock(input.context), entities);

  const system = contextBlock.text
    ? `${SYSTEM_PROMPT}\n\nContext (already de-identified):\n${contextBlock.text}`
    : SYSTEM_PROMPT;

  return {
    system,
    messages: [{ role: 'user', content: message.text }],
    redactionCount: message.count + contextBlock.count,
    redactionKinds: [...new Set([...message.kinds, ...contextBlock.kinds])].sort(),
  };
}

export async function coach(deps: GatewayDeps, input: CoachInput): Promise<CoachResult> {
  const region = input.region ?? 'US';
  const message = input.message.trim();

  if (message.length === 0) {
    return { kind: 'refused', reason: 'empty_message', message: 'Say a little about what is going on.' };
  }

  // Tier 0 runs before consent and before the provider. A crisis response is a
  // safety feature, not "AI processing", so it does not require AI consent and
  // it is never rate-limited or model-generated.
  const screen = screenCrisis(message);
  if (screen.signal) {
    deps.audit.record(input.userId, 'ai.crisis_shortcircuit', {
      signal: screen.signal,
      confidence: screen.confidence,
      emergencyHandoff: needsEmergencyHandoff(screen.signal),
    });
    return {
      kind: 'crisis',
      response: buildCrisisResponse(screen.signal, region),
      deterministic: true,
    };
  }

  if (!deps.consent.isGranted(input.userId, 'ai_processing')) {
    deps.audit.record(input.userId, 'ai.consent_denied', {});
    return {
      kind: 'refused',
      reason: 'consent',
      message: 'AI coaching is off in your settings. You can still use the plan, skills, and SOS tools.',
    };
  }

  const prepared = prepareCall(input);
  const timeoutMs = input.timeoutMs ?? deps.defaultTimeoutMs ?? 8_000;

  let completion: Completion;
  try {
    completion = await withTimeout(
      deps.provider.complete({
        system: prepared.system,
        messages: prepared.messages,
        maxTokens: 320,
      }),
      timeoutMs,
    );
  } catch (error) {
    if (error instanceof TimeoutError) {
      deps.audit.record(input.userId, 'ai.timeout', { timeoutMs });
      return {
        kind: 'refused',
        reason: 'timeout',
        message: "I couldn't respond in time. If this is urgent, please call someone now.",
      };
    }
    deps.audit.record(input.userId, 'ai.provider_error', {
      error: error instanceof Error ? error.name : 'unknown',
    });
    return {
      kind: 'refused',
      reason: 'provider_error',
      message: "I'm having trouble right now. Please reach out to a person you trust.",
    };
  }

  deps.usage.record(input.userId, completion.model, 'coach', completion.tokensIn, completion.tokensOut);

  const guarded = applyOutputGuard(completion.text);
  if (!guarded.ok) {
    deps.audit.record(input.userId, 'ai.unsafe_output', {
      reason: guarded.reason,
      redactions: prepared.redactionCount,
    });
    return { kind: 'refused', reason: 'unsafe_output', message: guarded.text };
  }

  // Belt and braces: the model must never be the thing that introduces crisis
  // language into a reply, but if it does, route to the deterministic flow.
  const outputScreen = screenCrisis(guarded.text);
  if (outputScreen.signal) {
    deps.audit.record(input.userId, 'ai.output_crisis', { signal: outputScreen.signal });
    return {
      kind: 'crisis',
      response: buildCrisisResponse(outputScreen.signal, region),
      deterministic: true,
    };
  }

  deps.audit.record(input.userId, 'ai.reply', {
    model: completion.model,
    redactions: prepared.redactionCount,
    redactionKinds: prepared.redactionKinds,
    length: guarded.text.length,
  });

  return { kind: 'reply', text: guarded.text, model: completion.model };
}
