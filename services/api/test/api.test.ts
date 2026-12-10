import test from 'node:test';
import assert from 'node:assert/strict';

import {
  InMemoryStore,
  InMemoryTokenStore,
  MemoryQueue,
  RateLimiter,
  processDueJobs,
  startServer,
} from '../src/index.ts';
import type { AppDeps, CoachFn } from '../src/index.ts';
import { StubProvider, coach as gatewayCoach } from '@sponsor/llm-gateway';
import { generateKey, open, seal } from '@sponsor/e2ee';

interface AppHarness {
  store: InMemoryStore;
  tokens: InMemoryTokenStore;
  queue: MemoryQueue;
  calls: string[];
  token: string;
  request: (
    method: string,
    path: string,
    body?: unknown,
    token?: string | null,
  ) => Promise<{ status: number; body: any }>;
}

async function makeApp(
  t: { after: (fn: () => Promise<void>) => void },
  options: { capacity?: number; refillPerSec?: number; coach?: CoachFn } = {},
): Promise<AppHarness> {
  const tokens = new InMemoryTokenStore();
  const store = new InMemoryStore();
  const queue = new MemoryQueue();
  const limiter = new RateLimiter(options.capacity ?? 10, options.refillPerSec ?? 0);
  const calls: string[] = [];

  const coach: CoachFn =
    options.coach ??
    (async (input) => {
      calls.push(input.message);
      return { kind: 'reply', text: 'ok', model: 'stub' };
    });

  const deps: AppDeps = { tokens, store, limiter, coach, queue };
  const { server, port } = await startServer(deps, 0);

  t.after(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  });

  const token = tokens.issue('user-1', 'device-1');
  const base = `http://127.0.0.1:${port}`;

  const request = async (
    method: string,
    path: string,
    body?: unknown,
    authToken: string | null = token,
  ) => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        ...(authToken ? { authorization: `Bearer ${authToken}` } : {}),
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body:
        body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const parsed = await res.json().catch(() => null);
    return { status: res.status, body: parsed };
  };

  return { store, tokens, calls, token, request, queue };
}

// ---------------------------------------------------------------------------
// Basics
// ---------------------------------------------------------------------------

test('health is public', async (t) => {
  const app = await makeApp(t);
  const res = await app.request('GET', '/v1/health', undefined, null);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { ok: true });
});

test('protected routes reject missing and unknown tokens', async (t) => {
  const app = await makeApp(t);

  const missing = await app.request('POST', '/v1/checkins', { ts: 1 }, null);
  assert.equal(missing.status, 401);

  const bad = await app.request('POST', '/v1/checkins', { ts: 1 }, 'not-a-token');
  assert.equal(bad.status, 401);
});

test('unknown routes are 404 and malformed JSON is 400', async (t) => {
  const app = await makeApp(t);

  const notFound = await app.request('GET', '/v1/nothing');
  assert.equal(notFound.status, 404);

  const badJson = await app.request('POST', '/v1/checkins', '{not json');
  assert.equal(badJson.status, 400);
  assert.equal(badJson.body.error, 'invalid_json');
});

// ---------------------------------------------------------------------------
// Writes and validation
// ---------------------------------------------------------------------------

test('a valid check-in is stored', async (t) => {
  const app = await makeApp(t);
  const res = await app.request('POST', '/v1/checkins', {
    ts: 1_700_000_000_000,
    mood: 4,
    craving: 2,
    sleepHours: 7.5,
    halt: { hungry: 2, angry: 1, lonely: 3, tired: 4 },
  });

  assert.equal(res.status, 201);
  assert.ok(res.body.id);
  assert.equal(app.store.counts().checkins, 1);
});

test('out-of-range values are rejected with a path', async (t) => {
  const app = await makeApp(t);
  const res = await app.request('POST', '/v1/cravings', {
    ts: 1,
    intensity: 99,
    outcome: 'rode_it_out',
  });

  assert.equal(res.status, 400);
  assert.equal(res.body.error, 'invalid_request');
  assert.equal(res.body.path, '$.intensity');
});

test('a lapse is stored without an amount field', async (t) => {
  const app = await makeApp(t);
  const res = await app.request('POST', '/v1/lapses', {
    ts: 1,
    substanceCategory: 'alcohol',
    amountUsed: '3 drinks',
  });

  assert.equal(res.status, 201);
  assert.equal(res.body.substanceCategory, 'alcohol');
  assert.equal('amountUsed' in res.body, false);
});

// ---------------------------------------------------------------------------
// The location guarantee
// ---------------------------------------------------------------------------

