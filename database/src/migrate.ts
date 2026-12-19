import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

export const MIGRATIONS_DIR = fileURLToPath(new URL('../migrations', import.meta.url));
const FILE_PATTERN = /^(\d{4})_([a-z0-9_]+)\.sql$/;
// Arbitrary constant so two deploys never migrate concurrently.
const LOCK_KEY = 4_206_092_002;

export interface Migration {
  version: number;
  name: string;
  file: string;
  sql: string;
  checksum: string;
}

export interface AppliedMigration {
  version: number;
  name: string;
  checksum: string;
  applied_at: Date;
}

export async function loadMigrations(dir = MIGRATIONS_DIR): Promise<Migration[]> {
  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
  const out: Migration[] = [];
  for (const file of files) {
    const m = FILE_PATTERN.exec(file);
    if (!m) throw new Error(`Migration file name must look like 0001_name.sql: ${file}`);
    const sql = await readFile(join(dir, file), 'utf8');
    out.push({
      version: Number(m[1]),
      name: m[2]!,
      file,
      sql,
      checksum: createHash('sha256').update(sql).digest('hex'),
    });
  }
  out.forEach((mig, i) => {
    if (mig.version !== i + 1)
      throw new Error(
        `Migrations must be numbered without gaps; found ${mig.file} at position ${i + 1}`,
      );
  });
  return out;
}

async function ensureLedger(client: pg.ClientBase) {
  await client.query(`CREATE SCHEMA IF NOT EXISTS platform`);
  await client.query(`
    CREATE TABLE IF NOT EXISTS platform.schema_migrations (
      version     integer PRIMARY KEY,
      name        text        NOT NULL,
      checksum    char(64)    NOT NULL,
      applied_at  timestamptz NOT NULL DEFAULT now()
    )`);
}

export async function appliedMigrations(client: pg.ClientBase): Promise<AppliedMigration[]> {
  await ensureLedger(client);
  const { rows } = await client.query<AppliedMigration>(
    `SELECT version, name, checksum, applied_at FROM platform.schema_migrations ORDER BY version`,
  );
  return rows;
}

export interface MigrateOptions {
  /** Login roles to grant the group roles to (e.g. the API's database user). */
  appRoles?: string[];
  log?: (line: string) => void;
}

/**
 * Applies pending migrations in order, each in its own transaction, under an
 * advisory lock. Refuses to run if an applied migration file has been edited.
 */
export async function migrate(
  connectionString: string,
  opts: MigrateOptions = {},
): Promise<number> {
  const log = opts.log ?? (() => undefined);
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_KEY]);
    const migrations = await loadMigrations();
    const applied = new Map((await appliedMigrations(client)).map((a) => [a.version, a]));

    for (const [version, a] of applied) {
      const local = migrations.find((m) => m.version === version);
      if (!local)
        throw new Error(
          `Database has migration ${version} (${a.name}) that is not in this checkout`,
        );
      if (local.checksum !== a.checksum.trim()) {
        throw new Error(
          `Migration ${local.file} was edited after it was applied. Add a new migration instead.`,
        );
      }
    }

    let count = 0;
    for (const m of migrations) {
      if (applied.has(m.version)) continue;
      log(`applying ${m.file}`);
      await client.query('BEGIN');
      try {
        await client.query(m.sql);
        await client.query(
          'INSERT INTO platform.schema_migrations (version, name, checksum) VALUES ($1, $2, $3)',
          [m.version, m.name, m.checksum],
        );
        await client.query('COMMIT');
        count++;
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${m.file} failed: ${(err as Error).message}`, { cause: err });
      }
    }

    for (const role of opts.appRoles ?? []) await grantAppRole(client, role, log);
    return count;
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]).catch(() => undefined);
    await client.end();
  }
}

/**
 * Gives an application login role its group roles. so_borrower is granted
 * without INHERIT, so borrower tables need an explicit SET LOCAL ROLE.
 */
export async function grantAppRole(
  client: pg.ClientBase,
  role: string,
  log: (l: string) => void = () => undefined,
) {
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(role)) throw new Error(`Invalid role name: ${role}`);
  const { rowCount } = await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [role]);
  if (!rowCount) {
    log(`role ${role} does not exist; skipping grants`);
    return;
  }
  await client.query(`GRANT so_app TO ${role}`);
  await client.query(`GRANT so_borrower TO ${role} WITH INHERIT FALSE`);
  log(`granted so_app and so_borrower (no inherit) to ${role}`);
}
