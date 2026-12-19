-- 0007 Borrower domain: a hard privacy boundary (CTO rule 2, ARCH §4.3, §19.1).
--
-- * Only so_borrower and so_borrower_admin can touch this schema. so_app,
--   which serves marketplace and search, has no privileges here at all.
-- * Row-level security limits so_borrower to rows of platform.current_user_id().
-- * so_borrower_admin reads only with app.access_reason set; the API records
--   each such access in audit.events.
-- * Loan account numbers and property addresses are encrypted in the
--   application (AES-256-GCM) before they reach the database.
-- * A case may point at a public asset (linked_asset_id), never the reverse,
--   so nothing on the marketplace side can discover a borrower.

CREATE TABLE borrower.profiles (
  user_id             uuid PRIMARY KEY REFERENCES identity.users (id) ON DELETE CASCADE,
  state               varchar(100),
  city                varchar(100),
  preferred_language  varchar(5)   NOT NULL DEFAULT 'en' CHECK (preferred_language IN ('en', 'hi', 'mr')),
  created_at          timestamptz  NOT NULL DEFAULT now(),
  updated_at          timestamptz  NOT NULL DEFAULT now()
);
CREATE TRIGGER profiles_updated_at BEFORE UPDATE ON borrower.profiles
  FOR EACH ROW EXECUTE FUNCTION platform.set_updated_at();

CREATE TABLE borrower.cases (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  borrower_user_id         uuid           NOT NULL REFERENCES identity.users (id) ON DELETE CASCADE,
  lending_institution_id   uuid           REFERENCES organisations.institutions (id),
  lending_institution_name varchar(200)   NOT NULL,   -- as the borrower wrote it
  loan_type                varchar(30)    NOT NULL CHECK (loan_type IN ('home', 'commercial', 'business', 'other')),
  property_type            varchar(50)    CHECK (property_type IN (
                             'residential', 'commercial', 'industrial', 'land', 'agricultural', 'other')),
  loan_account_ref_enc     bytea,                     -- AES-256-GCM ciphertext
  property_address_enc     bytea,                     -- AES-256-GCM ciphertext
  encryption_key_id        varchar(64),               -- which key encrypted the fields above
  outstanding_amount       numeric(16, 2) CHECK (outstanding_amount >= 0),
  emi_amount               numeric(16, 2) CHECK (emi_amount >= 0),
  default_period_months    integer        CHECK (default_period_months >= 0),
  property_city            varchar(100),
  case_stage               varchar(50)    NOT NULL DEFAULT 'unknown' CHECK (case_stage IN (
                             'pre_npa', 'npa_declared', 'demand_notice_13_2', 'objection_13_3a',
                             'possession_notice_13_4', 'physical_possession', 'auction_notice',
                             'auction_held', 'drt_proceedings', 'drat_proceedings', 'settled', 'closed', 'unknown')),
  -- PRD §4.4: user-reported information is kept distinct from verified information.
  case_stage_origin        varchar(20)    NOT NULL DEFAULT 'user_reported'
                           CHECK (case_stage_origin IN ('user_reported', 'document_derived', 'verified')),
  amounts_origin           varchar(20)    NOT NULL DEFAULT 'user_reported'
                           CHECK (amounts_origin IN ('user_reported', 'document_derived', 'verified')),
  linked_asset_id          uuid           REFERENCES assets.assets (id),
  created_at               timestamptz    NOT NULL DEFAULT now(),
  updated_at               timestamptz    NOT NULL DEFAULT now(),
  deleted_at               timestamptz,
  CONSTRAINT cases_encryption_key_present CHECK (
    (loan_account_ref_enc IS NULL AND property_address_enc IS NULL) OR encryption_key_id IS NOT NULL
  )
);
CREATE TRIGGER cases_updated_at BEFORE UPDATE ON borrower.cases
  FOR EACH ROW EXECUTE FUNCTION platform.set_updated_at();
CREATE INDEX cases_borrower_idx ON borrower.cases (borrower_user_id) WHERE deleted_at IS NULL;

ALTER TABLE borrower.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE borrower.cases ENABLE ROW LEVEL SECURITY;

CREATE POLICY profiles_owner ON borrower.profiles FOR ALL TO so_borrower
  USING (user_id = platform.current_user_id())
  WITH CHECK (user_id = platform.current_user_id());

CREATE POLICY cases_owner ON borrower.cases FOR ALL TO so_borrower
  USING (borrower_user_id = platform.current_user_id())
  WITH CHECK (borrower_user_id = platform.current_user_id());

CREATE POLICY profiles_admin_read ON borrower.profiles FOR SELECT TO so_borrower_admin
  USING (coalesce(current_setting('app.access_reason', true), '') <> '');

CREATE POLICY cases_admin_read ON borrower.cases FOR SELECT TO so_borrower_admin
  USING (coalesce(current_setting('app.access_reason', true), '') <> '');

GRANT USAGE ON SCHEMA borrower TO so_borrower, so_borrower_admin;
GRANT SELECT, INSERT, UPDATE ON borrower.profiles, borrower.cases TO so_borrower;
GRANT SELECT ON borrower.profiles, borrower.cases TO so_borrower_admin;
-- Explicitly nothing for so_app or so_readonly.
REVOKE ALL ON ALL TABLES IN SCHEMA borrower FROM so_app, so_readonly;
