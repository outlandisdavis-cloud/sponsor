# 05 — Privacy, Security & Compliance

> This doc is a design and diligence checklist. **It is not legal advice.** Every claim
> about jurisdiction should be validated by counsel before launch.

## 1. Data classification

| Class | Examples | Default | At rest | In transit | Server |
| --- | --- | --- | --- | --- | --- |
| **S0 Public** | app copy, skills library | — | plain | TLS | cacheable |
| **S1 Low** | locale, app version, coarse region | collected | plain | TLS | aggregate only |
| **S2 Sensitive** | check-in scores, plan, streak, meeting favorites | collected | SQLCipher | TLS | E2EE blob |
| **S3 Highly sensitive** | zone coordinates/labels, journal, lapse details, contact names | minimized | SQLCipher | TLS | E2EE or never synced |
| **S4 Special category (GDPR Art. 9)** | health condition, treatment, addiction status | derived | SQLCipher | TLS | not in plaintext |

Rule: **if a field is S3 or S4, the server must never see it in plaintext.** No exceptions
for analytics, support, or debugging.

## 2. Principles

1. **Data minimization** — collect the least that makes the feature work.
2. **Local-first** — the device is the system of record.
3. **Purpose limitation** — recovery data is never used for ads, profiling, or resale.
4. **Zero-knowledge where feasible** — server holds ciphertext it cannot read.
5. **User control** — inspect, export, delete, panic-wipe, local-only mode.
6. **Security by default** — encryption on, analytics off, location off until consented.
7. **Honest copy** — say plainly what is stored and what is not.

## 3. Encryption

| Layer | Mechanism |
| --- | --- |
| At rest (device) | SQLCipher, key in iOS Keychain / Android Keystore (hardware-backed) |
| At rest (server) | Postgres volume encryption + app-level E2EE blobs |
| In transit | TLS 1.3; certificate pinning optional (tradeoff: pinning can break) |
| E2EE payloads | libsodium `crypto_secretbox` with per-user key derived via Argon2id from a device-held secret; key never leaves device |
| Backups | Encrypted; exclude DB from iCloud/Google auto-backup or wrap with app key |
| Secrets | No secrets in the app bundle; CI secret scanning |

Key hierarchy:
```
device master key (Secure Enclave/Keystore, non-exportable)
   ├── DB key (SQLCipher)
   ├── zone coordinate key
   └── sync envelope key (per-user, rotated on wipe)
```

## 4. Auth & identity

- Default: **anonymous device identity** (random ID). No email required.
- Optional account for multi-device sync: passkey (WebAuthn) preferred over password.
- No social login (avoids identity linkage and third-party tracking).
- If email is used, treat it as S2 and never in analytics.
- Session tokens short-lived, device-bound; revocation supported.

## 5. Location privacy specifics

- Matching on-device; server never receives coordinates.
- Zone labels encrypted; sync sends ciphertext + non-identifying zone id.
- No location history table by design (v3 opt-in would require a separate consent and a
  separate, documented retention window).
- Share-to-sponsor is a one-shot encrypted message, not a live feed.
- Meeting search: if a server lookup is needed, send a **coarse area** (e.g. city/3 km grid),
  never exact coordinates, and only after a tap.
- Notification bodies never contain place names or substance words.

## 6. Abuse & coercive-control mitigations

Summarized from doc 02, repeated here because it's a security requirement, not a UX nicety:

- No remote location viewing by supporters, ever.
- Duress PIN → decoy state + silent pause of location/notifications.
- Disguised icon/name; PIN gate; hide screens when backgrounded.
- Notification content options: generic, no-content, or off.
- **Never** build "accountability" features that report to a third party automatically.
- Threat-model review specifically for intimate-partner violence (IPV) before any
  supporter feature ships.

## 7. Supply chain & SDK policy

Because a single analytics SDK can destroy the entire promise:

- **Dependency allowlist** enforced in CI: new native deps require a review of network,
  location, and tracking behavior.
