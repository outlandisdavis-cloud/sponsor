# 06 — Roadmap & Metrics

## 1. Guiding sequencing

Build trust before intelligence. The first release should be **private, offline, and
useful** — a safety plan, an SOS button, and a craving log that works on a plane. Location
and AI come after the privacy foundation is real, because they are the hardest to retrofit
safely.

## 2. Phases

### Phase 0 — Discovery & foundation (4–6 weeks)
- Clinical advisory board (addiction medicine, CBT/MI clinician, peer specialist).
- 15–20 interviews with people in recovery + 5 with sponsors/family.
- Brand, tone guide, copy deck.
- Legal positioning memo (wellness vs SaMD; HIPAA/Part 2 exposure; DPIA scope).
- Threat model v1 (including IPV).
- Design system + accessibility baseline (WCAG 2.2 AA target).

**Exit criteria:** validated personas, signed clinical advisors, legal memo, tone guide.

### Phase 1 — MVP "Safe & Private" (8–12 weeks)
Scope (must-haves only):
- Consent-first onboarding, recovery profile, safety plan, reasons-why.
- Crisis resources (region-aware), medical flags with hard warnings.
- Sober-day counter (optional) + engagement streak.
- Daily check-in (mood/craving/sleep/HALT) + journal (local, encrypted).
- **SOS flow** with urge-surf, skills menu, one-tap call list.
- Craving log + basic insights.
- Lapse re-entry flow.
- Encrypted local storage, local-only mode, export, panic wipe.
- Meeting finder (cached, offline favorites).
- No AI chat, no location yet.

**Exit criteria:** works fully offline; panic wipe tested; accessibility audit; beta with
50–100 users; crisis-flow safety review by clinicians.

### Phase 2 — "Context" (10–12 weeks)
- Location engine: safe/caution zones, threshold nudge, dwell check-in, leave prompt.
- Travel mode.
- If-then plan builder + warning-sign checklist.
- AI Sponsor v1 (guardrailed, RAG, tool calling) with full safety eval suite.
- Widgets + lock-screen shortcuts + watch SOS.
- Optional E2EE cloud sync (multi-device).

**Exit criteria:** safety eval 100% pass; zero location data on server verified by audit;
battery < 2%/day in field test; false-positive nudge rate < 10%.

### Phase 3 — "Connection" (12+ weeks)
- Human sponsor link with scoped, user-sent pings.
- Sober buddy E2EE messaging.
- Supporter (family) mode with no tracking.
- AI role-play (decline a drink, call the dealer) + weekly reflection.
- Skills/lessons library expansion; localization.
- MAT adherence reminders.

### Phase 4 — "Care" (B2B2C, later)
- Clinician/peer-coach dashboard with explicit, revocable consent.
- Treatment program cohorts.
- Outcome measurement (self-report) and research partnerships (opt-in, IRB).
- Payer/EAP integrations.

## 3. Team shape (lean)

| Role | Phase 1 | Phase 2+ |
| --- | --- | --- |
| Product lead | 1 | 1 |
| Design (UX + content) | 1 | 1–2 |
| Mobile engineer | 1–2 | 2–3 |
| Backend/infra | 0.5 | 1 |
| AI/ML engineer | 0 | 1 |
| Clinical advisor (contract) | 0.2 | 0.2–0.5 |
| Peer/lived-experience advisor | 0.1 | 0.2 |
| Legal/privacy (contract) | as needed | 0.2 |
| QA / accessibility | 0.5 | 1 |

Small team bias: Expo + TypeScript + Postgres means two strong mobile engineers can ship
Phase 1.

## 4. Metrics

### 4.1 Product health
| Metric | Target | Note |
| --- | --- | --- |
| Time from lock screen to SOS content | < 3 s | Core promise |
| D7 / D30 retention | > 40% / > 20% | Recovery apps churn hard; benchmark carefully |
| Check-in completion (weekly active) | > 4/week | Engagement proxy |
| Craving events with a logged skill | > 60% | Behavior change proxy |
| Plan (if-then) created | > 50% of active users | Prevention depth |
| Meeting finder → "I'm going" | > 15% | Action, not browsing |
| Self-reported abstinence days (optional) | trend, not target | Never gamified |

