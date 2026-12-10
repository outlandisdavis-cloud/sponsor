# 08 — Mobile-first implementation

**Status:** implemented. `apps/mobile` is a working, installable, offline-first mobile
app that reuses the entire safety core. This doc records what was built, why a PWA
first, and what a native shell inherits.

## 1. Why a PWA is the first mobile surface

Doc 04 names Expo React Native as the primary shell. That remains the target for
store distribution, background geofencing, and keychain storage. But the repo had
**no app at all** — only packages and services — and the safety core is pure
TypeScript with zero runtime dependencies. A mobile-first PWA:

- runs on any phone today, from a URL, with no store review and no build farm;
- exercises the *exact* shared packages (`domain`, `location-core`, `e2ee`,
  `api-client`) in a real mobile runtime, so the core is proven on-device, not just
  in Node tests;
- keeps the zero-dependency constraint: no framework, no bundler, no npm runtime
  deps. `tsc` emits ES modules; an import map resolves workspace packages;
- is installable (manifest + service worker), offline-first, and discreet.

The native shell later swaps adapters (storage → SQLCipher/SecureStore, notifications
→ APNs/FCM, geofence adapters → CLLocationManager/GeofencingClient) without touching
decision logic. Nothing in `packages/` imports a platform API.

## 2. What shipped

| Piece | Where | Notes |
| --- | --- | --- |
| App shell, router, PIN gate | `apps/mobile/src/app.ts` | hash router; bottom tab bar; SOS always reachable |
| State transitions (pure, tested) | `src/state.ts` | immutable; clamped inputs; capped history |
| Persistence adapter | `src/storage.ts` | injectable backend; corrupt storage fails safe |
| PIN + duress PIN | `src/pin.ts` | SHA-256(salt:pin); exponential backoff; duress = silent wipe |
| Urge surf pacing (pure, tested) | `src/urge.ts` | 4-4-6 breathing, 3 minutes |
| Sync policy (pure, tested) | `src/sync.ts` | hour-coarsened check-ins; ciphertext-only journal; resumable watermark |
| Vetted offline skills | `src/skills.ts` | framework-neutral, non-medical, ≤5 min |
| Screens | `src/screens/*` | now, check-in, sos, urge, plans, journal, meetings, talk, safety, settings, lock |
| Offline shell | `sw.js` (generated) | full precache manifest; `/v1/*` never cached; `sw.js` never self-cached |
| Build | `scripts/build-mobile.mjs`, `tsconfig.build.json` | tsc emit + selective copy; server code never ships |
| Dev serving | `services/api/src/static.ts` | same-origin app + API; traversal-safe |

### Safety properties preserved on mobile

1. **Crisis is deterministic and on-device.** SOS and Talk run `screenCrisis` before
   any network call. Crisis cards come from `buildCrisisResponse` — fixed copy,
   region-aware numbers, `tel:`/`sms:` links. Works in airplane mode and from the
   lock screen.
2. **Lock-screen safety.** In-app banners compose only from the approved notification
   library and respect quiet hours. Discreet mode swaps title and install manifest to
   "Notes".
3. **E2EE journal.** Entries are sealed with a device key before storage; storage and
   sync carry ciphertext only. Panic wipe destroys the key, making any server copy
   permanently unreadable.
4. **Coercion resistance.** PIN lock with duress PIN (silent wipe, indistinguishable
   unlock), exponential backoff, and an emergency bypass that covers only the
   deterministic crisis flow (SOS, urge surf, safety plan) — journal, talk, and
   settings re-lock.
5. **Location stays on device.** The meeting finder filters a bundled public directory
   in memory with the shared `findMeetings`; a position is never persisted or sent.
6. **Consent gates.** AI is off by default; sync is off by default; both are explicit
   toggles, and the server enforces consent independently.

## 3. Mobile-runtime fixes made to the shared core

These were blockers for *any* mobile shell, found by audit and pinned by regression
tests:

- `e2ee`: removed `btoa`/`atob` (absent in React Native/Hermes). Base64 is now pure
  JS; a test file deletes both globals and still round-trips.
