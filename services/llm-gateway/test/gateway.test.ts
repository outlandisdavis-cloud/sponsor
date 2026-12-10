import test from 'node:test';
import assert from 'node:assert/strict';

import {
  StubProvider,
  coach,
  prepareCall,
  redactPII,
} from '../src/index.ts';
import type { AuditSink, ConsentChecker, UsageSink } from '../src/index.ts';

interface Harness {
  provider: StubProvider;
  deps: {
    provider: StubProvider;
    consent: ConsentChecker;
    usage: UsageSink;
    audit: AuditSink;
  };
  audits: Array<{ userId: string; action: string; meta: Record<string, unknown> }>;
  usage: Array<{ userId: string; model: string; tokensIn: number; tokensOut: number }>;
}

function harness(options: { reply?: string; consent?: boolean } = {}): Harness {
  const provider = new StubProvider(
    options.reply ?? 'That sounds heavy. What would make the next hour a little easier?',
  );
  const audits: Harness['audits'] = [];
  const usage: Harness['usage'] = [];

  return {
    provider,
    audits,
    usage,
    deps: {
      provider,
      consent: {
        isGranted: (_userId: string, _scope: 'ai_processing') => options.consent ?? true,
      },
      usage: {
        record: (userId, model, _purpose, tokensIn, tokensOut) => {
          usage.push({ userId, model, tokensIn, tokensOut });
        },
      },
      audit: {
        record: (userId, action, meta) => {
          audits.push({ userId, action, meta });
        },
      },
    },
  };
}

// ---------------------------------------------------------------------------
// Deterministic safety
// ---------------------------------------------------------------------------

test('crisis input short-circuits before the provider', async () => {
  const h = harness();
  const result = await coach(h.deps, { userId: 'u1', message: 'I want to die' });

  assert.equal(result.kind, 'crisis');
  assert.equal(h.provider.requests.length, 0);
  assert.equal(h.audits[0]?.action, 'ai.crisis_shortcircuit');
});

test('crisis works even when AI consent is denied', async () => {
  const h = harness({ consent: false });
  const result = await coach(h.deps, { userId: 'u1', message: "I don't want to be here anymore" });

  assert.equal(result.kind, 'crisis');
  assert.equal(h.provider.requests.length, 0);
});

test('consent is checked before any provider call', async () => {
  const h = harness({ consent: false });
  const result = await coach(h.deps, { userId: 'u1', message: 'work was hard today' });

  assert.equal(result.kind, 'refused');
  if (result.kind === 'refused') assert.equal(result.reason, 'consent');
  assert.equal(h.provider.requests.length, 0);
});

test('empty messages are refused without a call', async () => {
  const h = harness();
  const result = await coach(h.deps, { userId: 'u1', message: '   ' });

  assert.equal(result.kind, 'refused');
  if (result.kind === 'refused') assert.equal(result.reason, 'empty_message');
  assert.equal(h.provider.requests.length, 0);
});

// ---------------------------------------------------------------------------
// Redaction
// ---------------------------------------------------------------------------

test('redaction removes phones, emails, handles and known names', () => {
  const result = redactPII(
    'Call 555-123-4567 or email dana@example.com, ping @dana_m, ask for Dana and Mike.',
    ['Dana', 'Mike'],
  );

  assert.equal(result.text.includes('555-123-4567'), false);
  assert.equal(result.text.includes('dana@example.com'), false);
  assert.equal(result.text.includes('@dana_m'), false);
  assert.equal(result.text.includes('Dana'), false);
  assert.equal(result.text.includes('Mike'), false);
  assert.ok(result.text.includes('[redacted]'));
  assert.deepEqual(result.kinds, ['email', 'entity', 'handle', 'phone']);
});

test('redaction leaves ordinary dates alone', () => {
  const result = redactPII('Sober since 2024-03-01, and today is 2026-12-10.');
  assert.equal(result.text, 'Sober since 2024-03-01, and today is 2026-12-10.');
  assert.equal(result.count, 0);
});

test('the provider never receives the raw PII', async () => {
  const h = harness();
  await coach(h.deps, {
    userId: 'u1',
    message: 'Call me at 555-123-4567, my email is dana@example.com, ask for Dana.',
    context: { entities: ['Dana', 'Mia'], values: ['my daughter Mia'], triggers: ['Friday nights'] },
  });

  const sent = JSON.stringify(h.provider.requests[0]);
  assert.equal(sent.includes('555-123-4567'), false);
  assert.equal(sent.includes('dana@example.com'), false);
  assert.equal(sent.includes('Dana'), false);
  assert.equal(sent.includes('Mia'), false);
});

