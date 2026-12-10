import test from 'node:test';
import assert from 'node:assert/strict';

import { ApiError, createClient } from '../src/index.ts';
import type { SponsorClientOptions } from '../src/index.ts';

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

type Reply = { status?: number; body?: unknown; raw?: string };

function makeClient(reply: Reply = {}, options: Partial<SponsorClientOptions> = {}) {
  const calls: Call[] = [];

  const fakeFetch = async (url: string, init?: RequestInit): Promise<Response> => {
    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries((init?.headers ?? {}) as Record<string, string>)) {
      headers[key.toLowerCase()] = value;
    }
    calls.push({
      url,
      method: init?.method ?? 'GET',
      headers,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });

    const status = reply.status ?? 200;
    const text = reply.raw ?? JSON.stringify(reply.body ?? { ok: true });
    return new Response(text, {
      status,
      headers: { 'content-type': 'application/json' },
    });
  };

  const client = createClient({
    baseUrl: options.baseUrl ?? 'http://api.test',
    token: options.token ?? 'tok-1',
    fetch: fakeFetch as typeof fetch,
  });

  return { client, calls };
}

// ---------------------------------------------------------------------------
// Transport
// ---------------------------------------------------------------------------

test('requests carry the bearer token and a normalized base URL', async () => {
  const { client, calls } = makeClient({ body: { ok: true } }, { baseUrl: 'http://api.test/' });
  const result = await client.health();

  assert.deepEqual(result, { ok: true });
  assert.equal(calls[0]?.url, 'http://api.test/v1/health');
  assert.equal(calls[0]?.method, 'GET');
  assert.equal(calls[0]?.headers.authorization, 'Bearer tok-1');
});

test('setConsent posts a JSON body and parses the record', async () => {
  const record = {
    userId: 'u1',
    scope: 'ai_processing',
    granted: true,
    version: '2026-12-01',
    at: 1,
  };
  const { client, calls } = makeClient({ status: 201, body: record });

  const result = await client.setConsent({
    scope: 'ai_processing',
    granted: true,
    version: '2026-12-01',
  });

  assert.deepEqual(result, record);
  assert.equal(calls[0]?.method, 'POST');
  assert.equal(calls[0]?.headers['content-type'], 'application/json');
  assert.deepEqual(calls[0]?.body, {
    scope: 'ai_processing',
    granted: true,
    version: '2026-12-01',
  });
});

test('getConsent encodes the scope into the path', async () => {
  const { client, calls } = makeClient({ body: { scope: 'cloud_sync', granted: false } });
  await client.getConsent('cloud_sync');
  assert.equal(calls[0]?.url, 'http://api.test/v1/consent/cloud_sync');
});

test('a trailing-slash-free base URL is not doubled', async () => {
  const { client, calls } = makeClient({ body: { ok: true } }, { baseUrl: 'http://api.test///' });
  await client.health();
  assert.equal(calls[0]?.url, 'http://api.test/v1/health');
});

// ---------------------------------------------------------------------------
// The coordinate guarantee, enforced client-side too
// ---------------------------------------------------------------------------

test('zoneEvent serializes only its allowlisted fields', async () => {
  const { client, calls } = makeClient({ status: 201, body: { id: 'z1' } });

  await client.zoneEvent({
    ts: 10,
    zoneKind: 'caution',
    eventType: 'enter',
    responded: true,
    actionTaken: 'urge_surf',
    // A caller bypassing the type must still not leak coordinates.
    lat: 51.5,
    lng: -0.12,
    coords: { lat: 51.5, lng: -0.12 },
  } as never);

  assert.deepEqual(calls[0]?.body, {
    ts: 10,
    zoneKind: 'caution',
    eventType: 'enter',
    responded: true,
    actionTaken: 'urge_surf',
  });
  const sent = JSON.stringify(calls[0]?.body);
  assert.equal(sent.includes('lat'), false);
  assert.equal(sent.includes('lng'), false);
});

