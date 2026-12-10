-- Sponsor — server-side schema (PostgreSQL 15+)
--
-- Ground rules encoded here:
--   1. The server never stores a location track, and never stores geofence
--      coordinates in plaintext. Zone geometry lives on the device; the server
--      mirrors an opaque ciphertext blob for multi-device sync only.
--   2. Health content (journal, messages, contact names) is end-to-end
--      encrypted. Columns ending in `_ciphertext` hold `crypto_secretbox`
--      output and are unreadable by the server.
--   3. No `amount_used`, no drug names beyond a coarse category. A relapse
--      record exists to adjust the plan, not to build a confession.
--   4. Consent is append-only and checked before every outbound share.
--
-- This file is the reference model; migrations should be generated from it.

CREATE EXTENSION IF NOT EXISTS pgcrypto;   -- gen_random_uuid()
-- CREATE EXTENSION IF NOT EXISTS postgis; -- optional, only for public meeting search

-- ---------------------------------------------------------------------------
-- Identity (anonymous-first)
-- ---------------------------------------------------------------------------

CREATE TABLE app_user (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  anon_handle     text NOT NULL UNIQUE,          -- random, not derived from email
  locale          text NOT NULL DEFAULT 'en',
  region          text NOT NULL DEFAULT 'US',    -- drives crisis resources
  framework_pref  text,                          -- '12step' | 'smart' | 'secular' | NULL
  created_at      timestamptz NOT NULL DEFAULT now(),
  deleted_at      timestamptz
);

