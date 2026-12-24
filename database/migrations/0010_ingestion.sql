-- 0010 Ingestion: connector runs, listing change monitoring, document processing
-- and the review flags analysts work through before anything is published
-- (SO-ARCH-001 §6, CTO rule 3: "AI extracts. Rules validate. Humans verify").
--
-- Facts themselves still live in assets / auctions / provenance. These tables
-- record how the platform collected them.

CREATE SCHEMA IF NOT EXISTS ingestion;
REVOKE ALL ON SCHEMA ingestion FROM PUBLIC;

-- One row per connector execution, including runs the compliance gate refused.
CREATE TABLE ingestion.connector_runs (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connector           varchar(100) NOT NULL,
  connector_version   varchar(40)  NOT NULL,
  trigger             varchar(20)  NOT NULL CHECK (trigger IN ('schedule', 'manual', 'fixture')),
  status              varchar(20)  NOT NULL DEFAULT 'running'
                      CHECK (status IN ('running', 'succeeded', 'partial', 'failed', 'blocked')),
  -- A run is complete only if every listing page was read. Removal detection
  -- trusts complete runs only, so a network blip never "removes" listings.
  complete            boolean      NOT NULL DEFAULT false,
  listings_seen       integer      NOT NULL DEFAULT 0,
  listings_new        integer      NOT NULL DEFAULT 0,
  listings_changed    integer      NOT NULL DEFAULT 0,
  listings_unchanged  integer      NOT NULL DEFAULT 0,
  listings_removed    integer      NOT NULL DEFAULT 0,
  listings_failed     integer      NOT NULL DEFAULT 0,
  documents_stored    integer      NOT NULL DEFAULT 0,
  errors              jsonb        NOT NULL DEFAULT '[]'::jsonb,
  blocked_reason      text,
  started_at          timestamptz  NOT NULL DEFAULT now(),
  finished_at         timestamptz,
  CONSTRAINT connector_runs_blocked_reason CHECK ((status = 'blocked') = (blocked_reason IS NOT NULL))
);
CREATE INDEX connector_runs_recent_idx ON ingestion.connector_runs (connector, started_at DESC);

-- Every listing a connector has ever seen, for change monitoring (ARCH §6.1 "L").
-- content_hash covers the listing's material fields only, so a page redesign or a
-- view counter does not count as a change.
CREATE TABLE ingestion.source_listings (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connector                varchar(100) NOT NULL,
  external_id              varchar(200) NOT NULL,
  source_url               text,
  institution_id           uuid         REFERENCES organisations.institutions (id),
  content_hash             char(64)     NOT NULL,
  status                   varchar(20)  NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'removed')),
  -- Consecutive complete runs that did not see this listing.
  missed_runs              integer      NOT NULL DEFAULT 0,
  latest_source_record_id  uuid         REFERENCES provenance.source_records (id),
  asset_id                 uuid         REFERENCES assets.assets (id),
  auction_event_id         uuid         REFERENCES auctions.auction_events (id),
  first_seen_at            timestamptz  NOT NULL DEFAULT now(),
  last_seen_at             timestamptz  NOT NULL DEFAULT now(),
  last_changed_at          timestamptz  NOT NULL DEFAULT now(),
  removed_at               timestamptz,
  CONSTRAINT source_listings_uq UNIQUE (connector, external_id)
);
CREATE INDEX source_listings_active_idx ON ingestion.source_listings (connector, last_seen_at) WHERE status = 'active';

-- Processing result for each retrieved document (one per file checksum).
CREATE TABLE ingestion.documents (
  source_record_id     uuid PRIMARY KEY REFERENCES provenance.source_records (id),
  byte_size            integer      NOT NULL CHECK (byte_size >= 0),
  -- Malware scanning (ARCH §6.3 step 1). 'not_scanned' until a scanner is wired in;
  -- 'rejected' files are never parsed.
  scan_status          varchar(20)  NOT NULL CHECK (scan_status IN ('clean', 'not_scanned', 'rejected')),
  reject_reason        text,
  page_count           integer,
  text_method          varchar(20)  NOT NULL CHECK (text_method IN ('structured', 'text_layer', 'ocr', 'none')),
  text_chars           integer      NOT NULL DEFAULT 0,
  text_storage_key     text,
  document_kind        varchar(40),
  classify_confidence  numeric(4, 3) CHECK (classify_confidence BETWEEN 0 AND 1),
  processed_at         timestamptz  NOT NULL DEFAULT now()
);

-- Raw output of each extractor, kept for AI quality monitoring (ARCH §8.6):
-- correction rates are measured by comparing these with reviewed field_evidence.
CREATE TABLE ingestion.extractions (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_record_id  uuid         NOT NULL REFERENCES provenance.source_records (id),
  extractor         varchar(20)  NOT NULL CHECK (extractor IN ('structured', 'rule', 'ai')),
  model             varchar(100),
  fields            jsonb        NOT NULL,
  duration_ms       integer,
  input_tokens      integer,
  output_tokens     integer,
  created_at        timestamptz  NOT NULL DEFAULT now()
);
CREATE INDEX extractions_source_idx ON ingestion.extractions (source_record_id);

-- Things a human must look at. Suspected duplicate assets have their own queue
-- (assets.asset_match_candidates); everything else lands here.
CREATE TABLE ingestion.review_flags (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind               varchar(40)  NOT NULL CHECK (kind IN (
                       'listing_removed', 'extraction_conflict', 'low_confidence',
                       'document_rejected', 'personal_data_in_address', 'unparsed_listing')),
  source_listing_id  uuid         REFERENCES ingestion.source_listings (id),
  source_record_id   uuid         REFERENCES provenance.source_records (id),
  asset_id           uuid         REFERENCES assets.assets (id),
  auction_event_id   uuid         REFERENCES auctions.auction_events (id),
  field_name         varchar(100),
  details            jsonb        NOT NULL DEFAULT '{}'::jsonb,
  status             varchar(20)  NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
  resolved_by        uuid         REFERENCES identity.users (id),
  resolved_at        timestamptz,
  resolution_note    text,
  created_at         timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT review_flags_resolution CHECK ((status = 'open') = (resolved_at IS NULL))
);
CREATE INDEX review_flags_open_idx ON ingestion.review_flags (created_at) WHERE status = 'open';
-- One open flag per problem, so re-running a connector does not pile up duplicates.
CREATE UNIQUE INDEX review_flags_open_uq ON ingestion.review_flags (
  kind,
  coalesce(source_listing_id, '00000000-0000-0000-0000-000000000000'::uuid),
  coalesce(source_record_id, '00000000-0000-0000-0000-000000000000'::uuid),
  coalesce(field_name, '')
) WHERE status = 'open';

GRANT USAGE ON SCHEMA ingestion TO so_app, so_readonly;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA ingestion TO so_app;
GRANT SELECT ON ALL TABLES IN SCHEMA ingestion TO so_readonly;
