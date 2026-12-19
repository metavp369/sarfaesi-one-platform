-- 0005 Assets: the permanent property master record (CTO rule 1).
-- An asset outlives any single auction notice. Identity resolution is explicit:
-- aliases record every way a source refers to the asset, match candidates
-- hold suspected duplicates for review, and merges are append-only history.

CREATE SEQUENCE assets.asset_code_seq START 100001;

CREATE TABLE assets.assets (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_code           varchar(50)  NOT NULL UNIQUE
                       DEFAULT ('SO-' || nextval('assets.asset_code_seq')::text),
  property_type        varchar(50)  NOT NULL CHECK (property_type IN (
                         'residential', 'commercial', 'industrial', 'land', 'agricultural', 'other')),
  title                varchar(300),
  description          text,
  state                varchar(100) NOT NULL,
  district             varchar(100),
  city                 varchar(100) NOT NULL,
  locality             varchar(200),
  pincode              char(6)      CHECK (pincode ~ '^[1-9][0-9]{5}$'),
  address              text,
  survey_number        varchar(200),
  location             geography(Point, 4326),
  location_precision   varchar(20)  CHECK (location_precision IN ('exact', 'street', 'locality', 'city')),
  area_value           numeric(14, 2) CHECK (area_value > 0),
  area_unit            varchar(20)  CHECK (area_unit IN ('sq_ft', 'sq_m', 'sq_yd', 'acre', 'hectare', 'guntha')),
  verification_status  varchar(40)  NOT NULL DEFAULT 'unverified'
                       CHECK (verification_status IN ('unverified', 'pending_review', 'verified', 'rejected', 'disputed')),
  -- Only 'published' rows may reach public search (ARCH §7.4).
  publication_status   varchar(20)  NOT NULL DEFAULT 'draft'
                       CHECK (publication_status IN ('draft', 'published', 'withdrawn', 'restricted')),
  -- Set when this record was merged into another; the survivor is canonical.
  merged_into_id       uuid         REFERENCES assets.assets (id),
  search_vector        tsvector GENERATED ALWAYS AS (
                         setweight(to_tsvector('simple', coalesce(asset_code, '')), 'A') ||
                         setweight(to_tsvector('simple', coalesce(city, '') || ' ' || coalesce(locality, '') || ' ' || coalesce(district, '')), 'A') ||
                         setweight(to_tsvector('simple', coalesce(title, '') || ' ' || coalesce(survey_number, '')), 'B') ||
                         setweight(to_tsvector('simple', coalesce(address, '') || ' ' || coalesce(description, '')), 'C')
                       ) STORED,
  created_at           timestamptz  NOT NULL DEFAULT now(),
  updated_at           timestamptz  NOT NULL DEFAULT now(),
  deleted_at           timestamptz,
  CONSTRAINT assets_area_pair CHECK ((area_value IS NULL) = (area_unit IS NULL)),
  CONSTRAINT assets_not_self_merged CHECK (merged_into_id IS DISTINCT FROM id),
  CONSTRAINT assets_merged_not_published CHECK (merged_into_id IS NULL OR publication_status <> 'published')
);
CREATE TRIGGER assets_updated_at BEFORE UPDATE ON assets.assets
  FOR EACH ROW EXECUTE FUNCTION platform.set_updated_at();
CREATE INDEX assets_location_gix ON assets.assets USING gist (location);
CREATE INDEX assets_search_gin ON assets.assets USING gin (search_vector);
CREATE INDEX assets_published_geo_idx ON assets.assets (state, city, property_type)
  WHERE publication_status = 'published' AND deleted_at IS NULL;
CREATE INDEX assets_address_trgm_idx ON assets.assets USING gin (lower(address) gin_trgm_ops);
CREATE INDEX assets_review_queue_idx ON assets.assets (created_at) WHERE verification_status = 'pending_review';