CREATE TABLE device (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  platform      text NOT NULL CHECK (platform IN ('ios','android','watch')),
  push_token    text,
  public_key    bytea,                           -- device public key for E2EE envelopes
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX device_user_idx ON device (user_id);

-- Optional account for multi-device sync. Passkey public key only.
CREATE TABLE credential (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  kind            text NOT NULL CHECK (kind IN ('passkey','recovery_code')),
  public_key      bytea NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  last_used_at    timestamptz
);

-- ---------------------------------------------------------------------------
-- Consent (append-only)
-- ---------------------------------------------------------------------------

CREATE TABLE consent (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  scope       text NOT NULL CHECK (scope IN (
                'location','notifications','cloud_sync','ai_processing',
                'analytics','supporter_sharing','research')),
  version     text NOT NULL,
  granted_at  timestamptz,
  revoked_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (granted_at IS NOT NULL OR revoked_at IS NOT NULL)
);
CREATE INDEX consent_user_scope_idx ON consent (user_id, scope, created_at DESC);

-- Convenience view: the latest state of each scope.
CREATE VIEW active_consent AS
SELECT DISTINCT ON (user_id, scope)
       user_id, scope, version,
       (granted_at IS NOT NULL AND revoked_at IS NULL) AS granted,
       created_at
FROM consent
ORDER BY user_id, scope, created_at DESC;

-- ---------------------------------------------------------------------------
-- Recovery profile
-- ---------------------------------------------------------------------------

CREATE TABLE recovery_profile (
  user_id          uuid PRIMARY KEY REFERENCES app_user(id) ON DELETE CASCADE,
  start_date       date,                          -- sobriety / behavior-change date
  substances       text[] NOT NULL DEFAULT '{}',  -- coarse categories only
  treatment        jsonb NOT NULL DEFAULT '{}',   -- e.g. {"outpatient":true}
  mat              jsonb NOT NULL DEFAULT '{}',   -- medication-assisted treatment
  medical_flags    text[] NOT NULL DEFAULT '{}',  -- e.g. {'alcohol_withdrawal_risk'}
  onboarding_done  boolean NOT NULL DEFAULT false,
  updated_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE value_reason (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id   uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  label     text NOT NULL,                        -- "my daughter", "my health"
  weight    smallint NOT NULL DEFAULT 1 CHECK (weight BETWEEN 1 AND 5)
);
CREATE INDEX value_reason_user_idx ON value_reason (user_id);

CREATE TABLE safety_plan (
  user_id         uuid PRIMARY KEY REFERENCES app_user(id) ON DELETE CASCADE,
  warning_signs   text[] NOT NULL DEFAULT '{}',
  coping_steps    text[] NOT NULL DEFAULT '{}',
  people          jsonb  NOT NULL DEFAULT '[]',   -- [{role, contact_id}]
  places          text[] NOT NULL DEFAULT '{}',
  reasons         text[] NOT NULL DEFAULT '{}',
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE contact (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                  uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  role                     text NOT NULL CHECK (role IN ('sponsor','buddy','family','clinician','other')),
  display_name_ciphertext  bytea NOT NULL,
  channel                  text NOT NULL,          -- 'in_app' | 'sms' | 'phone'
  consent_state            text NOT NULL DEFAULT 'pending'
                             CHECK (consent_state IN ('pending','active','revoked')),
  created_at               timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX contact_user_idx ON contact (user_id);

-- ---------------------------------------------------------------------------
-- Location: zones are device-owned. Server stores ciphertext only.
-- ---------------------------------------------------------------------------

CREATE TABLE zone_sync (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  ciphertext  bytea NOT NULL,      -- encrypted {label, kind, lat, lng, radius, enabled}
  device_id   uuid REFERENCES device(id) ON DELETE SET NULL,
  version     bigint NOT NULL DEFAULT 1,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz
);
CREATE INDEX zone_sync_user_idx ON zone_sync (user_id, updated_at DESC);

-- Zone *events* are safe to sync: no coordinates, no labels.
CREATE TABLE zone_event (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  zone_ref      uuid,              -- local zone id, not a FK (zone may never sync)
  zone_kind     text NOT NULL CHECK (zone_kind IN ('safe','caution','meeting','transit','event')),
  event_type    text NOT NULL CHECK (event_type IN ('enter','exit','nudge_shown','dwell','leave_prompt')),
  responded     boolean,
  action_taken  text,
  ts            timestamptz NOT NULL
);
CREATE INDEX zone_event_user_ts_idx ON zone_event (user_id, ts DESC);

-- ---------------------------------------------------------------------------
-- Daily use
-- ---------------------------------------------------------------------------

CREATE TABLE checkin (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  ts            timestamptz NOT NULL,
  mood          smallint CHECK (mood BETWEEN 1 AND 5),
  craving       smallint CHECK (craving BETWEEN 0 AND 10),
  sleep_hours   numeric(3,1),
  halt          jsonb NOT NULL DEFAULT '{}',       -- {hungry, angry, lonely, tired: 1..5}
  context_label text                               -- 'home' | 'work' | 'transit' | 'near_flagged_place'
);
CREATE INDEX checkin_user_ts_idx ON checkin (user_id, ts DESC);

CREATE TABLE craving_event (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  ts            timestamptz NOT NULL,
  intensity     smallint NOT NULL CHECK (intensity BETWEEN 0 AND 10),
  trigger_tags  text[] NOT NULL DEFAULT '{}',
  zone_kind     text,
  skill_ids     text[] NOT NULL DEFAULT '{}',
  outcome       text NOT NULL CHECK (outcome IN ('rode_it_out','used','unknown')),
  notes_ciphertext bytea
);
CREATE INDEX craving_user_ts_idx ON craving_event (user_id, ts DESC);
CREATE INDEX craving_user_tags_idx ON craving_event USING gin (trigger_tags);

-- A lapse is its own event, not an outcome on a craving.
CREATE TABLE lapse_event (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  ts                timestamptz NOT NULL,
  substance_category text,             -- coarse: 'alcohol' | 'opioid' | ... | NULL
  context_ciphertext bytea,
  plan_of_action    text[] NOT NULL DEFAULT '{}',
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX lapse_user_ts_idx ON lapse_event (user_id, ts DESC);

CREATE TABLE warning_sign_log (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  ts          timestamptz NOT NULL,
  items       jsonb NOT NULL,      -- {"isolating":true,"skipping_meetings":true,...}
  trend_score smallint CHECK (trend_score BETWEEN 0 AND 100)
);
CREATE INDEX warning_user_ts_idx ON warning_sign_log (user_id, ts DESC);

CREATE TABLE plan_if_then (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  if_text     text NOT NULL,
  then_text   text NOT NULL,
  tags        text[] NOT NULL DEFAULT '{}',
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX plan_user_active_idx ON plan_if_then (user_id) WHERE active;

CREATE TABLE trigger (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id   uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  kind      text NOT NULL CHECK (kind IN ('person','place','emotion','time','situation')),
  label     text NOT NULL,
  weight    smallint NOT NULL DEFAULT 1 CHECK (weight BETWEEN 1 AND 5)
);
CREATE INDEX trigger_user_idx ON trigger (user_id);

-- ---------------------------------------------------------------------------
-- Content
-- ---------------------------------------------------------------------------

CREATE TABLE journal_entry (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  ts                timestamptz NOT NULL,
  body_ciphertext   bytea NOT NULL,
  mood_tag          text,
  shared_with_ai    boolean NOT NULL DEFAULT false
);
CREATE INDEX journal_user_ts_idx ON journal_entry (user_id, ts DESC);

CREATE TABLE message_thread (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('ai','supporter','buddy')),
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE message (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id   uuid NOT NULL REFERENCES message_thread(id) ON DELETE CASCADE,
  sender      text NOT NULL CHECK (sender IN ('user','ai','supporter','buddy')),
  body_ciphertext bytea NOT NULL,
  ts          timestamptz NOT NULL,
  -- AI metadata is not content; keep it minimal and non-identifying.
  ai_model    text,
  ai_flagged  text[] NOT NULL DEFAULT '{}'
);
CREATE INDEX message_thread_ts_idx ON message (thread_id, ts);

-- ---------------------------------------------------------------------------
-- Public directory (not user data)
-- ---------------------------------------------------------------------------

CREATE TABLE meeting (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name          text NOT NULL,
  org           text NOT NULL,             -- 'AA' | 'NA' | 'SMART' | 'CR' | ...
  address       text,
  latitude      double precision NOT NULL,
  longitude     double precision NOT NULL,
  schedule      jsonb NOT NULL DEFAULT '[]',
  source        text NOT NULL,
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX meeting_geo_idx ON meeting (latitude, longitude);

-- ---------------------------------------------------------------------------
-- Audit + AI usage (no content)
-- ---------------------------------------------------------------------------

CREATE TABLE audit_log (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id   uuid REFERENCES app_user(id) ON DELETE SET NULL,
  actor     text NOT NULL,          -- 'user' | 'system' | 'support'
  action    text NOT NULL,          -- 'consent.granted', 'share.sent', ...
  meta      jsonb NOT NULL DEFAULT '{}',
  ts        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_user_ts_idx ON audit_log (user_id, ts DESC);

CREATE TABLE llm_usage (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  ts          timestamptz NOT NULL DEFAULT now(),
  model       text NOT NULL,
  purpose     text NOT NULL,       -- 'coach' | 'classify' | 'summarize'
  tokens_in   integer NOT NULL,
  tokens_out  integer NOT NULL
);

-- ---------------------------------------------------------------------------
-- Row-level security sketch (apply to every user-owned table)
-- ---------------------------------------------------------------------------
-- ALTER TABLE checkin ENABLE ROW LEVEL SECURITY;
-- CREATE POLICY checkin_owner ON checkin
--   USING (user_id = current_setting('app.user_id')::uuid);

-- NOTE: no `location_history` table exists by design.
-- If a future opt-in track is ever built it must be:
--   * encrypted client-side,
--   * retained <= 7 days,
--   * exportable and deletable per entry,
--   * gated by a separate 'location_history' consent scope.