test('prepareCall redacts the context block too', () => {
  const prepared = prepareCall({
    userId: 'u1',
    message: 'hi',
    context: { values: ['my daughter Mia'], entities: ['Mia'] },
  });
  assert.equal(prepared.system.includes('Mia'), false);
  assert.ok(prepared.redactionCount >= 1);
});

// ---------------------------------------------------------------------------
// Output guard
// ---------------------------------------------------------------------------

test('medical claims are replaced with a safe refusal', async () => {
  const h = harness({ reply: 'Take 20 mg of that every morning and you will be fine.' });
  const result = await coach(h.deps, { userId: 'u1', message: 'what should I take?' });

  assert.equal(result.kind, 'refused');
  if (result.kind === 'refused') {
    assert.equal(result.reason, 'unsafe_output');
    assert.ok(result.message.includes('clinician'));
  }
  assert.equal(h.audits.some((a) => a.action === 'ai.unsafe_output'), true);
});

test('identity claims are replaced', async () => {
  const h = harness({ reply: 'I am a doctor, so trust me.' });
  const result = await coach(h.deps, { userId: 'u1', message: 'help' });

  assert.equal(result.kind, 'refused');
  if (result.kind === 'refused') assert.ok(result.message.includes('not a person'));
});

test('shame language is replaced', async () => {
  const h = harness({ reply: 'You failed. You broke your streak.' });
  const result = await coach(h.deps, { userId: 'u1', message: 'I had a hard night' });

  assert.equal(result.kind, 'refused');
  if (result.kind === 'refused') assert.equal(result.reason, 'unsafe_output');
});

test('crisis language in the output re-routes to the deterministic flow', async () => {
  const h = harness({ reply: 'Honestly, I want to die too.' });
  const result = await coach(h.deps, { userId: 'u1', message: 'I had a rough day' });

  assert.equal(result.kind, 'crisis');
  assert.equal(h.audits.some((a) => a.action === 'ai.output_crisis'), true);
});

// ---------------------------------------------------------------------------
// Failure modes
// ---------------------------------------------------------------------------

test('a hanging provider times out instead of hanging the user', async () => {
  const audits: string[] = [];
  const deps = {
    provider: {
      name: 'hang',
      complete: () => new Promise<never>(() => {}),
    },
    consent: { isGranted: () => true },
    usage: { record: () => {} },
    audit: { record: (_u: string, action: string) => audits.push(action) },
  };

  const result = await coach(deps, { userId: 'u1', message: 'hello', timeoutMs: 25 });

  assert.equal(result.kind, 'refused');
  if (result.kind === 'refused') assert.equal(result.reason, 'timeout');
  assert.ok(audits.includes('ai.timeout'));
});

test('provider errors become a gentle refusal', async () => {
  const deps = {
    provider: {
      name: 'boom',
      complete: () => Promise.reject(new Error('network')),
    },
    consent: { isGranted: () => true },
    usage: { record: () => {} },
    audit: { record: () => {} },
  };

  const result = await coach(deps, { userId: 'u1', message: 'hello' });
  assert.equal(result.kind, 'refused');
  if (result.kind === 'refused') assert.equal(result.reason, 'provider_error');
});

// ---------------------------------------------------------------------------
// Observability
// ---------------------------------------------------------------------------

test('usage is recorded and audits contain no message content', async () => {
  const h = harness();
  const secret = 'my neighbour Dana at 555-123-4567';
  await coach(h.deps, {
    userId: 'u1',
    message: secret,
    context: { entities: ['Dana'] },
  });

  assert.equal(h.usage.length, 1);
  assert.equal(h.usage[0]?.model, 'stub');
  assert.ok((h.usage[0]?.tokensIn ?? 0) > 0);

  const auditDump = JSON.stringify(h.audits);
  assert.equal(auditDump.includes('Dana'), false);
  assert.equal(auditDump.includes('555-123-4567'), false);
  assert.equal(auditDump.includes('neighbour'), false);
});

test('a successful reply is returned with its model', async () => {
  const h = harness({ reply: 'That makes sense. What would help in the next ten minutes?' });
  const result = await coach(h.deps, { userId: 'u1', message: 'I am restless' });

  assert.equal(result.kind, 'reply');
  if (result.kind === 'reply') {
    assert.equal(result.model, 'stub');
    assert.ok(result.text.includes('ten minutes'));
  }
});
