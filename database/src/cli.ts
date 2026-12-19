import pg from 'pg';
import { appliedMigrations, loadMigrations, migrate } from './migrate.js';
import { seed } from './seed.js';

const url = process.env.DATABASE_ADMIN_URL ?? process.env.DATABASE_URL;
if (!url) {
  console.error('Set DATABASE_ADMIN_URL (migration owner) or DATABASE_URL.');
  process.exit(1);
}
const appRoles = (process.env.DATABASE_APP_ROLE ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const log = (line: string) => process.stdout.write(`${line}\n`);

async function status() {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const applied = new Set((await appliedMigrations(client)).map((a) => a.version));
    for (const m of await loadMigrations())
      log(`${applied.has(m.version) ? 'applied' : 'pending'}  ${m.file}`);
  } finally {
    await client.end();
  }
}

const command = process.argv[2];
try {
  if (command === 'migrate') log(`${await migrate(url, { appRoles, log })} migration(s) applied`);
  else if (command === 'status') await status();
  else if (command === 'seed') await seed(url, log);
  else throw new Error(`Unknown command "${command}". Use migrate, status or seed.`);
} catch (err) {
  console.error((err as Error).message);
  process.exit(1);
}
