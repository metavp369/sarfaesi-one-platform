import { randomBytes } from 'node:crypto';
import { grantAppRole, migrate } from '@sarfaesi/database';
import pg from 'pg';

const adminUrl =
  process.env.DATABASE_ADMIN_URL ?? 'postgres://postgres:postgres@localhost:5432/postgres';
const APP_ROLE = 'so_api_test';
const APP_PASSWORD = 'so_api_test';

const withDb = (url: string, db: string, creds?: [string, string]) => {
  const u = new URL(url);
  u.pathname = `/${db}`;
  if (creds) [u.username, u.password] = creds;
  return u.toString();
};

/**
 * Fresh migrated database plus a NON-superuser login role that holds only the
 * group roles production uses, so missing GRANTs fail the tests.
 */
export async function setupTestDatabase() {
  const name = `so_api_${randomBytes(4).toString('hex')}`;
  const root = new pg.Client({ connectionString: adminUrl });
  await root.connect();
  await root.query(`CREATE DATABASE ${name}`);
  // Test files run in parallel, so two can race to create the shared role.
  await root.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${APP_ROLE}') THEN
        CREATE ROLE ${APP_ROLE} LOGIN PASSWORD '${APP_PASSWORD}';
      END IF;
    EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL;
    END $$`);
  await root.end();

  const ownerUrl = withDb(adminUrl, name);
  await migrate(ownerUrl);
  const owner = new pg.Pool({ connectionString: ownerUrl, max: 2 });
  const c = await owner.connect();
  await grantAppRole(c, APP_ROLE);
  c.release();

  return {
    appUrl: withDb(adminUrl, name, [APP_ROLE, APP_PASSWORD]),
    owner,
    async drop() {
      await owner.end();
      const r = new pg.Client({ connectionString: adminUrl });
      await r.connect();
      await r.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await r.end();
    },
  };
}
