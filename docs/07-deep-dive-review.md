# 07 — Review of the Deep Dive (Modules 1–3)

Reviewed: `GeofenceMap.tsx`, `geolocationService.ts`, `sponsorService.ts`,
`ChatScreen.tsx`, and the three SQL schemas.

**Verdict:** solid prototype architecture, but it contradicts the privacy model in docs
02/05 in one fundamental way (the server tracks location and holds plaintext chat), and it
contains several bugs that would produce wrong safety behavior in production. The frontend
shapes and the module boundaries are worth keeping. The backend needs rework before it can
handle a real user.

Nothing here is a style nit — each item below changes behavior.

---

## 1. P0 — Safety & privacy blockers

### P0-1. The server tracks location. This breaks the core promise.
`processLocationUpdate()` receives raw lat/lng, writes `location_history`, and
`storeLocationHistory()` persists a movement track. `suggestConnectionOpportunities()` then
reads the latest coordinates to find meetings.

That is a server-side location history in a recovery app. It can be subpoenaed, breached, or
read by an engineer. It also means "local-only mode" is a lie.

**Fix:** move matching on-device (`packages/location-core`). The server should receive, at
most, a coarse area **only when the user taps "find meetings"**, and never a track. Delete
the `location_history` table. See `db/schema.sql`.

### P0-2. Crisis reply is generated but never stored.
```ts
if (analysis.sentiment === 'crisis') {
  return this.generateCrisisResponse(userId, context);   // returns before storeMessage
}
```
The user sees the crisis text, but the conversation history has no sponsor turn. Reopening
the chat shows the user's cry for help with no reply — which reads as being ignored.

**Fix:** store the sponsor message before returning, and tag it `sentiment='crisis'`.

### P0-3. Crisis detection is a keyword list and misses most real language.
`crisisKeywords` matches `"kill myself"`, `"suicidal"`, `"want to die"`. It misses:

- "I don't want to be here anymore"
- "everyone would be better off without me"
- "I've got a plan and I'm not scared anymore"
- "this is goodbye"
- "I relapsed and I don't want to wake up"
- any language other than English
- deliberate misspellings used to avoid detection

It also has no negation handling, so "I'm **not** suicidal" still escalates (acceptable
direction, but it produces false alarms that erode trust).

**Fix:** three-tier screen — (1) on-device phrase/regex list with negation, (2) small
classifier, (3) always escalate on ambiguity. Crisis routing must be deterministic and
audited; the LLM must never be the detector. See `packages/domain/src/crisis.ts`.

