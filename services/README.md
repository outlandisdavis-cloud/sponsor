# Services

Two services, no framework dependencies, runnable on Node 26 with type stripping.

| Service | Responsibility |
| --- | --- |
| `api` | Thin sync surface: auth, rate limits, schema validation, durable job scheduling. Refuses coordinates. |
| `llm-gateway` | Consent gate, PII redaction, deterministic crisis short-circuit, output guard, timeout, usage-only logging. |

## Guarantees (and the tests that hold them)

| Guarantee | Where | Test |
| --- | --- | --- |
| Crisis text never reaches the model | `gateway.ts` → `screenCrisis` and `server.ts` | `gateway.test.ts`, `api.test.ts` |
| Crisis works without AI consent | same | same |
| No provider call without `ai_processing` consent | `gateway.ts` | same |
| Names, phones, emails, handles, URLs, long IDs are redacted | `redact.ts` | same |
| Medical, identity, and shame outputs are replaced | `guard.ts` | same |
| A hanging provider cannot hang the user | `withTimeout` | same |
| Audit metadata never contains message content | `gateway.ts` | same |
| The API never accepts coordinates | `server.ts` → `rejectCoordinates` | `api.test.ts` |
| The client cannot serialize coordinates | `api-client` zone-event allowlist | `client.test.ts` |
| Crisis turns bypass the rate limiter | `server.ts` | same |
| Follow-ups are durable jobs, not `setTimeout` | `queue.ts` + cravings route | same |
| Unknown keys are dropped; every rejection carries a path | `validate.ts` | same |
| Journal and message content is ciphertext only | `server.ts` → `rejectPlaintext` / `assertCiphertext` | same |
| Sealed journal content survives a round trip, and the server copy has no plaintext | `@sponsor/e2ee` + journal routes | same |
| Supporter threads require consent and are owner-only | `server.ts` + `store.ts` | same |

## Endpoints

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| `GET` | `/v1/health` | no | liveness |
| `POST` | `/v1/consent` | yes | `{scope, granted, version}`, append-only |
| `GET` | `/v1/consent/:scope` | yes | current state |
| `POST` | `/v1/checkins` | yes | mood/craving/sleep/HALT |
| `POST` | `/v1/cravings` | yes | schedules a 30-min follow-up when intensity ≥ 7 |
| `POST` | `/v1/lapses` | yes | no amount field |
| `POST` | `/v1/zone-events` | yes | **rejects** lat/lng/coords |
| `POST` | `/v1/journal` | yes | ciphertext only; rejects `body`/`text`/`content` |
| `GET` | `/v1/journal` | yes | owner's ciphertext entries |
| `POST` | `/v1/pings` | yes | requires `supporter_sharing` consent; fixed templates |
| `POST` | `/v1/threads` | yes | `ai` free; `supporter`/`buddy` need consent |
| `GET` | `/v1/threads/:id/messages` | yes | owner only; 404 otherwise |
| `POST` | `/v1/threads/:id/messages` | yes | ciphertext only, consent gated, rate limited |
| `POST` | `/v1/coach` | yes | crisis is answered deterministically at the boundary; never rate limited or sent to the coach |

## Run

```bash
npm test
npm run typecheck
node services/api/src/dev.ts
```

## What is stubbed

- `InMemoryStore` → Postgres using `db/schema.sql`.
- `InMemoryTokenStore` → signed short-lived device tokens.
- `MemoryQueue` → `pg_boss` or a `FOR UPDATE SKIP LOCKED` table.
- `StubProvider` → a real provider, called only through the gateway.
- `RateLimiter` → Redis or the edge, same interface.