test('zoneEvent omits optional fields instead of sending undefined', async () => {
  const { client, calls } = makeClient({ status: 201, body: { id: 'z2' } });
  await client.zoneEvent({ ts: 1, zoneKind: 'safe', eventType: 'exit' });
  assert.deepEqual(calls[0]?.body, { ts: 1, zoneKind: 'safe', eventType: 'exit' });
});

// ---------------------------------------------------------------------------
// Content
// ---------------------------------------------------------------------------

test('journal sends ciphertext and listJournal unwraps the envelope', async () => {
  const entry = { id: 'j1', userId: 'u1', ts: 5, bodyCiphertext: 'AQ==', sharedWithAi: false };
  const first = makeClient({ status: 201, body: entry });
  const created = await first.client.journal({ ts: 5, bodyCiphertext: 'AQ==' });
  assert.deepEqual(created, entry);
  assert.deepEqual(first.calls[0]?.body, { ts: 5, bodyCiphertext: 'AQ==' });

  const second = makeClient({ body: { entries: [entry] } });
  assert.deepEqual(await second.client.listJournal(), [entry]);
  assert.equal(second.calls[0]?.url, 'http://api.test/v1/journal');
});

test('coach returns the discriminated union untouched', async () => {
  const crisis = {
    kind: 'crisis',
    response: { deterministic: true, headline: 'x', steps: [], resources: [], actions: [] },
    deterministic: true,
  };
  const { client } = makeClient({ body: crisis });
  const result = await client.coach({ message: 'I want to die' });
  assert.equal(result.kind, 'crisis');
  if (result.kind === 'crisis') assert.equal(result.response.deterministic, true);
});

// ---------------------------------------------------------------------------
// Threads
// ---------------------------------------------------------------------------

test('thread messages use encoded ids and ciphertext bodies', async () => {
  const { client, calls } = makeClient({
    status: 201,
    body: { id: 'm1', threadId: 't 1', sender: 'user', ts: 1, bodyCiphertext: 'AQ==' },
  });

  await client.sendMessage('t 1', { ts: 1, sender: 'user', bodyCiphertext: 'AQ==' });
  assert.equal(calls[0]?.url, 'http://api.test/v1/threads/t%201/messages');
  assert.deepEqual(calls[0]?.body, { ts: 1, sender: 'user', bodyCiphertext: 'AQ==' });
});

test('listMessages unwraps the envelope', async () => {
  const messages = [
    { id: 'm1', threadId: 't1', sender: 'user', ts: 1, bodyCiphertext: 'AQ==' },
  ];
  const { client } = makeClient({ body: { messages } });
  assert.deepEqual(await client.listMessages('t1'), messages);
});

test('createThread posts the kind', async () => {
  const { client, calls } = makeClient({
    status: 201,
    body: { id: 't1', userId: 'u1', kind: 'supporter', createdAt: 1 },
  });
  await client.createThread('supporter');
  assert.deepEqual(calls[0]?.body, { kind: 'supporter' });
});

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

test('a validation error preserves the field path', async () => {
  const { client } = makeClient({
    status: 400,
    body: { error: 'invalid_request', path: '$.intensity' },
  });

  await assert.rejects(
    client.craving({ ts: 1, intensity: 99, outcome: 'unknown' }),
    (error: unknown) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.status, 400);
      assert.equal(error.code, 'invalid_request');
      assert.equal(error.path, '$.intensity');
      return true;
    },
  );
});

test('consent and rate-limit errors surface their codes', async () => {
  const consent = makeClient({ status: 403, body: { error: 'consent_required' } });
  await assert.rejects(consent.client.createThread('supporter'), (error: unknown) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.code, 'consent_required');
    return true;
  });

  const limited = makeClient({ status: 429, body: { error: 'rate_limited' } });
  await assert.rejects(limited.client.coach({ message: 'hi' }), (error: unknown) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.code, 'rate_limited');
    return true;
  });
});

test('a non-JSON error body still becomes an ApiError', async () => {
  const { client } = makeClient({ status: 502, raw: '<html>bad gateway</html>' });
  await assert.rejects(client.health(), (error: unknown) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 502);
    assert.equal(error.code, 'http_error');
    return true;
  });
});
