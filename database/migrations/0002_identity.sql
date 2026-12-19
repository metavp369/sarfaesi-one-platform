-- 0002 Identity: users, roles, OTP challenges, refresh-token sessions, consent.

CREATE TABLE identity.users (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name           varchar(200) NOT NULL,
  mobile              varchar(20)  NOT NULL,           -- E.164, e.g. +919876543210
  email               varchar(255),
  mobile_verified_at  timestamptz,
  email_verified_at   timestamptz,
  status              varchar(30)  NOT NULL DEFAULT 'pending'
                      CHECK (status IN ('pending', 'active', 'suspended', 'deleted')),
  preferred_language  varchar(5)   NOT NULL DEFAULT 'en' CHECK (preferred_language IN ('en', 'hi', 'mr')),
  state               varchar(100),
  city                varchar(100),
  last_login_at       timestamptz,
  created_at          timestamptz  NOT NULL DEFAULT now(),
  updated_at          timestamptz  NOT NULL DEFAULT now(),
  deleted_at          timestamptz,
  CONSTRAINT users_mobile_e164 CHECK (mobile ~ '^\+[1-9][0-9]{7,14}$')
);
CREATE UNIQUE INDEX users_mobile_active_uq ON identity.users (mobile) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX users_email_active_uq ON identity.users (lower(email)) WHERE deleted_at IS NULL AND email IS NOT NULL;
CREATE TRIGGER users_updated_at BEFORE UPDATE ON identity.users
  FOR EACH ROW EXECUTE FUNCTION platform.set_updated_at();

-- Role catalogue. Must match ROLES in packages/shared-types/src/roles.ts
-- (asserted by database/test/schema.test.ts).
CREATE TABLE identity.roles (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name         varchar(100) NOT NULL UNIQUE,
  description  text         NOT NULL,
  created_at   timestamptz  NOT NULL DEFAULT now()
);

INSERT INTO identity.roles (name, description) VALUES
  ('borrower',            'Borrower facing financial distress or SARFAESI proceedings'),
  ('buyer',               'Individual property buyer or investor'),
  ('lawyer',              'Advocate specialising in SARFAESI, DRT and DRAT matters'),
  ('professional',        'Valuer, title researcher, inspector or other property professional'),
  ('institutional_user',  'Staff member of a bank, NBFC, ARC or institutional investor'),
  ('institutional_admin', 'Administrator of an institutional tenant'),
  ('admin',               'SARFAESI ONE operations administrator'),
  ('super_admin',         'SARFAESI ONE super administrator with role assignment and audited borrower access');

CREATE TABLE identity.user_roles (
  user_id          uuid        NOT NULL REFERENCES identity.users (id) ON DELETE CASCADE,
  role_id          uuid        NOT NULL REFERENCES identity.roles (id),
  granted_by       uuid        REFERENCES identity.users (id),
  granted_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, role_id)
);

-- One row per OTP sent. Only a hash of the code is stored.
CREATE TABLE identity.otp_challenges (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mobile                varchar(20)  NOT NULL,
  purpose               varchar(20)  NOT NULL CHECK (purpose IN ('register', 'login')),
  code_hash             varchar(128) NOT NULL,
  -- Sign-up details held until the mobile is verified. Purged with the challenge.
  pending_registration  jsonb,
  attempts              smallint     NOT NULL DEFAULT 0,
  max_attempts          smallint     NOT NULL DEFAULT 5,
  expires_at            timestamptz  NOT NULL,
  consumed_at           timestamptz,
  request_ip            inet,
  created_at            timestamptz  NOT NULL DEFAULT now()
);
CREATE INDEX otp_challenges_mobile_recent_idx ON identity.otp_challenges (mobile, created_at DESC);

-- Refresh-token sessions with rotation. Each refresh creates a new row in the
-- same family; presenting a revoked token revokes the whole family.
CREATE TABLE identity.sessions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid         NOT NULL REFERENCES identity.users (id) ON DELETE CASCADE,
  family_id       uuid         NOT NULL,
  token_hash      varchar(128) NOT NULL UNIQUE,
  parent_id       uuid         REFERENCES identity.sessions (id),
  device_name     varchar(120),
  user_agent      text,
  ip              inet,
  expires_at      timestamptz  NOT NULL,
  last_used_at    timestamptz,
  revoked_at      timestamptz,
  revoked_reason  varchar(40),
  created_at      timestamptz  NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_active_idx ON identity.sessions (user_id) WHERE revoked_at IS NULL;
CREATE INDEX sessions_family_idx ON identity.sessions (family_id);

-- DPDP Act: consent is recorded per purpose with the notice version shown.
-- Withdrawal closes the row; a fresh grant creates a new one.
CREATE TABLE identity.consents (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid         NOT NULL REFERENCES identity.users (id) ON DELETE CASCADE,
  purpose         varchar(60)  NOT NULL CHECK (purpose IN (
                    'account', 'borrower_document_processing', 'ai_document_analysis',
                    'professional_sharing', 'marketing_communications', 'whatsapp_notifications')),
  notice_version  varchar(40)  NOT NULL,
  channel         varchar(20)  NOT NULL DEFAULT 'web' CHECK (channel IN ('web', 'android', 'ios', 'admin', 'api')),
  granted_at      timestamptz  NOT NULL DEFAULT now(),
  withdrawn_at    timestamptz,
  ip              inet
);
CREATE UNIQUE INDEX consents_active_uq ON identity.consents (user_id, purpose) WHERE withdrawn_at IS NULL;

GRANT USAGE ON SCHEMA identity TO so_app, so_readonly;
GRANT SELECT, INSERT, UPDATE ON identity.users, identity.otp_challenges, identity.sessions, identity.consents TO so_app;
GRANT DELETE ON identity.otp_challenges TO so_app;
GRANT SELECT, INSERT, DELETE ON identity.user_roles TO so_app;
GRANT SELECT ON identity.roles TO so_app, so_readonly;
-- Borrower-side code may need to check its own consent before AI processing.
GRANT USAGE ON SCHEMA identity TO so_borrower;
GRANT SELECT ON identity.consents TO so_borrower;
