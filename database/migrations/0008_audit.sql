-- 0008 Audit log (ARCH §19, §21.3 scenario 9). Append-only for every role;
-- only the database owner can prune it, under a retention policy.

CREATE TABLE audit.events (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  occurred_at    timestamptz  NOT NULL DEFAULT clock_timestamp(),  -- wall time, so events in one transaction keep their order
  actor_user_id  uuid,                         -- null for system or anonymous actions
  actor_roles    text[]       NOT NULL DEFAULT '{}',
  action         varchar(100) NOT NULL,        -- e.g. auth.login, borrower_case.admin_read
  entity_type    varchar(60),
  entity_id      uuid,
  outcome        varchar(20)  NOT NULL DEFAULT 'success' CHECK (outcome IN ('success', 'denied', 'failure')),
  purpose        text,                         -- required for sensitive access
  request_id     varchar(100),
  ip             inet,
  user_agent     text,
  metadata       jsonb        NOT NULL DEFAULT '{}'::jsonb,
  CONSTRAINT audit_sensitive_has_purpose CHECK (action NOT LIKE '%.admin_read' OR purpose IS NOT NULL)
);
CREATE INDEX audit_events_actor_idx ON audit.events (actor_user_id, occurred_at DESC);
CREATE INDEX audit_events_entity_idx ON audit.events (entity_type, entity_id, occurred_at DESC);
CREATE INDEX audit_events_action_idx ON audit.events (action, occurred_at DESC);

CREATE TRIGGER audit_events_append_only BEFORE UPDATE OR DELETE ON audit.events
  FOR EACH ROW EXECUTE FUNCTION platform.reject_mutation();

GRANT USAGE ON SCHEMA audit TO so_app, so_borrower, so_borrower_admin;
GRANT INSERT, SELECT ON audit.events TO so_app;
GRANT INSERT ON audit.events TO so_borrower, so_borrower_admin;