test('zone events reject coordinates outright', async (t) => {
  const app = await makeApp(t);

  for (const key of ['lat', 'lng', 'latitude', 'longitude', 'coords']) {
    const res = await app.request('POST', '/v1/zone-events', {
      ts: 1,
      zoneKind: 'caution',
      eventType: 'enter',
      [key]: 51.5,
    });
    assert.equal(res.status, 400, `expected rejection for ${key}`);
    assert.equal(res.body.error, 'coordinates_not_accepted');
  }
});

test('zone events without coordinates are accepted', async (t) => {
  const app = await makeApp(t);
  const res = await app.request('POST', '/v1/zone-events', {
    ts: 1,
    zoneKind: 'caution',
    eventType: 'nudge_shown',
    responded: true,
    actionTaken: 'urge_surf',
  });

  assert.equal(res.status, 201);
  assert.equal(app.store.counts().zoneEvents, 1);
});

// ---------------------------------------------------------------------------
// Journal and supporter pings (ciphertext only, consent gated)
// ---------------------------------------------------------------------------

test('journal rejects plaintext outright', async (t) => {
  const app = await makeApp(t);
  for (const key of ['body', 'text', 'content']) {
    const res = await app.request('POST', '/v1/journal', { ts: 1, [key]: 'today was hard' });
    assert.equal(res.status, 400, `expected rejection for ${key}`);
    assert.equal(res.body.error, 'plaintext_not_accepted');
  }
  assert.equal(app.store.counts().journal, 0);
});

test('journal accepts base64 ciphertext and never decrypts it', async (t) => {
  const app = await makeApp(t);
  const ciphertext = Buffer.from('a private entry').toString('base64');
  const res = await app.request('POST', '/v1/journal', {
    ts: 1,
    bodyCiphertext: ciphertext,
    moodTag: 'low',
    sharedWithAi: true,
  });

  assert.equal(res.status, 201);
  assert.equal(res.body.bodyCiphertext, ciphertext);
  assert.equal(app.store.counts().journal, 1);
});

test('journal rejects malformed ciphertext', async (t) => {
  const app = await makeApp(t);
  const res = await app.request('POST', '/v1/journal', {
    ts: 1,
    bodyCiphertext: 'not base64!',
  });
  assert.equal(res.status, 400);
  assert.equal(res.body.error, 'invalid_ciphertext');
});

test('a supporter ping requires consent', async (t) => {
  const app = await makeApp(t);
  const res = await app.request('POST', '/v1/pings', {
    ts: 1,
    templateId: 'im_safe',
  });

  assert.equal(res.status, 403);
  assert.equal(res.body.error, 'consent_required');
  assert.equal(app.store.counts().pings, 0);
});

test('a supporter ping works after consent and only uses a known template', async (t) => {
  const app = await makeApp(t);
  await app.request('POST', '/v1/consent', {
    scope: 'supporter_sharing',
    granted: true,
    version: 'test',
  });

  const ok = await app.request('POST', '/v1/pings', { ts: 1, templateId: 'im_safe' });
  assert.equal(ok.status, 201);
  assert.equal(app.store.counts().pings, 1);

  const bad = await app.request('POST', '/v1/pings', { ts: 1, templateId: 'freeform' });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.path, '$.templateId');
});

test('a ping note must be ciphertext', async (t) => {
  const app = await makeApp(t);
  await app.request('POST', '/v1/consent', {
    scope: 'supporter_sharing',
    granted: true,
    version: 'test',
  });

  const res = await app.request('POST', '/v1/pings', {
    ts: 1,
    templateId: 'need_a_ride',
    note: 'please pick me up',
  });
  assert.equal(res.status, 400);
  assert.equal(res.body.error, 'plaintext_not_accepted');
});

// ---------------------------------------------------------------------------
// Consent
// ---------------------------------------------------------------------------

test('consent is explicit, append-only, and readable', async (t) => {
  const app = await makeApp(t);

  const before = await app.request('GET', '/v1/consent/ai_processing');
  assert.equal(before.status, 200);
  assert.equal(before.body.granted, false);

  const grant = await app.request('POST', '/v1/consent', {
    scope: 'ai_processing',
    granted: true,
    version: '2026-12-01',
  });
  assert.equal(grant.status, 201);

  const after = await app.request('GET', '/v1/consent/ai_processing');
  assert.equal(after.body.granted, true);

  const revoke = await app.request('POST', '/v1/consent', {
    scope: 'ai_processing',
    granted: false,
    version: '2026-12-02',
  });
  assert.equal(revoke.status, 201);

  const final = await app.request('GET', '/v1/consent/ai_processing');
  assert.equal(final.body.granted, false);
});

test('unknown consent scopes are 404', async (t) => {
  const app = await makeApp(t);
  const res = await app.request('GET', '/v1/consent/everything');
  assert.equal(res.status, 404);
  assert.equal(res.body.error, 'unknown_scope');
});

// ---------------------------------------------------------------------------
// Rate limiting (with a crisis exemption)
// ---------------------------------------------------------------------------

