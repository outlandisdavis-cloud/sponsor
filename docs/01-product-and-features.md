# 01 — Product & Features

## 1. The gap

Existing recovery apps cluster into three weak shapes:

- **Sober counters** — a number and a badge. No help in the moment.
- **Journaling/mood trackers** — retrospective, never proactive.
- **Meeting finders** — useful once, then a static directory.

None of them connect *what is happening right now* (place, time, mood, calendar) to *the
plan the person made when they were calm*. That connection — context + plan + escalation —
is the product.

## 2. Positioning

> **Sponsor is the recovery companion that knows your plan, notices your context, and gets
> you a human before the moment passes.**

Closest analogues and why they're not this:

| Analogue | What it does | What's missing |
| --- | --- | --- |
| 12-step sponsor (human) | Relationship, accountability, lived experience | Not available 3 a.m.; one person; can't see your calendar |
| Therapy apps (BetterHelp etc.) | Scheduled professional care | Async, expensive, not in-the-moment |
| Habit trackers | Streaks | No craving support, no context awareness |
| Crisis lines (988, SAMHSA) | Immediate human help | Reactive; you must already be in crisis to call |

**Sponsor sits between the habit tracker and the crisis line.** It should make the crisis
line *less necessary*, and make it *one tap* when it is.

## 3. What Sponsor is not

- Not a substitute for treatment, therapy, MAT, or a human sponsor.
- Not a medical device and makes no diagnostic or treatment claims (see 05).
- Not a surveillance tool for family, employers, courts, or probation.
- Not a social network. No feeds, no follower counts, no public streaks.
- Not a place where an LLM free-forms medical advice. Generative output is confined to
  coaching, reflection, and skill delivery over a vetted corpus.

## 4. Personas

### P1 — "Early days" Dana (primary)
- 34, 11 days sober from alcohol, outpatient program, one human sponsor, shaky confidence.
- Phone at 9 p.m. outside a work happy hour. Needs: 90-second intervention, a reason not
  to walk in, and a nudge to text her sponsor.
- Success: makes it home; logs what helped; the app learns "Thursday 6–8 p.m. near
  downtown = high risk."

### P2 — "Long-term but complacent" Marcus
- 41, 3 years off opioids, on buprenorphine, stopped going to meetings.
- Needs: subtle maintenance, warning-sign check-ins, a nudge when he drives past his old
  neighborhood, reframing "I've got this" as a risk signal (Gorski).
- Success: catches a warning-sign cluster two weeks before a lapse would have happened.

### P3 — "Behavioral addiction" Priya
- 29, compulsive gambling + disordered eating, no 12-step affiliation.
- Needs: non-12-step framing (CBT/SMART), casino/sportsbook geofences, financial-boundary
  tools, no God-language.
- Success: the app never assumes a Higher Power or a substance.

### P4 — "Supporter" (secondary, consent-gated)
- Dana's partner or sponsor. Wants to help without hovering.
- Needs: *user-initiated* pings ("I'm struggling, can you call?"), not a live location feed.
- Success: receives a check-in request and a pre-agreed script, never a tracking map.

### P5 — "Clinician / peer coach" (later, B2B2C)
- Wants aggregate adherence and alerting **with explicit, revocable, scoped consent**.

## 5. Core loops

### Loop A — Daily anchor (retention)
```
morning intention → midday check-in (mood, craving 0–10, HALT) → evening reflection
        ↑                                                              │
        └──────────── streak of *check-ins*, not of *abstinence* ───────┘
```
Streak is deliberately about **engagement with the plan**, not days clean. Days-clean can
be shown but must never be the thing that resets to zero with shame copy.

### Loop B — Craving / SOS (the moment of truth)
```
one tap → "how strong 0–10?" → scripted 90-sec urge-surf → skill menu
      → "call someone" → "leave this place" → "log it" → follow-up in 30 min
```
Target: **< 3 seconds from lock screen to calming content.**

### Loop C — Plan & prevent (the slow loop)
```
trigger log → pattern detection → if-then plans → calendar-aware risk forecast
      → pre-emptive nudge ("Thursday 6 p.m. is your risky window — want a plan?")
```

### Loop D — Context & escalation (the differentiator)
```
geofence threshold crossed → gentle on-device nudge → check-in prompt
      → if no response in N min → offer human contact (user confirms) → log outcome
```
See doc 02 for the full design.

## 6. Feature catalog

Priority: **M**ust (MVP), **S**hould (v1), **C**ould (v2), **W**on't (deliberately excluded).

