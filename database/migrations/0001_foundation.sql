-- 0001 Foundation: extensions, schemas, database roles, shared helpers.
--
-- Database role model (SO-ARCH-001 §5.1, §19.1):
--   so_app             application role for every non-borrower schema.
--   so_borrower        borrower-domain role. The API login role is granted it
--                      WITHOUT INHERIT, so borrower tables are reachable only
--                      after an explicit `SET LOCAL ROLE so_borrower` inside a
--                      transaction that has also set app.user_id. Row-level
--                      security then limits rows to that user.
--   so_borrower_admin  purpose-limited administrative access to borrower data;
--                      requires app.access_reason and is always audited.
--   so_readonly        reporting / analytics read access, never borrower data.
-- Login roles are environment-specific and are granted these groups by the
-- migration runner (see database/src/migrate.ts, DATABASE_APP_ROLE).

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'so_app') THEN
    CREATE ROLE so_app NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'so_borrower') THEN
    CREATE ROLE so_borrower NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'so_borrower_admin') THEN
    CREATE ROLE so_borrower_admin NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'so_readonly') THEN
    CREATE ROLE so_readonly NOLOGIN;
  END IF;
END
$$;

CREATE SCHEMA IF NOT EXISTS platform;
CREATE SCHEMA IF NOT EXISTS identity;
CREATE SCHEMA IF NOT EXISTS organisations;
CREATE SCHEMA IF NOT EXISTS assets;
CREATE SCHEMA IF NOT EXISTS auctions;
CREATE SCHEMA IF NOT EXISTS provenance;
CREATE SCHEMA IF NOT EXISTS borrower;
CREATE SCHEMA IF NOT EXISTS legal;
CREATE SCHEMA IF NOT EXISTS audit;

-- Nobody gets anything by default; each migration grants explicitly.
REVOKE ALL ON SCHEMA platform, identity, organisations, assets, auctions, provenance, borrower, legal, audit FROM PUBLIC;

-- Request context, set per transaction by the API with set_config(..., true).
CREATE OR REPLACE FUNCTION platform.current_user_id() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.user_id', true), '')::uuid
$$;

CREATE OR REPLACE FUNCTION platform.current_tenant_id() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid
$$;

CREATE OR REPLACE FUNCTION platform.set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END
$$;

-- Used to make historical and audit tables append-only.
CREATE OR REPLACE FUNCTION platform.reject_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% on %.% is not allowed: table is append-only', TG_OP, TG_TABLE_SCHEMA, TG_TABLE_NAME
    USING ERRCODE = 'restrict_violation';
END
$$;

-- Transactional outbox (SO-ARCH-001 §11): events are written in the same
-- transaction as the state change and relayed to SQS by a worker.
CREATE TABLE platform.outbox_events (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type      varchar(80)  NOT NULL,
  event_version   smallint     NOT NULL DEFAULT 1,
  aggregate_type  varchar(80)  NOT NULL,
  aggregate_id    uuid         NOT NULL,
  payload         jsonb        NOT NULL DEFAULT '{}'::jsonb,
  occurred_at     timestamptz  NOT NULL DEFAULT now(),
  published_at    timestamptz,
  attempts        integer      NOT NULL DEFAULT 0,
  last_error      text
);
CREATE INDEX outbox_unpublished_idx ON platform.outbox_events (occurred_at) WHERE published_at IS NULL;

GRANT USAGE ON SCHEMA platform TO so_app, so_borrower, so_borrower_admin, so_readonly;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA platform TO so_app, so_borrower, so_borrower_admin, so_readonly;
GRANT SELECT, INSERT, UPDATE ON platform.outbox_events TO so_app;
GRANT INSERT ON platform.outbox_events TO so_borrower;