CREATE TABLE assets.asset_aliases (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id          uuid         NOT NULL REFERENCES assets.assets (id),
  alias_type        varchar(40)  NOT NULL CHECK (alias_type IN (
                      'source_listing_id', 'institution_reference', 'address_variant', 'survey_number', 'title_variant')),
  value             text         NOT NULL,
  -- Lower-cased, whitespace- and punctuation-collapsed form used for matching.
  normalised_value  text         NOT NULL,
  source_record_id  uuid         REFERENCES provenance.source_records (id),
  institution_id    uuid         REFERENCES organisations.institutions (id),
  created_at        timestamptz  NOT NULL DEFAULT now()
);
CREATE INDEX asset_aliases_asset_idx ON assets.asset_aliases (asset_id);
CREATE INDEX asset_aliases_lookup_idx ON assets.asset_aliases (alias_type, normalised_value);
CREATE INDEX asset_aliases_trgm_idx ON assets.asset_aliases USING gin (normalised_value gin_trgm_ops);
-- A source's own listing id identifies exactly one asset.
CREATE UNIQUE INDEX asset_aliases_listing_uq ON assets.asset_aliases (institution_id, normalised_value)
  WHERE alias_type IN ('source_listing_id', 'institution_reference');

CREATE TABLE assets.asset_match_candidates (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id            uuid          NOT NULL REFERENCES assets.assets (id),
  candidate_asset_id  uuid          NOT NULL REFERENCES assets.assets (id),
  score               numeric(5, 4) NOT NULL CHECK (score BETWEEN 0 AND 1),
  signals             jsonb         NOT NULL DEFAULT '{}'::jsonb,   -- e.g. {"address_trgm":0.91,"distance_m":40}
  status              varchar(30)   NOT NULL DEFAULT 'pending'
                      CHECK (status IN ('pending', 'confirmed_duplicate', 'not_duplicate')),
  reviewed_by         uuid          REFERENCES identity.users (id),
  reviewed_at         timestamptz,
  created_at          timestamptz   NOT NULL DEFAULT now(),
  -- Store each pair once, smaller id first.
  CONSTRAINT match_pair_ordered CHECK (asset_id < candidate_asset_id),
  CONSTRAINT match_pair_uq UNIQUE (asset_id, candidate_asset_id)
);
CREATE INDEX asset_match_pending_idx ON assets.asset_match_candidates (score DESC) WHERE status = 'pending';

CREATE TABLE assets.asset_merges (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  surviving_asset_id  uuid         NOT NULL REFERENCES assets.assets (id),
  merged_asset_id     uuid         NOT NULL REFERENCES assets.assets (id),
  match_candidate_id  uuid         REFERENCES assets.asset_match_candidates (id),
  reason              text         NOT NULL,
  -- Full copy of the merged record at merge time, so a merge can be reviewed or reversed.
  merged_snapshot     jsonb        NOT NULL,
  merged_by           uuid         NOT NULL REFERENCES identity.users (id),
  merged_at           timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT merge_distinct CHECK (surviving_asset_id <> merged_asset_id)
);
CREATE TRIGGER asset_merges_append_only BEFORE UPDATE OR DELETE ON assets.asset_merges
  FOR EACH ROW EXECUTE FUNCTION platform.reject_mutation();

GRANT USAGE ON SCHEMA assets TO so_app, so_readonly;
GRANT USAGE ON SEQUENCE assets.asset_code_seq TO so_app;
GRANT SELECT, INSERT, UPDATE ON assets.assets, assets.asset_aliases, assets.asset_match_candidates TO so_app;
GRANT SELECT, INSERT ON assets.asset_merges TO so_app;
GRANT SELECT ON ALL TABLES IN SCHEMA assets TO so_readonly;
-- Borrowers may privately link a case to a public asset, so they may read published assets.
GRANT USAGE ON SCHEMA assets TO so_borrower;
GRANT SELECT (id, asset_code, publication_status) ON assets.assets TO so_borrower;