### 6.1 Onboarding & safety baseline
| # | Feature | Pri | Notes |
| --- | --- | --- | --- |
| 1 | Consent-first onboarding (plain-language, granular) | M | Separate consent for location, notifications, cloud sync, AI |
| 2 | Recovery profile (substances/behaviors, duration, treatment, MAT) | M | Never required to use the app |
| 3 | Safety plan (warning signs, coping, people, places, reasons to live/stop) | M | Stanley–Brown-style, editable, offline |
| 4 | Crisis contacts + local lines (988, SAMHSA 1-800-662-4357, local) | M | Region-aware |
| 5 | Medical flags (withdrawal risk, allergies, naloxone at home) | M | Drives hard safety copy |
| 6 | Support network (human sponsor, buddies, family) with scoped invites | M | Consent on both sides |
| 7 | Values & reasons-why ("my daughter", "my job", "my health") | M | Used in urge scripts and lock screen |
| 8 | Baseline recovery-capital self-assessment | S | Emphasize it's not a score/judgment |

### 6.2 Daily use
| # | Feature | Pri | Notes |
| --- | --- | --- | --- |
| 9 | Sober-day counter (optional, non-shaming) | M | Hideable; no "you failed" copy |
| 10 | Morning intention + evening reflection | M | 30 seconds max |
| 11 | Mood / craving / sleep / HALT check-in | M | 1-tap scales, offline |
| 12 | Journal with prompts + voice notes | S | Encrypted; on-device transcription option |
| 13 | Gratitude / wins log | S | Feeds AI memory positively |
| 14 | Widgets + lock-screen actions (SOS, check-in) | S | Critical for time-to-help |
| 15 | Wearable quick-SOS + haptics breathing | C | Watch complication = one tap |
| 16 | Offline mode for everything core | M | Rehab/travel often has bad signal |

### 6.3 Craving & in-the-moment
| # | Feature | Pri | Notes |
| --- | --- | --- | --- |
| 17 | **SOS / Panic button** | M | Lock screen, widget, watch, Siri/Assistant |
| 18 | Urge-surf timer (guided 90s–10min) | M | Audio + haptics, no reading required |
| 19 | Skill menu (HALT, DEADS, box breathing, 5-4-3-2-1, cold water, walk) | M | One tap each |
| 20 | "Play the tape forward" guided exercise | S | Personalized with user's reasons-why |
| 21 | "Call someone" (sponsor, buddy, warmline, 988) | M | One tap, no searching |
| 22 | Craving log (intensity, trigger, place-category, skill used, outcome) | M | Feeds pattern engine; place is coarse |
| 23 | Post-craving follow-up (30 min later: "how did it go?") | S | Builds self-efficacy data |
| 24 | Naloxone / overdose guidance (if opioid flag) | M | Plain, calm, step-by-step; call EMS |
| 25 | "I already used / lapsed" compassionate flow | M | See §7 lapse handling |

### 6.4 Relapse-prevention engine
| # | Feature | Pri | Notes |
| --- | --- | --- | --- |
| 26 | Trigger library + tagging | M | Person/place/emotion/time/situation |
| 27 | High-risk calendar (events, paydays, anniversaries, travel) | S | Manual + calendar import |
| 28 | If-then plan builder (implementation intentions) | S | "If X happens, I will Y" |
| 29 | Warning-sign checklist (Gorski-style) with trend tracking | S | Weekly, 20 seconds |
| 30 | Pattern insights ("cravings spike Fri 5–8 p.m., after conflict") | S | On-device stats; plain language |
| 31 | Lapse vs relapse framing + Abstinence Violation Effect counter | M | The most important copy in the app |
| 32 | Re-entry plan after a lapse (24h, 72h, 1 week) | M | No gatekeeping, no streak shame |
| 33 | "Reasons-why" card, always one swipe away | M | Pulled into SOS and geofence nudges |
| 34 | Sleep / isolation / conflict risk signals | C | Passive where possible, consented |

### 6.5 Location & context (see doc 02)
| # | Feature | Pri | Notes |
| --- | --- | --- | --- |
| 35 | User-defined safe zones (home, meeting, gym, work) | M | On-device matching |
| 36 | User-defined caution zones (old bar, dealer's block, casino, ex's street) | M | Coarse radius; can be a single pin |
| 37 | Threshold nudge ("you're near a place you flagged") | M | Discreet text; opt-in |
| 38 | Dwell check-in (lingering > N min in caution zone) | S | Gentle, not alarmist |
| 39 | Leave-now prompt + "call while you walk" | S | Escalating but calm |
| 40 | Travel mode (temporary zones, meeting finder in new city) | S | Disables home-zone assumptions |
| 41 | Meeting finder (AA/NA/SMART/CR/Refuge) near me | M | Offline cache of saved meetings |
| 42 | Coarse context in check-ins ("at work", "transit") | S | Never raw coordinates in text |
| 43 | Community-suggested risky areas | W | Too stigmatizing / inaccurate; skip |
| 44 | Live location sharing with sponsor | W | Stalkerware risk; only momentary, user-initiated pings |
| 45 | Location history / map of where you've been | W | Default off; we do not store a track |

