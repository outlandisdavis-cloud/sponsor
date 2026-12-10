# 04 — Architecture

## 1. Shape

Local-first mobile app, thin sync backend, ai gateway that never sees raw health data in
plaintext, and a location engine that never leaves the device.

```
┌────────────────────────────────────────────────────────────────────┐
│ apps/mobile (Expo RN or native)                                    │
│                                                                    │
│  ui/            screens, design system, accessibility              │
│  features/      onboarding, checkin, sos, plan, journal, meetings  │
│  domain/        pure logic: streaks, risk score, if-then engine    │
│  ai/            prompt builder, tool router, guardrail client      │
│  location/      geofence engine, policy gate, dwell, cooldowns     │
│  data/          SQLite (SQLCipher), repositories, migrations       │
│  sync/          op-log, conflict resolution, E2EE envelopes        │
│  platform/      notifications, keychain, activity, wearables       │
└───────────────┬───────────────────────────────┬────────────────────┘
                │ HTTPS (E2EE payloads)         │ HTTPS (redacted prompt)
                ▼                               ▼
┌───────────────────────────┐     ┌──────────────────────────────────┐
│ services/api              │     │ services/llm-gateway             │
│ auth, sync blobs, push,   │     │ redaction, provider abstraction, │
│ meeting directory,        │     │ safety pre/post filters, budgets │
│ consent registry          │     │ (never logs prompt bodies)       │
└───────────┬───────────────┘     └──────────────┬───────────────────┘
            ▼                                    ▼
   Postgres (no plaintext        Model providers (cloud) or
   health content; ids +         on-device small model
   ciphertext blobs)
```

## 2. Monorepo layout

```
sponsor/
├── apps/
│   ├── mobile/                 # Expo React Native (iOS + Android) — primary
│   ├── watch/                  # watchOS / Wear OS companion (SOS, haptics)
│   └── admin/                  # clinician/supporter console (later, B2B)
├── packages/
│   ├── domain/                 # pure TS: risk model, streak policy, if-then engine
│   ├── content/                # skills, lessons, copy, localization (source of truth)
│   ├── ai-contracts/           # tool schemas, prompt templates, eval fixtures
│   ├── location-core/          # zone math, hysteresis, dwell — platform-agnostic
│   ├── crypto/                 # planned X25519 sealed box (current: packages/e2ee symmetric envelope)
│   ├── e2ee/                   # AES-256-GCM envelope for journal/messages (built)
│   ├── api-client/             # typed, coordinate-free client for services/api (built)
│   ├── ui/                     # design system (tokens, components)
│   └── config/                 # eslint, ts, ci, env schemas (zod)
├── services/
│   ├── api/                    # Hono/Fastify on Node or Go
│   ├── llm-gateway/            # provider proxy + guardrails
│   ├── push/                   # APNs/FCM dispatcher
│   └── meetings/               # directory ingest + geo query (coarse)
├── infra/
│   ├── terraform/              # or bicep/pulumi
│   └── docker/
├── docs/                       # this blueprint
└── .github/workflows/          # ci: typecheck, test, eval gate, dependency allowlist
```

Why monorepo: the **domain and content packages must be shared** between mobile, watch, and
the eval suite; duplicating recovery logic is how apps drift into inconsistency.

## 3. Stack options

| Layer | Recommendation | Alternatives | Why |
| --- | --- | --- | --- |
| Mobile | **Expo + React Native + TypeScript** | Flutter, native Swift/Kotlin | Fast, one team, good geolocation/notification libs; Expo config plugins for region monitoring |
| Local DB | **SQLite + SQLCipher (op-sqlite / drizzle)** | WatermelonDB, Realm | Encryption at rest, migrations, offline |
| State | Zustand + React Query (for sync) | Redux Toolkit | Small surface, testable |
| Crypto | libsodium (react-native-libsodium) + Expo SecureStore/Keychain | WebCrypto (limited on RN) | Audited primitives |
| Backend | **Node (Hono) + Postgres** | Go, Supabase, Cloudflare Workers + D1 | Simple, typed, cheap; Postgres for blobs |
| Auth | Anonymous device identity → optional email/passkey | Supabase Auth, Clerk | Recovery users may not want an email tied to identity |
| AI | llm-gateway → cloud model + on-device fallback | Fully on-device (Gemma/Phi) | Privacy/cost/latency tradeoff |
| Push | APNs + FCM via a thin dispatcher | OneSignal (avoid: data) | Keep metadata minimal |
| Maps | MapKit / Google Maps SDK, or Mapbox | — | Only for meeting finder + pin-drop, not tracking |
| Observability | Self-hosted Sentry + OpenTelemetry, scrubbed | — | No PII in traces |
| CI/CD | GitHub Actions + EAS Build/Submit | — | Eval gate on AI changes |

**Constraint:** every dependency must pass an allowlist review for network/location/analytics
behavior (see 05, §7).