- No ad SDKs, no attribution SDKs, no session replay, no "analytics" that ships device IDs.
- Crash reporting scrubbed of PII; no breadcrumbs containing journal/zone data.
- Reproducible builds where possible; SBOM generated per release.
- Store data-safety declarations (Apple/Google) must match reality; audit annually.

## 8. Compliance map

| Regime | Applies if | Key obligations | Notes |
| --- | --- | --- | --- |
| **HIPAA** | You are a covered entity or business associate (e.g. partnering with a provider) | BAAs, safeguards, breach notice | A consumer app is usually *not* a covered entity — but B2B clinician features can pull you in |
| **FTC Health Breach Notification Rule** | Health app not covered by HIPAA (2024 final rule explicitly covers many health apps) | Notify users + FTC after a breach of unsecured health data | Applies to us as a consumer health app; verify with counsel |
| **FTC Act §5** | Always | No deceptive claims; privacy promises must be honored | "We never sell your data" must be true |
| **GDPR** | EU/UK users | Art. 9 special-category consent, DPIA, DPO (likely), data subject rights, local reps | Addiction/health = special category; explicit consent + DPIA required |
| **US state laws** | WA (My Health My Data), NV, CT, CA (CMIA/CPRA), etc. | Consent, access/deletion, sale limits | MHMDA is broad and includes many health apps |
| **FDA** | If you make medical/diagnostic/treatment claims or function as SaMD | Device pathway | Stay in "wellness/coaching" lane; no diagnosis, no treatment claims, no dosing |
| **42 CFR Part 2** | If handling substance-use-disorder records from a federally assisted program | Extra confidentiality | Relevant if integrating with treatment providers |
| **COPPA** | Under-13 users | Verifiable parental consent | Consider 16+/18+ launch; teen mode needs separate design |
| **Apple App Store** | Always | Health data rules, background-location justification, no health data in iCloud by default | Review 5.1.3 health/privacy rules |
| **Google Play** | Always | Sensitive permissions declaration, health data policy, data safety form | Background location requires declaration + video demo |
| **Accessibility** | Public accommodation / store review | WCAG 2.2 AA target | Especially crisis flows |

**Positioning consequence:** avoid words like "treats," "diagnoses," "cures," "clinically
proven" unless you have the evidence and regulatory path. Use "supports," "helps you
practice," "coaching."

## 9. Consent architecture

- Granular, versioned consent records (see `consent` table): location, notifications, cloud
  sync, AI processing, analytics, supporter sharing, research (opt-in only).
- Consent text is plain-language; each scope explains *what leaves the device*.
- Revocation is one tap and effective immediately (checked live before every share).
- Re-consent on material policy changes; store `consent.version`.
- No pre-checked boxes; no "consent by continued use" for sensitive scopes.

## 10. Security program

- Threat model per feature (STRIDE + IPV-specific).
- SAST/DAST in CI; dependency scanning; secret scanning.
- Annual penetration test before major release and after any auth/crypto change.
- Least-privilege infra IAM; separate prod/staging; no prod data in staging.
- Incident response plan: detection → containment → user notice → FTC/regulator notice
  (per 05 §8) → postmortem. Pre-draft notification templates.
- Bug bounty (private) once scale allows.
- Access to prod requires break-glass + audit log; no engineer can read user content
  (it's E2EE), only metadata.

## 11. Retention & deletion

| Data | Retention |
| --- | --- |
| Local DB | Until user deletes or wipes |
| Server E2EE blobs | Until deletion op processed (target < 24 h) |
| Backups | 30-day rolling, encrypted; deletion propagates |
| Analytics (aggregate) | 13 months, no PII |
| Consent/audit logs | Retained for legal compliance; minimized |

Panic wipe: destroy local key (renders ciphertext unreadable), queue remote delete, clear
notifications, and offer "remove app" guidance.

## 12. Open legal questions (ask counsel)

1. Does our B2B clinician dashboard make us a business associate (HIPAA) or a Part 2 program?
2. Is our AI coaching "wellness" or does any feature edge into SaMD?
3. What is the required DPIA scope for geolocation + health in the EU?
4. Which US states require opt-in consent for geolocation specifically (beyond health)?
5. Do we need a separate teen/minor pathway, and at what age?
