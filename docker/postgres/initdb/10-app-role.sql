-- Local development only: the API's login role. Migrations create the group
-- roles and `pnpm db:migrate` (DATABASE_APP_ROLE=sarfaesi_api) grants them.
CREATE ROLE sarfaesi_api LOGIN PASSWORD 'sarfaesi_api';
