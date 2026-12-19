import { describe, expect, it } from 'vitest';
import { loadMigrations } from '../../src/migrate.js';

describe('migration files', () => {
  it('are numbered contiguously and checksummed', async () => {
    const migrations = await loadMigrations();
    expect(migrations.length).toBeGreaterThan(0);
    migrations.forEach((m, i) => {
      expect(m.version).toBe(i + 1);
      expect(m.checksum).toMatch(/^[0-9a-f]{64}$/);
    });
  });

  it('never grant borrower tables to the general application role', async () => {
    const all = (await loadMigrations()).map((m) => m.sql).join('\n');
    const grants = all.match(/GRANT[^;]+ON[^;]*borrower\.[^;]+TO[^;]+;/gi) ?? [];
    for (const g of grants) expect(g).not.toMatch(/\bso_app\b|\bso_readonly\b/);
  });
});
