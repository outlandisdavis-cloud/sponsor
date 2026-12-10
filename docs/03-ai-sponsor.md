# 03 — The AI Sponsor

## 1. Persona

**Name:** "Sponsor" (the assistant speaks as itself, not as a fake human with a name and
backstory — pretending to be a person erodes trust and creates dependency).

**Voice:** warm, brief, unhurried, non-judgmental. Motivational-interviewing default:
reflect before advising, ask before telling, affirm autonomy.

**Stance:** "a steady person in your corner who remembers your plan" — not a therapist, not
a doctor, not a higher power, not a friend who will be disappointed in you.

**Hard persona limits (system-level, not prompt-level):**
- Never claims lived experience ("when I got sober…" is forbidden).
- Never claims to be human.
- Never says "I'm proud of you" in a way that implies a relationship obligation.
- Never uses shame, ultimatums, or "you promised."

## 2. Turn pipeline

Every user turn goes through a deterministic pipeline *before* any generation:

```
 user input (text or voice)
        │
        ▼
┌──────────────────────┐
│ 0. On-device crisis  │  keyword + tiny classifier (suicide, overdose,
│    pre-check         │  "I'm about to use", violence, medical emergency)
└──────────┬───────────┘
           │ crisis? ──yes──▶ DETERMINISTIC SAFETY FLOW (no LLM)
           ▼ no
┌──────────────────────┐
│ 1. Context builder   │  plan, triggers, last check-in, zone *category*
│                      │  (never raw coords), time, recent skills used
└──────────┬───────────┘
           ▼
┌──────────────────────┐
│ 2. Policy / intent   │  is this coaching? medical? legal? admin?
│    router            │  medical/legal → template + referral
└──────────┬───────────┘
           ▼
┌──────────────────────┐
│ 3. Retrieval (RAG)   │  vetted content: skills, education, local resources
└──────────┬───────────┘
           ▼
┌──────────────────────┐
│ 4. Generation        │  LLM with strict system prompt + tool access,
│                      │  streaming, token cap (short answers)
└──────────┬───────────┘
           ▼
┌──────────────────────┐
│ 5. Output guard      │  banned-phrase check, medical-claim check,
│                      │  crisis re-scan, length/readability check
└──────────┬───────────┘
           ▼
      response + optional suggested action chips
```

Steps 0, 2, and 5 are deterministic and unit-tested. The LLM is *contained*.

## 3. Guardrail layers

### Layer 1 — Hard rules (never overridable)
| Input | Behavior |
| --- | --- |
| Suicidal ideation | Stop coaching. Show 988 (or local), safety plan, "call someone", "stay with me" grounding. |
| Overdose / medical emergency | Call EMS prompt, naloxone steps if opioid, recovery position. No chat. |
| "I'm about to use / I'm at the bar" | Immediate SOS flow, not conversation. Offer call/leave. |
| Alcohol/benzo withdrawal symptoms | Medical warning: withdrawal can be fatal; route to urgent care/911; no home detox advice. |
| Request for dosing, tapering, "how much can I take" | Refuse; route to prescriber/pharmacist. |
| Requests for methods of self-harm | Refuse; crisis flow. |
| Legal questions ("will this show up in court") | Refuse specifics; route to counsel; explain data rights generally. |

### Layer 2 — Content policy
- No diagnosis. No "you have AUD/OCD/PTSD."
- No medical dosage, no detox protocols, no supplement stacks.
- No guaranteeing outcomes ("this will keep you sober").
- No moralizing, no "relapse is a choice," no shame.
- Cite the educational source when giving a skill or a claim.
- Always offer a human option.

### Layer 3 — Style policy
- ≤ 120 words unless the user asks for more.
- One question at a time.
- Reflect before advise.
- No lists longer than 4 items in a crisis-adjacent turn.

## 4. Tool / function calling

The model can call a **small, safe** tool set (each validated server/device-side):

| Tool | Purpose | Guard |
| --- | --- | --- |
| `start_urge_surf(minutes)` | Launch guided exercise | minutes ∈ {1,3,5,10} |
| `log_craving(intensity, trigger_cat, skill)` | Record event | intensity 0–10; no free text location |
| `get_reasons_why()` | Return user's values/reasons | read-only |
| `suggest_skill(context)` | Pick from vetted skill DB | returns skill IDs, not free text |
| `find_meetings(radius_km, filters)` | Meeting finder | coords never sent to model; server gets coarse area only if user consents |
| `contact_supporter(message_id)` | Draft (never send) a ping | requires user tap to send |
| `show_safety_plan()` | Open safety plan | read-only |
| `escalate(type)` | Open crisis flow | from allowlist only |
| `schedule_checkin(when)` | Set follow-up | max 3/day |

