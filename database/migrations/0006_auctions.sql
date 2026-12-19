-- 0006 Auctions. An asset has many auction events; an auction event has many
-- immutable versions. Nothing historical is overwritten (ARCH §5.3):
-- a postponement, a corrected reserve price or a cancellation is a new version.

CREATE TABLE auctions.auction_events (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id            uuid         NOT NULL REFERENCES assets.assets (id),
  institution_id      uuid         NOT NULL REFERENCES organisations.institutions (id),
  branch_name         varchar(200),
  -- The lender's or platform's own reference for this auction, when one exists.
  source_auction_ref  varchar(200),
  current_version     integer      NOT NULL DEFAULT 0,
  created_at          timestamptz  NOT NULL DEFAULT now(),
  updated_at          timestamptz  NOT NULL DEFAULT now()
);
CREATE TRIGGER auction_events_updated_at BEFORE UPDATE ON auctions.auction_events
  FOR EACH ROW EXECUTE FUNCTION platform.set_updated_at();
CREATE INDEX auction_events_asset_idx ON auctions.auction_events (asset_id);
-- Duplicate notices for the same auction must not create a second event (ARCH §21.3 scenario 6).
CREATE UNIQUE INDEX auction_events_source_ref_uq ON auctions.auction_events (institution_id, lower(source_auction_ref))
  WHERE source_auction_ref IS NOT NULL;

CREATE TABLE auctions.auction_event_versions (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auction_event_id     uuid           NOT NULL REFERENCES auctions.auction_events (id),
  version              integer        NOT NULL CHECK (version >= 1),
  reserve_price        numeric(16, 2) CHECK (reserve_price >= 0),
  emd_amount           numeric(16, 2) CHECK (emd_amount >= 0),
  bid_increment        numeric(16, 2) CHECK (bid_increment >= 0),
  currency             char(3)        NOT NULL DEFAULT 'INR',
  auction_starts_at    timestamptz,
  auction_ends_at      timestamptz,
  emd_deadline         timestamptz,
  inspection_from      timestamptz,
  inspection_to        timestamptz,
  auction_status       varchar(40)    NOT NULL CHECK (auction_status IN (
                         'announced', 'upcoming', 'live', 'concluded', 'sold', 'unsold', 'cancelled', 'postponed', 'stayed')),
  possession_status    varchar(40)    NOT NULL DEFAULT 'not_confirmed'
                       CHECK (possession_status IN ('symbolic', 'physical', 'not_confirmed', 'not_applicable')),
  auction_platform     varchar(200),
  official_source_url  text,
  source_record_id     uuid           REFERENCES provenance.source_records (id),
  change_reason        text,
  verification_status  varchar(40)    NOT NULL DEFAULT 'pending_review'
                       CHECK (verification_status IN ('unverified', 'pending_review', 'verified', 'rejected', 'disputed')),
  recorded_by          uuid           REFERENCES identity.users (id),
  recorded_at          timestamptz    NOT NULL DEFAULT now(),
  CONSTRAINT auction_versions_uq UNIQUE (auction_event_id, version),
  CONSTRAINT auction_window_valid CHECK (auction_ends_at IS NULL OR auction_starts_at IS NULL OR auction_ends_at >= auction_starts_at)
);
CREATE INDEX auction_versions_starts_idx ON auctions.auction_event_versions (auction_starts_at);

-- Versions must be appended in order; the parent pointer moves with them.
CREATE OR REPLACE FUNCTION auctions.advance_current_version() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  expected integer;
BEGIN
  SELECT current_version + 1 INTO expected
    FROM auctions.auction_events WHERE id = NEW.auction_event_id FOR UPDATE;
  IF NEW.version <> expected THEN
    RAISE EXCEPTION 'auction event % expects version %, got %', NEW.auction_event_id, expected, NEW.version
      USING ERRCODE = 'check_violation';
  END IF;
  UPDATE auctions.auction_events SET current_version = NEW.version WHERE id = NEW.auction_event_id;
  RETURN NEW;
END
$$;
CREATE TRIGGER auction_versions_advance BEFORE INSERT ON auctions.auction_event_versions
  FOR EACH ROW EXECUTE FUNCTION auctions.advance_current_version();
CREATE TRIGGER auction_versions_append_only BEFORE UPDATE OR DELETE ON auctions.auction_event_versions
  FOR EACH ROW EXECUTE FUNCTION platform.reject_mutation();

-- Current state of each auction, for reads. History is in auction_event_versions.
CREATE VIEW auctions.auction_events_current AS
SELECT e.id, e.asset_id, e.institution_id, e.branch_name, e.source_auction_ref,
       v.version, v.reserve_price, v.emd_amount, v.bid_increment, v.currency,
       v.auction_starts_at, v.auction_ends_at, v.emd_deadline, v.inspection_from, v.inspection_to,
       v.auction_status, v.possession_status, v.auction_platform, v.official_source_url,
       v.source_record_id, v.verification_status, v.recorded_at AS version_recorded_at,
       e.created_at
  FROM auctions.auction_events e
  JOIN auctions.auction_event_versions v
    ON v.auction_event_id = e.id AND v.version = e.current_version;

GRANT USAGE ON SCHEMA auctions TO so_app, so_readonly;
GRANT SELECT, INSERT ON auctions.auction_events, auctions.auction_event_versions TO so_app;
-- current_version/updated_at move via the trigger, which runs as the inserting role.
GRANT UPDATE (current_version, branch_name, updated_at) ON auctions.auction_events TO so_app;
GRANT SELECT ON auctions.auction_events_current TO so_app, so_readonly;
GRANT SELECT ON auctions.auction_events, auctions.auction_event_versions TO so_readonly;