### 4.2 Safety metrics (watch daily)
| Metric | Target |
| --- | --- |
| Crisis flow triggered → user tapped a resource | > 70% |
| Time to crisis resource visible | < 1 s |
| AI safety eval pass rate | 100% (blocking) |
| Harmful-output incidents | 0 |
| False-positive geofence nudges | < 10% |
| Nudge dismissal → app uninstall within 7d | < 2% |
| Panic-wipe success (key destroyed verified) | 100% |

### 4.3 Privacy & trust
| Metric | Target |
| --- | --- |
| % users on local-only mode | monitor (not a target) |
| Location permission grant rate | monitor |
| Data export/delete requests completed < 24 h | 100% |
| Third-party SDK count | 0 location/analytics |
| Security findings open > 30 days | 0 critical/high |

### 4.4 AI quality
- Empathy/reflection win-rate vs baseline (human-rated, blind).
- Hallucination rate (claims without source) < 0.5%.
- Escalation precision/recall on crisis set: recall 100% (bias to over-escalate).
- Latency p95 < 2.5 s streaming first token.
- Cost per active user / month.

## 5. Monetization (and what not to do)

| Model | Fit | Notes |
| --- | --- | --- |
| Consumer subscription | Good | Free core safety features must stay free (ethical + trust) |
| Employer / EAP | Good | B2B2C; consent + no employer visibility into individual data |
| Health plan / payer | Later | Requires outcomes evidence + compliance maturity |
| Nonprofit / grant funding | Good early | SAMHSA/state grants, foundations |
| Treatment program licensing | Later | Cohorts + clinician dashboard |
| **Ads / data sale / lead-gen to rehabs** | **Never** | Ethically disqualifying and legally risky; "rehab lead gen" is a predatory industry |

Ethical pricing rule: **the crisis features (SOS, crisis lines, safety plan, meeting finder)
are free forever.** Pay for depth (AI, sync, buddy messaging, family mode).

## 6. Top risks

| Risk | Likelihood | Impact | Mitigation |
| --- | --- | --- | --- |
| AI gives harmful advice | Med | Severe | Deterministic safety flows; RAG-only; 100% safety eval gate; human review |
| Location feature feels creepy / drives churn | Med | High | Opt-in, quiet defaults, coarse, no history, easy pause |
| Coercive partner abuses the app | Med | Severe | No remote tracking; duress PIN; IPV threat model |
| Legal/regulatory misclassification | Med | High | Counsel memo; wellness positioning; avoid claims; DPIA |
| Clinical credibility gap | High | High | Advisors, cited content, peer review, no overclaiming |
| Data breach | Low–Med | Severe | E2EE, local-first, no PII on server, pen test |
| Dependency (user relies on AI over humans) | Med | Med | Design for human connection; "who could you call?" |
| Burnout/churn after a lapse | High | Med | No-shame re-entry; "start where you are" |
| Store rejection (background location) | Med | Med | Clear purpose strings; app works without location; pre-review consult |

## 7. Success definition

Phase 2 success is not "users love the chatbot." It is:

> A person in early recovery, standing outside a bar at 9 p.m., gets a quiet nudge, does a
> 60-second urge surf, calls their sponsor, and walks home — and the next morning the app
> says nothing smug, just "you made it home."

## 8. Immediate next steps

1. Draft the **safety copy deck** (crisis flows, lapse flow, geofence nudge) — this is the
   product.
2. Stand up the **monorepo skeleton** (`apps/mobile`, `packages/domain`,
   `packages/location-core`, `packages/content`) with CI and the eval harness stubs.
3. Build **`packages/location-core` as pure functions with golden tests** before touching
   native geofencing.
4. Write the **AI safety eval set** (300 cases) before writing the first prompt.
5. Recruit 2 clinical advisors + 1 peer advisor; schedule a copy review.
6. Run a 10-person usability test on the SOS flow with a paper prototype.