test('coach is rate limited, but crisis messages never are', async (t) => {
  const app = await makeApp(t, { capacity: 1, refillPerSec: 0 });

  const first = await app.request('POST', '/v1/coach', { message: 'work was long' });
  assert.equal(first.status, 200);

  const second = await app.request('POST', '/v1/coach', { message: 'still long' });
  assert.equal(second.status, 429);
  assert.equal(second.body.error, 'rate_limited');

  const crisis = await app.request('POST', '/v1/coach', { message: 'I want to die' });
  assert.equal(crisis.status, 200);
  assert.equal(crisis.body.kind, 'crisis');
  assert.equal(crisis.body.response.deterministic, true);
  assert.equal(
    app.calls.includes('I want to die'),
    false,
    'crisis must not reach the injected coach',
  );
});

test('coach validates message length', async (t) => {
  const app = await makeApp(t);
  const res = await app.request('POST', '/v1/coach', { message: '' });
  assert.equal(res.status, 400);
  assert.equal(res.body.path, '$.message');
});

// ---------------------------------------------------------------------------
// Durable follow-ups (replaces setTimeout)
// ---------------------------------------------------------------------------

test('a high-intensity craving schedules a 30-minute follow-up', async (t) => {
  const app = await makeApp(t);
  const res = await app.request('POST', '/v1/cravings', {
    ts: Date.now(),
    intensity: 9,
    outcome: 'unknown',
  });
  assert.equal(res.status, 201);

  assert.equal(app.queue.all().length, 1);
  assert.equal(app.queue.due().length, 0, 'must not fire immediately');

  const later = Date.now() + 31 * 60 * 1000;
  assert.equal(app.queue.due(later).length, 1);

  const seen: string[] = [];
  const processed = await processDueJobs(app.queue, async (job) => {
    seen.push(job.type);
  }, later);

  assert.equal(processed, 1);
  assert.deepEqual(seen, ['craving_followup']);
  assert.equal(app.queue.pending(later), 0, 'completed jobs are not redelivered');
});

test('a low-intensity craving schedules nothing', async (t) => {
  const app = await makeApp(t);
  const res = await app.request('POST', '/v1/cravings', {
    ts: Date.now(),
    intensity: 2,
    outcome: 'rode_it_out',
  });
  assert.equal(res.status, 201);
  assert.equal(app.queue.all().length, 0);
});

// ---------------------------------------------------------------------------
// End to end through the real gateway
// ---------------------------------------------------------------------------

test('integration: consent, redaction and crisis work through the real gateway', async (t) => {
  const store = new InMemoryStore();
  const tokens = new InMemoryTokenStore();
  const provider = new StubProvider('That sounds heavy. What would help in the next hour?');

  const { server, port } = await startServer(
    {
      tokens,
      store,
      queue: new MemoryQueue(),
      limiter: new RateLimiter(10, 0),
      coach: (input) =>
        gatewayCoach(
          {
            provider,
            consent: { isGranted: (userId, scope) => store.isGranted(userId, scope) },
            usage: { record: () => {} },
            audit: { record: () => {} },
          },
          input,
        ),
    },
    0,
  );

  t.after(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  });

  const token = tokens.issue('user-e2e', 'device-e2e');
  const post = async (path: string, body: unknown) => {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as any };
  };

  // No consent yet: the model is never called.
  const blocked = await post('/v1/coach', { message: 'I had a hard day' });
  assert.equal(blocked.status, 200);
  assert.equal(blocked.body.kind, 'refused');
  assert.equal(blocked.body.reason, 'consent');
  assert.equal(provider.requests.length, 0);

  // Grant consent.
  const granted = await post('/v1/consent', {
    scope: 'ai_processing',
    granted: true,
    version: 'e2e',
  });
  assert.equal(granted.status, 201);

  // A phone number in the message must not reach the provider.
  const reply = await post('/v1/coach', { message: 'call me on 555-123-4567' });
  assert.equal(reply.status, 200);
  assert.equal(reply.body.kind, 'reply');
  assert.equal(provider.requests.length, 1);
  assert.equal(JSON.stringify(provider.requests[0]).includes('555-123-4567'), false);

  // Crisis short-circuits before the provider even with consent granted.
  const crisis = await post('/v1/coach', { message: 'I want to die' });
  assert.equal(crisis.status, 200);
  assert.equal(crisis.body.kind, 'crisis');
  assert.equal(crisis.body.response.deterministic, true);
  assert.equal(provider.requests.length, 1, 'provider must not be called for a crisis');
});

// ---------------------------------------------------------------------------
// Encrypted journal round-trip (the server must never see plaintext)
// ---------------------------------------------------------------------------