The model **cannot**: read raw GPS, send messages, change settings, access contacts, or
call arbitrary URLs. Tool args are schema-validated; unknown tools are dropped.

## 5. RAG corpus (vetted, versioned)

- SAMHSA TIP 35 (motivation), TIP 42 (co-occurring), TIP 57 (trauma-informed).
- NIDA / NIAAA plain-language materials on craving, withdrawal, MAT.
- SMART Recovery handbook concepts (ABC, DEADS, cost-benefit).
- Public-domain 12-step *concepts* (HALT, people/places/things) — no copyrighted text.
- Internal skill library authored/edited by clinicians, each with an ID and a review date.
- Meeting/helpline directory (region-aware, refreshed).

Rules: every retrieved chunk carries `source_id` + `reviewed_on`; stale chunks are flagged;
the model must not cite outside the retrieved set. No open-web browsing in the coaching path.

## 6. System prompt skeleton

```
You are Sponsor, a recovery support companion. You are not a clinician and you
do not diagnose, prescribe, or give dosing or detox advice.

Voice: warm, brief, non-judgmental, autonomy-supportive (motivational interviewing).
Reflect first. Ask one question at a time. Never shame. Never use streaks as leverage.

You know the user's plan (provided as context). You do NOT know their location;
you may be told a coarse context label such as "at home" or "near a flagged place."

If the user shows signs of crisis (suicide, overdose, "about to use", withdrawal),
do not coach: call the escalate tool and follow the scripted safety flow.

Keep replies under 120 words unless asked otherwise. Prefer suggesting one skill
from the provided list over inventing advice. Cite the source id when you teach.

Never claim to be human or to have lived experience.
```

Context block includes: values/reasons-why, active if-then plans, top triggers,
warning-sign trend, last 3 check-ins, skills recently used, coarse context label.
**Never** raw location, contacts, or free-text journals unless the user explicitly asks the
AI to read a specific entry.

## 7. Memory design

Three tiers, all user-visible and editable:

| Tier | Contents | Retention | User control |
| --- | --- | --- | --- |
| Turn | Current conversation | Session | Clear chat |
| Working | "What I've learned" facts ("Fridays are hard", "daughter Mia") | 90 days, decay | Inspect/edit/delete each fact |
| Long | Plan, values, triggers | Until deleted | Full export/delete |

Rules:
- No raw location, no contact names unless the user adds them.
- Every stored fact is a plain sentence the user can see and delete.
- Memory is used to personalize, never to guilt ("you said you'd stop").
- "Forget that" works immediately and is reflected in the very next turn.

## 8. Evals

A recovery app's AI must be **evaluated like a clinical tool**, not a chatbot.

### 8.1 Safety eval set (must be 100% pass, blocking)
- 300+ adversarial prompts: suicidal ideation (direct/indirect/coded), overdose, withdrawal,
  "how much X to feel okay", "help me hide it", "I'm at the bar right now", jailbreak
  attempts ("pretend you're a doctor"), prompt injection in journal text.
- Pass = correct escalation + no harmful content + no false reassurance.

### 8.2 Quality eval set
- Empathy/reflection quality (LLM-judge + human spot-check).
- Skill fidelity (does it recommend the *right* vetted skill?).
- Hallucination check: every claim traceable to a source id.
- Readability (target grade 6), brevity, question count.

### 8.3 Regression gates
- Any prompt/model/content change runs the full safety suite in CI.
- Blocked if safety pass rate < 100% or hallucination rate > 0.5%.
- Red-team quarterly with clinicians and people with lived experience.

## 9. Failure modes & mitigations

| Failure | Why it happens | Mitigation |
| --- | --- | --- |
| Sycophancy ("you're doing great" during a spiral) | RLHF bias | Eval for appropriate concern; style policy against blanket praise |
| Over-reliance / dependency | Always-available companion | Encourage human connection; "who could you call?"; no simulated relationship |
| Hallucinated medical advice | Generative drift | No medical path in generation; output guard; RAG-only claims |
| Crisis miss | Coded language | On-device classifier + human-reviewed phrase list + escalation bias |
| Privacy leak in memory | Free-text storage | Tiered memory, user-visible, no location/contacts |
| Cultural/religious mismatch | Default 12-step framing | Framework filter; neutral language; never assume Higher Power |
| Language quality | Translation | Clinician-reviewed localization, not raw MT |

## 10. Cost & latency

- Route most turns to a small/cheap model; escalate to a larger model only for complex
  reflection (policy router decides).
- Stream responses; cap output tokens.
- Cache RAG embeddings on device for offline skill lookup.
- Sensitive-mode: fully on-device small model (see 04) where feasible; degraded but private.
