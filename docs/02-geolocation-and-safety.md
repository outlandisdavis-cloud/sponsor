# 02 — Geolocation & Safety Subsystem

> Location is the most powerful signal Sponsor has and the most dangerous one to get wrong.
> This document is deliberately paranoid.

## 1. Why location is both the best and worst idea

**Best:** high-risk situations are usually *places* (Marlatt). The phone already knows you
are 200 m from the bar where you used to drink. A well-timed nudge, before the door, is
worth more than a week of journaling.

**Worst:** location data in a recovery app can
- reveal attendance at AA/NA or a clinic (employment, custody, immigration risk),
- be subpoenaed (probation, divorce, criminal defense),
- be weaponized by a coercive partner (stalkerware),
- be sold or leaked (ad-tech SDKs, breach),
- and be *wrong* (GPS drift says "at the bar" when you're at the pharmacy next door),
  which in a shame-sensitive context can do real harm.

**Design consequence:** the feature is opt-in, on-device, history-free by default, coarse,
and never shared without a fresh, explicit, momentary action by the user.

## 2. Threat model

| Adversary | Goal | Mitigation |
| --- | --- | --- |
| Ad/analytics SDK bundled in a library | Collect location/MAC/IDFA | No third-party SDKs with location; dependency allowlist + CI check; store data-safety declarations |
| Coercive partner / family | Track the user via "supporter mode" | No remote location view, ever; supporter gets user-sent pings only; duress PIN; disguised icon |
| Employer / school | See treatment or meeting attendance | Local-only mode; no server-side location; E2EE sync; panic wipe |
| Subpoena / legal discovery | Obtain location history | No history stored; zero-knowledge sync; CPU; local-only option; counsel-reviewed policy |
| Data breach | Mass location exposure | Encryption at rest (SQLCipher) + app-level key in Secure Enclave/Keystore; no raw coords on server |
| Curious shoulder-surfer | See that the user is in recovery | Discreet notifications, generic app name/icon option, no "recovery" words on lock screen |
| The user's own shame | Avoid app after a lapse | Non-punitive re-entry; no red badges; "start where you are" |

## 3. Design principles

1. **On-device matching.** Geofences live in the OS + local DB. The server never learns
   where the user is.
2. **No history by default.** We store *events we decided together to store* (e.g. "dwell
   check-in shown"), not a GPS track. A raw track is a v3 opt-in with its own consent.
3. **Coarse by default.** Zones are circles with generous radii (150–500 m) and hysteresis.
   The nudge says "near a place you flagged," never a street address.
4. **Fresh consent for every share.** Sending "I'm near X" to a sponsor requires a tap at
   that moment; consent is not a standing setting.
5. **Silence is a feature.** The default is *quiet*. Max 1 location nudge per zone per
   day, 3 per day total.
6. **The user defines risk.** We do not scrape "dangerous neighborhoods" (stigmatizing,
   biased). The user flags places; we can *suggest* from their own trigger log.

## 4. Zone taxonomy

| Type | Example | Radius | Behavior |
| --- | --- | --- | --- |
| `safe` | home, meeting hall, gym, sponsor's house | 100–300 m | Optional "you're in a safe place" affirmation; suppress risk nudges |
| `caution` | old bar, liquor store on route, dealer's block, casino, ex's street | 150–500 m | Threshold nudge (opt-in), dwell check-in, leave prompt |
| `transit` | commute corridor | n/a | Used only for dwell logic, not alerts |
| `temporary` | travel destination | 200–800 m | Created in travel mode, auto-expires |
| `event` | wedding, concert, conference | venue radius | Time-boxed caution; elevated check-in cadence |

Zones are stored locally, named by the user ("the corner by the old apartment" — not an
address), and can be **pinned without a map** ("drop a pin while I'm here") to avoid the
user having to find a location on a map that might feel exposing.

## 5. Detection pipeline (on-device)

```
OS location (significant-change + geofence callbacks)
        │
        ▼
┌───────────────────┐   rejects drift (< accuracy threshold)
│ Normalizer        │   snaps to zone circle, adds confidence
└────────┬──────────┘
         ▼
┌───────────────────┐   enter/exit hysteresis (enter: r-40m, exit: r+40m)
│ Zone state machine│   dwell timer, cooldown per zone
└────────┬──────────┘
         ▼
┌───────────────────┐   quiet hours, travel mode, SOS-active, "don't disturb"
│ Policy gate       │   = pure function, unit-testable
└────────┬──────────┘
         ▼
┌───────────────────┐   local notification / in-app nudge / nothing
│ Action router     │   logs an on-device event (no coords)
└───────────────────┘
```

Everything from the "Policy gate" down is deterministic and testable. The LLM never decides
whether to warn — it only helps phrase *after* the decision, and even then templates are
preferred.

## 6. Algorithms that matter

### 6.1 Hysteresis (kill the flapping)
Enter when `distance < r - buffer`; exit when `distance > r + buffer`. Buffer ≈ 40 m or
`2 × accuracy`, whichever is larger. Prevents "welcome/leave" spam at the boundary.

### 6.2 Accuracy gate
Ignore fixes with `accuracy > 100 m` for caution zones, `> 50 m` for dwell logic. If iOS
hands you a stale cached fix, drop fixes older than 2 minutes.

### 6.3 Dwell detection
`dwell = now - first_inside_ts > threshold` where threshold defaults to 8 min for caution
zones, 15 min for events. Only count while *stationary* (speed < 1 m/s) to avoid counting a
bus ride past the block.

### 6.4 Confidence & copy
Attach a confidence (`low/med/high`) from accuracy + dwell. Copy adapts:
- low: "You might be near a place you flagged. Everything okay?"
- high: "You're near a place you flagged. Want to talk while you walk?"

### 6.5 Cooldowns
Per zone: 1 nudge / 24 h. Per user: 3 nudges / day. SOS active: suppress all non-SOS.
Quiet hours: user-set, default 23:00–07:00 except SOS.

### 6.6 Risk forecast (not location)
Combine *calendar* + *time* + *trigger log* to pre-warn: "Thursday 6–8 p.m. is your risky
window and you have a work dinner. Want a plan?" This is where most of the preventive
value lives and it needs no GPS at all.

## 7. UX flows

### Flow A — Threshold nudge (the core moment)
```
[approx. 200 m before zone]        (predictive: uses "approach" if speed > walk)
   local notification: "Heads up — you're near a place you flagged."
   tap → in-app: "Want to do 60 seconds together?" [Yes] [I'm okay] [Not now]
     Yes → urge-surf + reasons-why + "call while you walk"
     I'm okay → acknowledge, snooze zone 2 h
     Not now → dismiss, log no-response (no nagging)
```
Rule: the notification body **never names the place or the substance**.

### Flow B — Dwell check-in
```
inside caution zone > 8 min, stationary
   "You've been here a while. Want a check-in?"
   → 1-tap mood/craving → skill suggestion → optional "text my sponsor"
   → if 2 check-ins ignored in 30 min → offer call (still user-initiated)
```

### Flow C — Leave prompt
```
inside caution zone > 20 min AND craving > 6 logged
   "Want to leave? I can walk you out." 
   → "call while I leave" + directions to nearest safe zone/meeting
```

### Flow D — Travel mode
```
new city detected + not home → "Traveling? I can find meetings near you and
set temporary safe zones." → meeting finder (offline-cached favorites)
```

### Flow E — Safe zone affirmation
```
arrive home after a hard day → "You made it home." (no points, no confetti)
```

## 8. Platform constraints (read before designing)

| Constraint | iOS | Android |
| --- | --- | --- |
| Monitored regions | 20 per app (system limit) | ~100 geofences per app |
| Background location | "Always" permission; strong App Store review justification | Background location; Play sensitive-permission declaration |
| Reliable triggers | Region monitoring wakes app ~minutes after boundary | Geofencing API, doze/battery caveats |
| Significant change | `startMonitoringSignificantLocationChanges` (coarse, low power) | `FusedLocationProvider` + `ActivityRecognition` |
| Precision | `CLCircularRegion` min radius ~100 m in practice | Similar |
| Battery | Use significant-change + up to 20 regions; avoid continuous GPS | Same; avoid high-accuracy polling |

**Implication:** 20 zones is the binding constraint. Design for:
- **Tiered zones:** top ~15 user zones monitored by OS; the rest evaluated opportunistically
  when the app is foregrounded or on significant-change fixes.
- **Route-based zones:** one "commute" corridor evaluated on-device from significant-change
  fixes rather than 10 individual geofences.
- **Server-assisted tiling is tempting — don't.** It breaks the privacy promise.

Store policy note: both stores scrutinize background location. Purpose strings must say
exactly why, the app must work with location denied, and location must not be used for
advertising (ever).

## 9. Battery & accuracy budget

- Target: **< 1–2% battery/day** attributable to Sponsor.
- Never enable continuous `startUpdatingLocation` in the background.
- Use region monitoring + significant-change; request a high-accuracy fix only when the
  user opens the app or taps a zone.
- On Android, respect Doze; schedule periodic (≥15 min) fallback checks only during
  user-defined risky windows ("Thursday evenings"), not all day.
- Provide a **battery saver** toggle that drops to significant-change only.

## 10. Consent & transparency UX

- Location consent is **separate** from notifications and from AI; each has its own toggle.
- A permanent, visible **"Location: on / paused"** chip in settings with one-tap pause.
- A **"what we know right now"** screen: current zone state, last check, what was stored
  (event names only, no coords), with "delete all".
- **Incognito transit**: a one-tap "don't nudge me for the next 2 hours" (with a gentle
  reason prompt, never required).
- No dark patterns. Denying location keeps the entire app usable.

## 11. Anti-abuse / coercive-control mitigations

Because an app that knows where you are can be repurposed:

- **No remote location viewing** in supporter mode. Full stop. Supporters receive only
  messages the user composes/sends.
- **Duress PIN**: a secondary PIN that opens a decoy "empty" state and silently pauses
  location + notifications.
- **Disguised icon & generic name** ("Notes", "Weather", "Daily") with a neutral launch
  screen; real app behind a PIN.
- **Notification privacy**: generic text; optional "no content" notifications; respect
  Focus/DND.
- **Screenshot/screen-record defense**: hide sensitive screens when backgrounded.
- **No "last known location" anywhere**, because it doesn't exist.

## 12. What we deliberately will not build

- A live location feed for partners/parents/employers.
- A map of the user's past movements.
- Community-sourced "dangerous neighborhood" scoring (biased, stigmatizing, and wrong).
- Geofences based on detecting treatment centers or meetings to infer sobriety.
- Any SDK that phones home with location.
- Any feature that reports a lapse or zone event to a third party automatically.

## 13. Open questions

1. Does predictive "approach" (200 m out) work reliably enough on both platforms, or do we
   rely on enter-only + time-based forecast?
2. Should dwell logic use motion activity (walking vs stationary) to cut false positives —
   and does that need an extra permission?
3. How do we handle multi-zone overlaps (bar inside a caution circle inside a safe circle)?
   Proposal: precedence `safe > event > caution`, but verify with users.
4. What's the right default radius for a "dealer's block" — a pin is safer than a circle?
5. Do we ever let the AI *suggest* a zone from journal text ("you mentioned the corner
   store")? Proposal: yes, but only as a draft the user explicitly confirms.
