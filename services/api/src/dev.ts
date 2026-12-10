import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { InMemoryStore, InMemoryTokenStore, MemoryQueue, RateLimiter, startServer } from './index.ts';
import { StubProvider, coach } from '@sponsor/llm-gateway';

/**
 * Local development server. In-memory persistence, stubbed model.
 * Serves the built mobile app (npm run build:mobile) at / when present.
 *
 *   node services/api/src/dev.ts
 *   HOST=0.0.0.0 node services/api/src/dev.ts   # reach it from a phone on the LAN
 */
const repoRoot = join(fileURLToPath(import.meta.url), '..', '..', '..', '..');
const staticRoot = join(repoRoot, 'apps', 'mobile', 'www');
const store = new InMemoryStore();
const tokens = new InMemoryTokenStore();
const provider = new StubProvider(
  'That sounds like a lot. What would make the next ten minutes a little easier?',
);

const host = process.env.HOST ?? '127.0.0.1';
const { port } = await startServer(
  {
    tokens,
    store,
    queue: new MemoryQueue(),
    limiter: new RateLimiter(30, 0.5),
    ...(existsSync(staticRoot) ? { staticRoot } : {}),
    coach: (input) =>
      coach(
        {
          provider,
          consent: {
            isGranted: (userId, scope) => store.isGranted(userId, scope),
          },
          usage: {
            record: (_userId, model, _purpose, tokensIn, tokensOut) => {
              console.log(`[usage] ${model} in=${tokensIn} out=${tokensOut}`);
            },
          },
          audit: {
            record: (_userId, action, meta) => {
              console.log(`[audit] ${action}`, meta);
            },
          },
        },
        input,
      ),
  },
  Number(process.env.PORT ?? 8787),
  host,
);

const token = tokens.issue('demo-user', 'demo-device');
// Dev-only convenience for the E2E harness and curl examples. Lives at the
// repo root, OUTSIDE the served www directory, so it is never web-reachable.
writeFileSync(join(repoRoot, '.dev-token'), token);

console.log(`\nSponsor API on http://${host}:${port}`);
if (existsSync(staticRoot)) {
  console.log(`Mobile app:  http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${port}/  (build: npm run build:mobile)`);
  console.log('On a phone:  HOST=0.0.0.0 npm run dev:api, then open http://<this-machine-LAN-IP>:' + port + '/');
}
console.log(`Token: ${token}\n`);
console.log('In the app: More → Settings → Sync, paste the token and server URL to enable Talk/Sync.');
console.log('Grant AI consent, then coach:\n');
console.log(`  curl -s -X POST http://127.0.0.1:${port}/v1/consent \\`);
console.log(`    -H "authorization: Bearer ${token}" -H "content-type: application/json" \\`);
console.log(`    -d '{"scope":"ai_processing","granted":true,"version":"dev"}'\n`);
console.log(`  curl -s -X POST http://127.0.0.1:${port}/v1/coach \\`);
console.log(`    -H "authorization: Bearer ${token}" -H "content-type: application/json" \\`);
console.log(`    -d '{"message":"I had a hard day"}'`);
