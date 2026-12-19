-- 0003 Organisations and institutions.
--
-- institutions  = lenders and sellers named in auction notices (SBI, an ARC...).
--                 Reference data, public.
-- organisations = customer tenants of the Enterprise and Analytics products.
--                 An institution becomes a tenant by linking an organisation.

CREATE TABLE organisations.institutions (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name           varchar(200) NOT NULL,
  short_name     varchar(60),
  type           varchar(30)  NOT NULL CHECK (type IN ('bank', 'nbfc', 'arc', 'hfc', 'cooperative_bank', 'other')),
  website        text,
  created_at     timestamptz  NOT NULL DEFAULT now(),
  updated_at     timestamptz  NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX institutions_name_uq ON organisations.institutions (lower(name));
CREATE TRIGGER institutions_updated_at BEFORE UPDATE ON organisations.institutions
  FOR EACH ROW EXECUTE FUNCTION platform.set_updated_at();

-- Notices spell lender names many ways ("SBI", "State Bank of India, RACPC").
CREATE TABLE organisations.institution_aliases (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id  uuid         NOT NULL REFERENCES organisations.institutions (id) ON DELETE CASCADE,
  alias           varchar(200) NOT NULL,
  created_at      timestamptz  NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX institution_aliases_uq ON organisations.institution_aliases (lower(alias));
CREATE INDEX institution_aliases_trgm_idx ON organisations.institution_aliases USING gin (lower(alias) gin_trgm_ops);

CREATE TABLE organisations.organisations (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name            varchar(200) NOT NULL,
  type            varchar(30)  NOT NULL CHECK (type IN ('lender', 'arc', 'institutional_investor', 'law_firm', 'valuation_firm', 'other')),
  institution_id  uuid         REFERENCES organisations.institutions (id),
  status          varchar(20)  NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'closed')),
  created_at      timestamptz  NOT NULL DEFAULT now(),
  updated_at      timestamptz  NOT NULL DEFAULT now()
);
CREATE TRIGGER organisations_updated_at BEFORE UPDATE ON organisations.organisations
  FOR EACH ROW EXECUTE FUNCTION platform.set_updated_at();

CREATE TABLE organisations.members (
  organisation_id  uuid        NOT NULL REFERENCES organisations.organisations (id) ON DELETE CASCADE,
  user_id          uuid        NOT NULL REFERENCES identity.users (id) ON DELETE CASCADE,
  joined_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organisation_id, user_id)
);
-- A user belongs to at most one tenant, which keeps tenant scoping unambiguous.
CREATE UNIQUE INDEX members_one_tenant_uq ON organisations.members (user_id);

GRANT USAGE ON SCHEMA organisations TO so_app, so_readonly, so_borrower;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA organisations TO so_app;
GRANT DELETE ON organisations.institution_aliases, organisations.members TO so_app;
GRANT SELECT ON organisations.institutions, organisations.institution_aliases TO so_readonly, so_borrower;