### 6.6 Social & accountability
| # | Feature | Pri | Notes |
| --- | --- | --- | --- |
| 46 | Human sponsor link (invite, scoped, revocable) | M | Sponsor sees only what's shared |
| 47 | "Struggling — can you call?" ping | M | One tap, pre-written, no location |
| 48 | Sober buddy / peer pair | S | E2EE messaging |
| 49 | Meeting buddy coordination | C | "Going to 7pm, anyone?" |
| 50 | Check-in accountability nudge (opt-in, 1/day) | S | Never guilt-based |
| 51 | Supporter mode (family) with hard limits | C | No tracking; only user-sent pings |
| 52 | Group/cohort mode for treatment programs | C | Consent + clinician dashboard, B2B |

### 6.7 Learning & growth
| # | Feature | Pri | Notes |
| --- | --- | --- | --- |
| 53 | Skills library (CBT, DBT, MI, 12-step, SMART) | S | Non-denominational; filter by framework |
| 54 | "Why cravings happen" micro-lessons | S | 60-second reads, cited |
| 55 | PAWS / post-acute withdrawal explainer | S | Normalizes the 3–18 month slump |
| 56 | Medication (MAT) adherence reminders | S | No dosing advice; just reminders |
| 57 | Family/friend "how to help" content | C | Separate audience |
| 58 | Milestones (30/60/90 days, holidays survived) | C | Opt-in; no public sharing |

### 6.8 AI Sponsor specifics (see doc 03)
| # | Feature | Pri | Notes |
| --- | --- | --- | --- |
| 59 | Conversational companion with memory | S | Guardrailed; sees plan, not raw GPS |
| 60 | Proactive check-in ("you logged a hard day yesterday") | S | Rate-limited, dismissible |
| 61 | Reflection & pattern summarizer | C | "What I've noticed" weekly recap |
| 62 | Role-play (declining a drink, calling dealer) | C | High-value rehearsal tool |
| 63 | Crisis classifier → deterministic flow | M | Runs before any generation |

## 7. Relapse-prevention science we actually encode

The app should be **traceable to evidence**, not vibes. Map features to models:

### 7.1 Marlatt & Gordon (relapse prevention)
- **High-risk situations** → trigger library, calendar risk forecast, geofences.
- **Coping responses** → skill menu, urge surfing, rehearsal.
- **Self-efficacy** → post-craving follow-ups ("you rode it out — that's evidence").
- **Lapse vs relapse** and the **Abstinence Violation Effect** → the single most important
  copy rule: *one drink is a data point, not a collapse*. Explicitly script this.
- **Balanced lifestyle** → sleep/mood/isolation check-ins.

### 7.2 Gorski / CENAPS
- **Post-acute withdrawal** education.
- **Warning-sign checklist** with trend, not a one-off quiz.
- **Relapse process is gradual** → surface *clusters* of warning signs, not single events.

### 7.3 CBT / DBT skills
- HALT, DEADS (Delay, Escape, Avoid, Distract, Substitute), ABC (Activating event →
  Beliefs → Consequences), cost-benefit analysis, opposite action, distress tolerance
  (TIPP, 5-4-3-2-1), radical acceptance.

### 7.4 Motivational interviewing
- OARS (open questions, affirmations, reflections, summaries). The AI's default voice is
  **autonomy-supportive**, not directive. "What would make tonight 5% easier?" beats
  "You should go home."

### 7.5 Implementation intentions
- Gollwitzer's if-then format. "If I walk past O'Malley's after work, then I will call
  Dana before I reach the door." These are what the geofence nudge *reminds you of*.

### 7.6 Contingency management
- Where appropriate, small, non-monetary reinforcement for plan adherence (not for
  "being clean"), designed with clinical input. Avoid gambling-adjacent reward mechanics
  for gambling-disorder users.

## 8. Tone & copy guide

| Do | Don't |
| --- | --- |
| "That urge passed. You stayed with it." | "You survived 1 craving! +10 points!" |
| "A lapse is information about your plan." | "You broke your streak." |
| "Want to call someone?" | "You should call your sponsor." |
| "You're near a place you flagged." | "WARNING: HIGH RISK BAR DETECTED." |
| "You get to decide." | "Do this now." |
| Neutral, warm, brief | Clinical, preachy, or cheerleading |

Copy rules:
- Never mention the substance/behavior in a notification body (lock-screen safety).
- No emoji in crisis flows. No exclamation marks in safety copy.
- Reading level: ~6th grade. Localize, not just translate.
- Always offer an exit: "not now" is a valid answer everywhere.