## 4. Module responsibilities

### `packages/domain` (pure, heavily tested)
- `streakPolicy`: engagement streak vs sober-day counter; no-shame state transitions.
- `riskScore`: combine warning-sign trend, craving frequency, calendar, mood (explainable).
- `ifThen`: parse/validate "If X then Y" plans; trigger matching against check-in tags.
- `lapseFlow`: state machine for post-lapse re-entry (24h/72h/1w milestones).
- `safetyPlan`: schema + validation (Stanley–Brown).

### `packages/location-core` (pure)
- `zoneMath`: distance, hysteresis, overlap precedence.
- `dwell`: stationary detection inputs → dwell decision.
- `policyGate`: pure function `(state, zones, settings, now) → Action[]`.
- Golden tests with recorded fix sequences (drift, flapping, bus ride, multi-zone).

### `apps/mobile/location`
- Thin platform adapters: iOS `CLLocationManager` region monitoring, Android `GeofencingClient`.
- Scheduler for significant-change fallback and risky-window polling.
- All decisions delegated to `location-core`.

### `services/llm-gateway`
- Provider abstraction (swap models without app release).
- Input redaction (strip names/places the user hasn't consented to send).
- Safety pre-filter (mirror of on-device, belt-and-suspenders).
- Prompt/response logging **off** by default; opt-in debug with user consent.
- Budget + rate limits per device.

### `packages/ai-contracts`
- JSON schemas for tools.
- Prompt templates with version ids.
- Eval fixtures (safety + quality) run in CI.

## 5. Data model (local SQLite, mirrored as E2EE blobs server-side)

```
user(id, created_at, locale, framework_pref, anon_handle)
recovery_profile(user_id, substances_json, start_date, treatment_json, mat_json, flags_json)
value(id, user_id, label, weight)
safety_plan(user_id, warning_signs_json, coping_json, people_json, places_json, reasons_json, updated_at)
contact(id, user_id, role, display_name, channel, consent_state)
zone(id, user_id, kind, label, lat_e, lng_e, radius_m, created_at, expires_at, enabled)
   -- lat_e/lng_e are encrypted at rest; never synced in plaintext
checkin(id, user_id, ts, mood, craving, sleep, halt_json, context_label)
craving_event(id, user_id, ts, intensity, trigger_tags, zone_kind, skill_ids, outcome)
lapse_event(id, user_id, ts, substance, context, plan_of_action)
warning_sign(id, user_id, ts, items_json, trend_score)
plan_if_then(id, user_id, if_text, then_text, tags, active)
trigger(id, user_id, kind, label, weight)
skill(id, source_id, framework, title, body, duration_s, reviewed_on)
journal(id, user_id, ts, body_e, mood_tag, shared_with_ai)
message(id, thread_id, sender, body_e, ts, e2ee)
zone_event(id, user_id, ts, zone_id, type, responded, action_taken)  -- no coords
consent(id, user_id, scope, granted_at, revoked_at, version)
audit(id, user_id, ts, actor, action, meta_json)
```

Design notes:
- **`zone_event` stores no coordinates** — only "zone X, enter, nudge shown, responded".
- `lat_e/lng_e` are encrypted with a device key; server sync holds ciphertext only.
- Timestamps are coarsened on sync (e.g. to the hour) to reduce inference risk.
- `consent` is append-only; every share checks a live consent row.

## 6. Sync design

- **Op-log CRDT-ish**: each device writes append-only ops (`checkin.add`, `zone.upsert`);
  server stores encrypted ops; clients merge by `(device_id, seq)`.
- Conflict policy: last-writer-wins for profile/settings; union for logs; explicit prompt for
  destructive conflicts (rare).
- **E2EE**: content encrypted on device; server stores `{id, device_id, seq, ciphertext}`.
  Server-visible metadata minimized (no content type in plaintext if avoidable).
- **Local-only mode**: sync off entirely; app is fully functional.
- **Panic wipe**: deletes local DB key + queues remote ciphertext deletion; server cannot
  decrypt even if deletion lags.

## 7. Offline-first

Everything except AI chat and meeting search works offline:
- Skills, safety plan, reasons-why, urge-surf audio, journal, check-ins, zone engine.
- AI: cached skill retrieval + on-device small model for basic reflection; queue cloud
  requests when connectivity returns (user-controlled).
- Meeting finder: cached saved meetings + last-known area results.

## 8. Event taxonomy (for product analytics that respect privacy)

Allowed (coarse, on-device aggregation, opt-in):
`checkin.completed`, `sos.opened`, `urge_surf.completed`, `zone_nudge.shown`,
`zone_nudge.responded`, `meeting.viewed`, `plan.created`, `lapse.logged`.

Forbidden:
raw coordinates, zone labels, journal text, contact names, message content, precise
timestamps in analytics, advertising identifiers.

Analytics are aggregated on-device and uploaded as counts only; no session replay.
