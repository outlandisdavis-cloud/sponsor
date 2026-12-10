import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request as httpRequest } from 'node:http';

import { InMemoryStore, InMemoryTokenStore, RateLimiter, startServer } from '../src/index.ts';

function makeStaticRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'sponsor-static-'));
  writeFileSync(join(root, 'index.html'), '<!doctype html><title>Sponsor</title>');
  writeFileSync(join(root, 'styles.css'), 'body{}');
  writeFileSync(join(root, 'sw.js'), '/* sw */');
  mkdirSync(join(root, 'apps'));
  writeFileSync(join(root, 'apps', 'main.js'), 'export const x = 1;');
  writeFileSync(join(root, 'manifest.webmanifest'), '{}');
  return root;
}

interface RawResponse {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

/** Raw request so paths like /%2e%2e/secret are not normalized by a client. */
function raw(port: number, path: string, method = 'GET'): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port, path, method }, (res) => {
      let body = '';
      res.on('data', (chunk) => (body += chunk));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

async function makeServer(staticRoot?: string) {
  const store = new InMemoryStore();
  const tokens = new InMemoryTokenStore();
  const running = await startServer({
    tokens,
    store,
    limiter: new RateLimiter(30, 0.5),
    coach: async () => ({ kind: 'reply', text: 'ok', model: 'stub' }),
    ...(staticRoot === undefined ? {} : { staticRoot }),
  });
  return running;
}

test('serves the app shell with correct types and no-store HTML', async () => {
  const root = makeStaticRoot();
  const { server, port } = await makeServer(root);
  try {
    const index = await raw(port, '/');
    assert.equal(index.status, 200);
    assert.match(String(index.headers['content-type']), /text\/html/);
    assert.equal(index.headers['cache-control'], 'no-store');
    assert.match(index.body, /Sponsor/);

    const css = await raw(port, '/styles.css');
    assert.match(String(css.headers['content-type']), /text\/css/);
    const js = await raw(port, '/apps/main.js');
    assert.match(String(js.headers['content-type']), /text\/javascript/);
    const manifest = await raw(port, '/manifest.webmanifest');
    assert.match(String(manifest.headers['content-type']), /application\/manifest\+json/);
    const sw = await raw(port, '/sw.js');
    assert.equal(sw.headers['cache-control'], 'no-store');
  } finally {
    server.close();
  }
});

test('path traversal is refused, encoded or not', async () => {
  const root = makeStaticRoot();
  writeFileSync(join(root, '..', 'outside-secret.txt'), 'secret');
  const { server, port } = await makeServer(root);
  try {
    for (const path of ['/..%2foutside-secret.txt', '/%2e%2e/outside-secret.txt', '/apps/../../outside-secret.txt']) {
      const res = await raw(port, path);
      assert.ok(res.status === 403 || res.status === 404, `traversal leaked on ${path}: ${res.status}`);
      assert.equal(res.body.includes('secret'), false);
    }
  } finally {
    server.close();
  }
});

test('extensionless routes fall back to the shell; missing assets 404', async () => {
  const root = makeStaticRoot();
  const { server, port } = await makeServer(root);
  try {
    const route = await raw(port, '/some/deep/route');
    assert.equal(route.status, 200);
    assert.match(route.body, /Sponsor/);
    const missing = await raw(port, '/nope.js');
    assert.equal(missing.status, 404);
  } finally {
    server.close();
  }
});

test('API routes are unaffected and never served from disk', async () => {
  const root = makeStaticRoot();
  const { server, port } = await makeServer(root);
  try {
    const health = await raw(port, '/v1/health');
    assert.equal(health.status, 200);
    assert.match(String(health.headers['content-type']), /application\/json/);
    assert.deepEqual(JSON.parse(health.body), { ok: true });
  } finally {
    server.close();
  }
});

test('HEAD works and POST is not handled by the static layer', async () => {
  const root = makeStaticRoot();
  const { server, port } = await makeServer(root);
  try {
    const head = await raw(port, '/', 'HEAD');
    assert.equal(head.status, 200);
    assert.equal(head.body, '');
    const post = await raw(port, '/', 'POST');
    assert.equal(post.status, 404); // falls through to the API 404, not static
  } finally {
    server.close();
  }
});

test('without staticRoot the server stays API-only', async () => {
  const { server, port } = await makeServer();
  try {
    const res = await raw(port, '/');
    assert.equal(res.status, 404);
    assert.match(String(res.headers['content-type']), /application\/json/);
  } finally {
    server.close();
  }
});