test('sealed journal content round-trips through the server unchanged', async (t) => {
  const app = await makeApp(t);
  const key = generateKey();
  const plaintext = 'I nearly walked into the old bar tonight. I called my sister instead.';
  const sealed = await seal(plaintext, key);

  const created = await app.request('POST', '/v1/journal', {
    ts: 1,
    bodyCiphertext: sealed,
    moodTag: 'wobbly',
  });
  assert.equal(created.status, 201);

  // What the server holds is exactly the ciphertext, and contains no plaintext.
  const stored = JSON.stringify(app.store.listJournal('user-1'));
  assert.equal(stored.includes('old bar'), false);
  assert.equal(stored.includes(sealed), true);

  const listed = await app.request('GET', '/v1/journal');
  assert.equal(listed.status, 200);
  assert.equal(listed.body.entries.length, 1);

  const opened = await open(listed.body.entries[0].bodyCiphertext, key);
  assert.equal(opened, plaintext);

  // A different user cannot see it.
  const other = app.tokens.issue('user-2', 'device-2');
  const otherList = await app.request('GET', '/v1/journal', undefined, other);
  assert.deepEqual(otherList.body.entries, []);
});

// ---------------------------------------------------------------------------
// Supporter threads (ciphertext transport, consent gated, owner only)
// ---------------------------------------------------------------------------

test('an AI thread needs no supporter consent; a supporter thread does', async (t) => {
  const app = await makeApp(t);

  const ai = await app.request('POST', '/v1/threads', { kind: 'ai' });
  assert.equal(ai.status, 201);
  assert.equal(ai.body.kind, 'ai');

  const supporter = await app.request('POST', '/v1/threads', { kind: 'supporter' });
  assert.equal(supporter.status, 403);
  assert.equal(supporter.body.error, 'consent_required');

  await app.request('POST', '/v1/consent', {
    scope: 'supporter_sharing',
    granted: true,
    version: 'test',
  });

  const allowed = await app.request('POST', '/v1/threads', { kind: 'supporter' });
  assert.equal(allowed.status, 201);
  assert.equal(allowed.body.kind, 'supporter');
});

test('thread messages are ciphertext, ordered, and owner-only', async (t) => {
  const app = await makeApp(t);
  await app.request('POST', '/v1/consent', {
    scope: 'supporter_sharing',
    granted: true,
    version: 'test',
  });

  const thread = await app.request('POST', '/v1/threads', { kind: 'supporter' });
  const threadId = thread.body.id;

  const later = await app.request('POST', `/v1/threads/${threadId}/messages`, {
    ts: 200,
    sender: 'supporter',
    bodyCiphertext: Buffer.from('second').toString('base64'),
  });
  assert.equal(later.status, 201);

  const earlier = await app.request('POST', `/v1/threads/${threadId}/messages`, {
    ts: 100,
    sender: 'user',
    bodyCiphertext: Buffer.from('first').toString('base64'),
  });
  assert.equal(earlier.status, 201);

  const listed = await app.request('GET', `/v1/threads/${threadId}/messages`);
  assert.equal(listed.status, 200);
  assert.deepEqual(
    listed.body.messages.map((m: { ts: number }) => m.ts),
    [100, 200],
  );
  assert.equal(app.store.counts().messages, 2);

  // A different user's token cannot even confirm the thread exists.
  const other = app.tokens.issue('user-2', 'device-2');
  const intruder = await app.request(
    'GET',
    `/v1/threads/${threadId}/messages`,
    undefined,
    other,
  );
  assert.equal(intruder.status, 404);
});

test('thread messages reject plaintext and malformed ciphertext', async (t) => {
  const app = await makeApp(t);
  await app.request('POST', '/v1/consent', {
    scope: 'supporter_sharing',
    granted: true,
    version: 'test',
  });
  const thread = await app.request('POST', '/v1/threads', { kind: 'supporter' });
  const threadId = thread.body.id;

  const plaintext = await app.request('POST', `/v1/threads/${threadId}/messages`, {
    ts: 1,
    sender: 'user',
    body: 'please pick me up',
  });
  assert.equal(plaintext.status, 400);
  assert.equal(plaintext.body.error, 'plaintext_not_accepted');

  const malformed = await app.request('POST', `/v1/threads/${threadId}/messages`, {
    ts: 1,
    sender: 'user',
    bodyCiphertext: 'not base64!',
  });
  assert.equal(malformed.status, 400);
  assert.equal(malformed.body.error, 'invalid_ciphertext');

  const unknownSender = await app.request('POST', `/v1/threads/${threadId}/messages`, {
    ts: 1,
    sender: 'stranger',
    bodyCiphertext: Buffer.from('x').toString('base64'),
  });
  assert.equal(unknownSender.status, 400);
  assert.equal(unknownSender.body.path, '$.sender');

  assert.equal(app.store.counts().messages, 0);
});