### P0-4. Push notifications leak the zone name to the lock screen.
```ts
title: '⚠️ High-Risk Area Detected',
message: `You've entered "${geofence.name}". ...`
```
If a zone is named "crack house" or "the bar on 5th", that text is visible to anyone holding
the phone. For a user with a coercive partner, that is a safety incident.

**Fix:** notification body must never contain the zone label, the substance, or the word
"risk". Use "Heads up — want to check in?" and put detail behind the app PIN.

### P0-5. `location_history` is unbounded and unencrypted, and uses a column that doesn't exist.
`storeLocationHistory()` does `SELECT store_location_history FROM users`, but the `users`
schema has no such column. In Postgres this throws on every location update; the `.catch`
swallows it. So the privacy control silently does nothing, and if the column were added, the
track would be retained forever.

**Fix:** no location history by default. If a v3 opt-in track is ever built, it must be
encrypted, time-boxed, and user-visible.

### P0-6. Every health message goes to a third-party LLM with no consent, redaction, or DPA.
`new OpenAI(...)` + `gpt-4-turbo` sends the user's message, mood, triggers, and support
network names to OpenAI. There is:
- no consent gate before the call,
- no redaction of names/places,
- no data processing agreement / BAA,
- no EU data residency option,
- no on-device fallback.

A journal entry naming a person is PHI-adjacent and leaves the device.

**Fix:** route through `services/llm-gateway` with consent check, redaction, provider
abstraction, and no body logging.

---

## 2. P1 — Correctness bugs

| # | Location | Bug | Fix |
|---|---|---|---|
| 1 | `sponsorService.generateSponsorResponse` | The just-stored user message is in `history` **and** appended again → the model sees the user's message twice. | Store first, then build history **excluding** the current message, or append only once. |
| 2 | `sponsorService.buildConversationContext` | `daysClean` is computed from `users.created_at` (account age), not sobriety date. | Use `recovery_profile.start_date`; if absent, say "unknown" — never guess. |
| 3 | `analyzeMessage` | `"i want"` is a craving keyword → "I want to be better" and "I want to call my mom" are tagged `relapse_risk`. | Remove bare "I want"; require a substance/urgency token or use the classifier. |
| 4 | `geolocationService.wasUserInGeofence` | Checks whether an *alert* exists in the last 5 min, not whether the user is inside. Re-alerts every 5 min while dwelling and mis-fires on quick exit/re-entry. | Keep per-zone state (`inside`, `enteredAt`, `lastNudgeAt`) — see `location-core`. |
| 5 | `checkProlongedStay` | `durationMinutes > 15 && < 16` only fires if a fix lands in that one-minute window. A gap in fixes means it never fires. | `>= threshold && !dwellNudgedThisVisit`, plus a scheduled fallback. |
| 6 | `processLocationUpdate` | N+1 queries: one `wasUserInGeofence` per geofence per fix, every 60 s. At 10k users this is millions of queries/hour. | In-memory state machine; no DB read on the hot path. |
| 7 | `RelapsePrevention.analyzeCraving` | Writes `top_triggers` / `problem_categories` to `users` — neither column exists. | Store insights in their own table or derive on read. |
| 8 | `getUserInsights` | `ARRAY_AGG(DISTINCT UNNEST(tags))` is invalid in Postgres (`aggregate function calls cannot contain set-returning function calls`). | `SELECT array_agg(DISTINCT t) FROM sponsor_messages, unnest(tags) t WHERE ...` |
| 9 | `monitorCraving` | `setTimeout` in a request handler — lost on restart, broken on serverless, no persistence. | Durable job queue (`pg_boss` / BullMQ). |
| 10 | `getNearbyResources` | `recovery_resources` table is referenced but never defined; `meeting_attendance` too. | Define them, or use PostGIS `ST_DWithin` on `recovery_meetings`. |
| 11 | `suggestConnectionOpportunities` | Same undefined `recovery_meetings` columns (`st_distance(location, st_point(...))`) — `location` doesn't exist. | Use `geography(Point,4326)` + GiST index. |
| 12 | `GeofenceMap.handleAddHighRiskZone` | Drops the new zone at the user's **current** position — i.e. the user is already inside the zone they're flagging. Also no name, no confirm. | "Add the place I'm at" should be a deliberate two-step with naming and a warning that they're inside it now. |
| 13 | `GeofenceMap.handleGeofencePress` | Defined outside the component, so it cannot read `geofences`/`setGeofences`; delete is a TODO. | Move inside the component and wire the mutation. |
| 14 | `startBackgroundTracking` | `Accuracy.High` + `timeInterval: 60000` + `distanceInterval: 100` drains battery and violates the <2%/day budget. `foreground: true` is not a valid Expo option. `TaskManager.defineTask` is never registered. | Region monitoring / significant-change; register the task at module scope. |
| 15 | `GeofenceMap` | Calls `requestBackgroundPermissionsAsync()` immediately at init without explaining why. Store review and users both punish this. | Request background only after the user enables a zone and sees an explainer. |
| 16 | `processMessage` catch | Returns a fallback string but doesn't persist it. | Persist an `error` turn or mark the turn failed. |
| 17 | `class RelapsePrevention Service` / `getRelapsePrevention Plan` | Syntax errors (space in identifier) in the pasted file. | Fix the names; add `tsc --noEmit` to CI. |

---

## 3. Schema review

### 3.1 It is MySQL DDL wearing a Postgres costume
- `SPATIAL INDEX idx_location (...)` and inline `INDEX idx_user_time (...)` are MySQL
  syntax. Postgres rejects them.
- `ENUM(...)` works in Postgres only after `CREATE TYPE`; inline enums are MySQL.
- `TIMESTAMP DEFAULT CURRENT_TIMESTAMP` is fine.
- `UUID` needs `gen_random_uuid()` (pgcrypto/pg 13+).

### 3.2 Sensitive fields with no protection
`users.email`, `users.username`, `relapse_records.amount_used`, `craving_logs.notes`,
`relapse_records.consequences` — all plaintext. `amount_used` in particular can be
incriminating and should not be collected at all.

### 3.3 Missing tables the code already assumes
`support_contacts`, `sponsor_messages`, `user_journal`, `recovery_resources`,
`recovery_meetings`, `meeting_attendance`, `scheduled_check_ins`, `consent`, `devices`.

### 3.4 Design problems
- `craving_logs.outcome` mixes a craving with a relapse. A craving that ends in use is a
  *relapse record* with a linked craving, not one row.
- `relapse_prevention_plans.coping_strategies UUID[]` has no referential integrity.
- `daily_check_ins.overall_mood` includes `'crisis'` — that conflates a mood with a risk
  state. Risk belongs in its own field.
- `users.recovery_type` is a single enum; co-occurring disorders are the norm.
- No `consent` table, so no way to prove what the user agreed to.

A corrected Postgres schema is in [`db/schema.sql`](../db/schema.sql).

---

## 4. Clinical & tone issues

| Issue | Where | Why it matters | Fix |
|---|---|---|---|
| “I'm proud of you” | `triggerSafeZoneNotification` | Implies a relationship obligation and can feel patronizing; the AI is not a person. | “You're somewhere safe. That counts.” |
| “Great choice! You're making healthy decisions.” | same | Praise for arriving somewhere is hollow and can read as surveillance. | Stay neutral; no reward for location. |
| “Your Sponsor noticed you might need extra support” | `checkFollowUpActions` | Implies the app is watching. | “Want to talk about what came up?” |
| “Your Sponsor is here” push | `initiateEmergencyConversation` | Creepy and implies presence. | “Want to check in?” |
| Emoji in safety copy (`⚠️`, `🆘`, `✨`) | everywhere | Undermines calm tone; emoji render differently across devices; not accessible. | Plain text in safety flows. |
| “trained in 12-step principles” | system prompt | Assumes a framework; excludes SMART, secular, MAT users. | Framework-neutral; load the user's preference. |
| “human-like” | system prompt | Invites the model to pretend to be human, which the docs ban. | “Warm and natural, but never claim to be human.” |
| Hardcoded 988 / IASP URL | crisis response | Wrong outside the US. | Region-aware resource registry. |
| `full_relapse` as a data value | schema | Clinical/judgmental; becomes UI copy. | `lapse` with `severity` or just `use_event`. |

---

## 5. What I kept and rebuilt

Three pieces are now runnable in the repo:

1. **`packages/location-core`** — a pure, tested state machine replacing
   `wasUserInGeofence` / `checkProlongedStay`. Hysteresis, accuracy gate, dwell-once,
   cooldown, daily cap, quiet hours, safe-zone precedence, pause/SOS.
2. **`packages/domain/src/crisis.ts`** — deterministic crisis router with negation handling
   and region-aware resources; meant to be tier 0 before any model.
3. **`db/schema.sql`** — Postgres-correct, no location history, consent table, separate
   lapse records, encrypted-field annotations.
4. **`services/llm-gateway`** — consent → redaction → crisis short-circuit → provider →
   output guard → usage-only logging. The provider never sees PII and never sees a crisis.
5. **`services/api`** — auth, token-bucket limits (crisis exempt), schema validation,
   coordinate rejection, and a durable job queue replacing `setTimeout`.
6. **`packages/domain` additions** — `notifications.ts` (lock-screen copy guard),
   `meetings.ts` (on-device finder), `plan.ts` (if-then plan validation and matching).
7. **`packages/e2ee`** — AES-256-GCM envelope; the server stores base64 it cannot read.
   Tamper and wrong-key attempts fail closed.
8. **`packages/api-client`** — typed client whose zone-event input has no coordinates and
   whose serializer allowlists fields, so a runtime misuse still cannot leak a location.
9. **`services/api` ciphertext surface** — journal, pings, and supporter threads reject
   plaintext keys and non-base64 bodies; threads are consent-gated and owner-only.

Run the tests:

```bash
npm test          # 125 tests
npm run typecheck # strict, erasableSyntaxOnly
```

---

## 6. Remediation order

### Week 1 — stop the bleeding
1. Delete `location_history` and the server-side matching path.
2. Fix the crisis return-before-store bug.
3. Replace the keyword crisis screen with `packages/domain/src/crisis.ts` + a classifier.
4. Strip zone names and substance words from all notifications.
5. Add auth middleware, per-user rate limits, and zod validation on every handler.
6. Put the LLM behind a gateway with consent + redaction + no body logging.

### Weeks 2–4 — correctness
7. Adopt `packages/location-core` on device; remove `processLocationUpdate`.
8. Fix the duplicate user turn and the account-age `daysClean`.
9. Replace `setTimeout` with a durable queue.
10. Add `tsc --noEmit`, ESLint, and the P1 regression tests to CI.
11. Write the crisis-flow test suite (100+ cases) and make it blocking.

### Weeks 5–8 — trust
12. E2EE for messages and journal; SQLCipher on device.
13. Consent registry + granular toggles.
14. Accessibility pass on SOS and chat (WCAG 2.2 AA).
15. Clinical review of every string in the crisis and lapse flows.

---

## 7. Scorecard

| Area | Grade | Note |
|---|---|---|
| Module boundaries | B+ | Clear separation, good naming |
| Frontend structure | B | Sound RN patterns, needs permissions UX and cleanup |
| Backend correctness | D | Several silent-failure bugs |
| Privacy architecture | F | Server-side location + plaintext health data |
| Crisis safety | D | Keyword-only, unstored reply, US-only |
| Data model | C− | MySQL/Postgres mix, missing tables, sensitive plaintext |
| Tone/clinical | C | Several violations of the guide in doc 01 |
| Test coverage | F | None |

The prototype proves the shape. The next commit should make the shape *safe*.
