-- 0004 Source provenance (CTO rule 3: "the platform publishes with evidence").
-- Every important fact points to the record it came from and how it was read.

CREATE TABLE provenance.source_records (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_name         varchar(200) NOT NULL,
  source_type         varchar(50)  NOT NULL CHECK (source_type IN (
                        'bank_website', 'auction_platform', 'newspaper', 'court_record',
                        'government_record', 'partner_api', 'manual_entry', 'user_upload')),
  source_url          text,
  institution_id      uuid         REFERENCES organisations.institutions (id),
  connector           varchar(100),             -- e.g. banks/sbi
  connector_version   varchar(40),
  -- Object-storage key of the retrieved file (S3). Binaries never live in Postgres.
  storage_key         text,
  content_type        varchar(100),
  checksum_sha256     char(64),
  retrieved_at        timestamptz  NOT NULL,
  created_at          timestamptz  NOT NULL DEFAULT now()
);
-- The same file fetched twice is one source record (ARCH §21.3 scenario 6).
CREATE UNIQUE INDEX source_records_checksum_uq ON provenance.source_records (checksum_sha256) WHERE checksum_sha256 IS NOT NULL;
CREATE INDEX source_records_institution_idx ON provenance.source_records (institution_id, retrieved_at DESC);

-- Field-level evidence. entity_type/entity_id is polymorphic on purpose so any
-- domain (assets, auction versions, institutions, later reports) can cite it.
CREATE TABLE provenance.field_evidence (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type          varchar(50)  NOT NULL CHECK (entity_type IN ('asset', 'auction_event_version', 'institution')),
  entity_id            uuid         NOT NULL,
  field_name           varchar(100) NOT NULL,
  value_text           text,
  source_record_id     uuid         NOT NULL REFERENCES provenance.source_records (id),
  evidence_text        text,                     -- the quoted span from the source
  page_number          integer,
  extraction_method    varchar(20)  NOT NULL CHECK (extraction_method IN ('manual', 'rule', 'ocr', 'ai', 'api')),
  confidence           numeric(4, 3) CHECK (confidence BETWEEN 0 AND 1),
  verification_status  varchar(40)  NOT NULL DEFAULT 'pending_review'
                       CHECK (verification_status IN ('unverified', 'pending_review', 'verified', 'rejected', 'disputed')),
  reviewed_by          uuid         REFERENCES identity.users (id),
  reviewed_at          timestamptz,
  review_note          text,
  created_at           timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT field_evidence_review_complete CHECK (
    (verification_status IN ('verified', 'rejected')) = (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)
  )
);
CREATE INDEX field_evidence_entity_idx ON provenance.field_evidence (entity_type, entity_id, field_name);
CREATE INDEX field_evidence_review_queue_idx ON provenance.field_evidence (created_at) WHERE verification_status = 'pending_review';

GRANT USAGE ON SCHEMA provenance TO so_app, so_readonly;
GRANT SELECT, INSERT ON provenance.source_records TO so_app;
GRANT SELECT, INSERT, UPDATE ON provenance.field_evidence TO so_app;
GRANT SELECT ON ALL TABLES IN SCHEMA provenance TO so_readonly;