- `domain/crisis`: contraction negation (`\bn't\b` could never match inside "don't");
  every occurrence is screened (a negated first match no longer hides a later active
  one); negation is clause-scoped; intensifiers ("can't believe…") are not negation;
  added high-signal ideation/overdose/withdrawal/lapse phrasing from doc 07.
- `domain/notifications`: banned-term guard now covers inflections ("drinking",
  "bars", "meetings", "cravings", "relapsed"…) that previously leaked to lock screens.
- `location-core`: deleted zones are pruned; disabled zones clear presence silently
  (cooldown survives toggling); leave-prompt rolls the daily counter at midnight.

## 4. Running it

```bash
npm run build:mobile     # tsc emit + assemble apps/mobile/www + generate sw.js
npm run dev:api          # API + app on http://127.0.0.1:8787/
HOST=0.0.0.0 npm run dev:api   # then open http://<LAN-IP>:8787/ on a phone
```

Install from the phone browser ("Add to Home Screen"). After the first visit the
service worker precaches every shipped file: the whole app, including SOS, works
offline. To enable Talk/Sync against the dev server, paste the printed token into
More → Settings → Sync.

Note: service workers require a secure context. `localhost` qualifies; a plain-HTTP
LAN IP does not, so on-phone LAN testing runs without offline caching (the app itself
still works). Use HTTPS or a tunnel for full PWA behavior on device.

Screenshots from the verified build (390×844, headless Chrome):

| Now | SOS (deterministic) | PIN lock |
| --- | --- | --- |
| ![Now screen](img/now.png) | ![SOS crisis flow](img/sos-suicide.png) | ![PIN lock](img/lock.png) |

| Check-in → plan match | Journal (sealed) | Offline SOS |
| --- | --- | --- |
| ![Check-in](img/checkin-saved.png) | ![Journal](img/journal.png) | ![Offline SOS](img/offline-sos.png) |

## 5. Verification

```bash
npm test               # 191 unit tests: core, services, app pure modules
npm run typecheck      # strict TS: services/packages + DOM-typed app
npm run build:mobile   # the phone build
npm run test:e2e       # 31-check headless-Chrome UI suite (needs Chrome + dev server)
npm run test:e2e:sync  # 6-check sync/consent/gateway suite against the live API
```

The E2E suites speak CDP over Node's built-in WebSocket — still zero dependencies.
Start Chrome once:

```bash
google-chrome --headless=new --disable-gpu --no-sandbox \
  --remote-debugging-port=9222 --user-data-dir=/tmp/sponsor-chrome \
  --window-size=390,844 about:blank
```

They cover: crisis flows incl. negation and region switching, check-in → plan
matching, journal seal/read with a ciphertext-at-rest assertion, PIN/duress/backoff,
lock-screen SOS bypass, re-lock, org-filtered meeting search, full offline reload
through the service worker, sync watermark/coarsening/ciphertext, and consented
coaching with crisis still short-circuiting on device. Screenshots from the last
green run are in [`docs/img`](img).

### Caching lessons encoded in the build (worth keeping)

- The service worker must never cache **itself**: the browser's update check fetches
  `sw.js` through the controlling worker, so a cached copy freezes the app forever.
- Precache fetches use `cache: 'reload'`: `cache.addAll()` would otherwise inherit
  stale bytes from the browser HTTP cache.
- The dev server sends `no-store` for HTML/`sw.js` and `no-cache` for assets; a
  `max-age` header once let stale modules survive a rebuild inside the HTTP cache.
- The E2E harness clears service workers, CacheStorage, the browser HTTP cache, and
  localStorage before each run, so every run tests the freshly built assets.

## 6. Known limitations (honest list)

- PWA storage is localStorage, not SQLCipher; the journal key sits beside ciphertext.
  Protects exports/server reads, not a forensic device image. Native shell moves the
  key to Keychain/SecureStore.
- No background geofencing on web; `location-core` is wired for the native adapters
  and exercised by tests. Web location is one-shot, opt-in, foreground only.
- SVG manifest icons; some launchers prefer PNG. Discreet install name applies at
  install time (reinstall to change).
- Sample meeting directory; production syncs real public listings.
- Tier-0 crisis screen is regex + negation. Doc 03's classifier tier and clinical
  review remain required before real-world deployment.
