# Sponsor — Your AI Recovery Aide

> A private, on-device-first companion for people in recovery from substance use and
> behavioral addictions. It behaves like a good sponsor: it remembers your plan, notices
> when you're near a high-risk place, talks you through a craving at 2 a.m., and hands you
> to a human the moment a human is what you need.

**Status:** working reference implementation of the safety-critical core. Nothing here is clinical advice.

## The one-sentence thesis

Most recovery apps are *diaries with a streak counter*. The gap is a companion that is
**context-aware** (time, place, mood, calendar), **plan-aware** (knows your triggers and
your if-then commitments), and **escalation-aware** (knows when to stop being an app and
become a phone call to a real person).

## Docs

| Doc | What's in it |
| --- | --- |
| [01 — Product & Features](docs/01-product-and-features.md) | Thesis, personas, core loops, full feature catalog (MoSCoW), relapse-prevention science, tone guide |
| [02 — Geolocation & Safety](docs/02-geolocation-and-safety.md) | Threat model, zone taxonomy, detection pipeline, algorithms, UX flows, platform limits, anti-abuse |
| [03 — The AI Sponsor](docs/03-ai-sponsor.md) | Persona, turn pipeline, guardrail layers, tool calling, RAG corpus, memory, eval suite |
| [04 — Architecture](docs/04-architecture.md) | Monorepo layout, stack options, module responsibilities, data model, offline-first sync |
| [05 — Privacy, Security & Compliance](docs/05-privacy-security-and-compliance.md) | Data classification, encryption, legal map (HIPAA/FTC/GDPR/state/FDA/store policy), coercive-control mitigations |
| [06 — Roadmap & Metrics](docs/06-roadmap-and-metrics.md) | Phased plan, team shape, product/safety/AI metrics, risks, monetization |
| [07 — Review of the Deep Dive](docs/07-deep-dive-review.md) | Line-level review of Modules 1–3: blockers, bugs, schema and tone fixes |
| [08 — Mobile-first Implementation](docs/08-mobile-first.md) | The shipped mobile app: PWA-first rationale, safety properties, mobile-runtime fixes, limitations |

## PWA (earlier prototype)

The original Sponsor PWA (React + Vite, on-device AI, encrypted storage) lives in
[`legacy/pwa`](legacy/pwa). It was merged from
[sponsor-pwa](https://github.com/outlandisdavis-cloud/sponsor-pwa) with its full git history.

## Code

| Path | What it is |
| --- | --- |
| [`apps/mobile`](apps/mobile) | **The mobile app.** Installable, offline-first PWA: SOS, check-ins, urge surf, if-then plans, E2EE journal, on-device meeting finder, PIN/duress lock, discreet mode, panic wipe. Zero runtime dependencies |
| [`db/schema.sql`](db/schema.sql) | Postgres-correct server schema. No location history, consent table, E2EE columns |
| [`packages/location-core`](packages/location-core) | Pure geofence state machine: hysteresis, accuracy gate, dwell-once, cooldown, quiet hours, safe-zone precedence, zone lifecycle (23 tests) |
| [`packages/domain`](packages/domain) | Crisis router (clause-scoped negation, every-occurrence screening), lock-screen-safe notifications, on-device meeting finder, if-then plan engine (59 tests) |
| [`packages/e2ee`](packages/e2ee) | AES-256-GCM envelope for health content; pure-JS base64 (runs in browser, Node, and React Native); base64 output the server cannot read (15 tests) |
| [`packages/api-client`](packages/api-client) | Typed client. No coordinate fields; zone events are allowlist-serialized (14 tests) |
| [`services/llm-gateway`](services/llm-gateway) | Consent gate, PII redaction, crisis short-circuit, output guard, timeouts (16 tests) |
| [`services/api`](services/api) | Auth, rate limits, validation, coordinate rejection, durable jobs, ciphertext journal/pings/threads, traversal-safe static serving for the app (31 tests) |

```bash
npm test            # 191 tests; the runtime has zero dependencies
npm run typecheck   # strict TypeScript, including erasable-syntax-only
npm run build:mobile # emit the phone app (tsc + import map + generated service worker)
npm run dev         # build + serve app and API on http://127.0.0.1:8787/
npm run test:e2e    # 31-check headless-Chrome UI suite (Chrome + dev server running)
HOST=0.0.0.0 npm run dev:api   # reach it from a phone on your LAN
```

Open `http://127.0.0.1:8787/` in a phone-sized viewport (or on a phone), and install
it from the browser menu. After the first visit it works fully offline — SOS included.

## The 60-second tour

```
        ┌──────────────────────────────────────────────────────────┐
        │                     Sponsor (mobile app)                 │
        │                                                          │
        │  Check-in ──▶ Plan engine ──▶ AI Sponsor ──▶ Human/escalation
        │      ▲            ▲               ▲                      │
        │      │            │               │                      │
        │   Mood/sleep   Triggers/       Skills, RAG,              │
        │   journal      if-then plans   guardrails                │
        │      ▲                                                   │
        │      └──── Location engine (on-device geofences) ────────┤
        │              safe zones · caution zones · dwell · leave   │
        └──────────────────────────────────────────────────────────┘
```

## Non-negotiable principles

1. **Not a clinician.** No dosing, no detox instructions, no diagnosis. Withdrawal from
   alcohol and benzodiazepines can be fatal — the app must say so and route to medical care.
2. **Escalate early.** Suicidal ideation, overdose risk, and "I'm about to use" all have
   deterministic, pre-written flows that do not depend on an LLM improvising.
3. **Location is opt-in, coarse by default, and never leaves the device unless the user
   presses a button.** No history by default. No background sharing with a third party.
4. **No shame mechanics.** Streaks are optional and never framed as failure when broken.
   A lapse is data, not a verdict.
5. **The user owns the data.** Local-first, exportable, deletable, with a panic wipe.
6. **Assume the device may be seen by someone else.** Discreet notifications, disguised
   icon, PIN/duress PIN, and no "you were near a bar" text on the lock screen.
