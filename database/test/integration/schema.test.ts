import { ROLES } from '@sarfaesi/shared-types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadMigrations, migrate } from '../../src/migrate.js';
import { asRole, createTestDatabase } from './harness.js';

let db: Awaited<ReturnType<typeof createTestDatabase>>;
let userA: string;
let userB: string;
let institutionId: string;
let assetId: string;

beforeAll(async () => {
  db = await createTestDatabase();
  const users = await db.pool.query<{ id: string }>(
    `INSERT INTO identity.users (full_name, mobile) VALUES ('A', '+919800000001'), ('B', '+919800000002') RETURNING id`,
  );
  userA = users.rows[0]!.id;
  userB = users.rows[1]!.id;
  const inst = await db.pool.query<{ id: string }>(
    `INSERT INTO organisations.institutions (name, type) VALUES ('Test Bank', 'bank') RETURNING id`,
  );
  institutionId = inst.rows[0]!.id;
  const asset = await db.pool.query<{ id: string }>(
    `INSERT INTO assets.assets (property_type, state, city, locality, address, location, publication_status)
     VALUES ('residential', 'Maharashtra', 'Pune', 'Kothrud', 'Flat 4, Sunrise CHS, Paud Road',
             ST_SetSRID(ST_MakePoint(73.8077, 18.5074), 4326)::geography, 'published')
     RETURNING id`,
  );
  assetId = asset.rows[0]!.id;
});

afterAll(async () => {
  await db?.drop();
});

describe('migrations', () => {
  it('are idempotent', async () => {
    await expect(migrate(db.url)).resolves.toBe(0);
  });

  it('seed the same roles as the shared RBAC catalogue', async () => {
    const { rows } = await db.pool.query<{ name: string }>(
      'SELECT name FROM identity.roles ORDER BY name',
    );
    expect(rows.map((r) => r.name)).toEqual([...ROLES].sort());
  });

  it('refuse to run when an applied migration was edited', async () => {
    const original = (await loadMigrations())[0]!.checksum;
    await db.pool.query(
      `UPDATE platform.schema_migrations SET checksum = repeat('0', 64) WHERE version = 1`,
    );
    try {
      await expect(migrate(db.url)).rejects.toThrow(/edited after it was applied/);
    } finally {
      await db.pool.query(`UPDATE platform.schema_migrations SET checksum = $1 WHERE version = 1`, [
        original,
      ]);
    }
  });
});

describe('borrower privacy boundary (ARCH §21.3 scenarios 1 and 2)', () => {
  it('denies the application role any access to borrower tables', async () => {
    await expect(
      asRole(db.pool, 'so_app', { 'app.user_id': userA }, (c) =>
        c.query('SELECT * FROM borrower.cases'),
      ),
    ).rejects.toThrow(/permission denied/);
  });

  it('lets a borrower see only their own cases', async () => {
    await db.pool.query(
      `INSERT INTO borrower.cases (borrower_user_id, lending_institution_name, loan_type)
       VALUES ($1, 'Test Bank', 'home'), ($2, 'Test Bank', 'business')`,
      [userA, userB],
    );
    const rows = await asRole(
      db.pool,
      'so_borrower',
      { 'app.user_id': userA },
      async (c) =>
        (await c.query<{ borrower_user_id: string }>('SELECT borrower_user_id FROM borrower.cases'))
          .rows,
    );
    expect(rows).toEqual([{ borrower_user_id: userA }]);
  });

  it('sees nothing when no user context is set', async () => {
    const rows = await asRole(
      db.pool,
      'so_borrower',
      {},
      async (c) => (await c.query('SELECT 1 FROM borrower.cases')).rows,
    );
    expect(rows).toHaveLength(0);
  });

  it("refuses to create a case in someone else's name", async () => {
    await expect(
      asRole(db.pool, 'so_borrower', { 'app.user_id': userA }, (c) =>
        c.query(
          `INSERT INTO borrower.cases (borrower_user_id, lending_institution_name, loan_type) VALUES ($1, 'X', 'home')`,
          [userB],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it('requires a stated purpose for administrative reads', async () => {
    const without = await asRole(
      db.pool,
      'so_borrower_admin',
      {},
      async (c) => (await c.query('SELECT 1 FROM borrower.cases')).rowCount,
    );
    const withReason = await asRole(
      db.pool,
      'so_borrower_admin',
      { 'app.access_reason': 'grievance #123' },
      async (c) => (await c.query('SELECT 1 FROM borrower.cases')).rowCount,
    );
    expect(without).toBe(0);
    expect(withReason).toBe(2);
  });

  it('stops the readonly analytics role from reaching borrower data', async () => {
    await expect(
      asRole(db.pool, 'so_readonly', {}, (c) => c.query('SELECT * FROM borrower.profiles')),
    ).rejects.toThrow(/permission denied/);
  });
});

describe('auction history (ARCH §5.3, §21.3 scenario 6)', () => {
  it('appends versions in order and never overwrites them', async () => {
    await asRole(db.pool, 'so_app', {}, async (c) => {
      const ev = await c.query<{ id: string }>(
        `INSERT INTO auctions.auction_events (asset_id, institution_id, source_auction_ref) VALUES ($1, $2, 'E-AUC/2027/001') RETURNING id`,
        [assetId, institutionId],
      );
      const id = ev.rows[0]!.id;
      await c.query(
        `INSERT INTO auctions.auction_event_versions (auction_event_id, version, reserve_price, emd_amount, auction_status, auction_starts_at)
         VALUES ($1, 1, 5500000, 550000, 'upcoming', '2027-01-15T05:30:00Z')`,
        [id],
      );
      await c.query(
        `INSERT INTO auctions.auction_event_versions (auction_event_id, version, reserve_price, emd_amount, auction_status, change_reason)
         VALUES ($1, 2, 5000000, 500000, 'postponed', 'Reserve price reduced')`,
        [id],
      );
      const current = await c.query(
        `SELECT version, reserve_price, auction_status FROM auctions.auction_events_current WHERE id = $1`,
        [id],
      );
      expect(current.rows[0]).toMatchObject({
        version: 2,
        reserve_price: '5000000.00',
        auction_status: 'postponed',
      });

      await c.query('SAVEPOINT s');
      await expect(
        c.query(
          `UPDATE auctions.auction_event_versions SET reserve_price = 1 WHERE auction_event_id = $1`,
          [id],
        ),
      ).rejects.toThrow();
      await c.query('ROLLBACK TO SAVEPOINT s');
      await expect(
        c.query(
          `INSERT INTO auctions.auction_event_versions (auction_event_id, version, auction_status) VALUES ($1, 5, 'cancelled')`,
          [id],
        ),
      ).rejects.toThrow(/expects version 3/);
    });
  });

  it('blocks updates to history even for the database owner', async () => {
    const ev = await db.pool.query<{ id: string }>(
      `INSERT INTO auctions.auction_events (asset_id, institution_id) VALUES ($1, $2) RETURNING id`,
      [assetId, institutionId],
    );
    await db.pool.query(
      `INSERT INTO auctions.auction_event_versions (auction_event_id, version, auction_status) VALUES ($1, 1, 'announced')`,
      [ev.rows[0]!.id],
    );
    await expect(
      db.pool.query(`DELETE FROM auctions.auction_event_versions WHERE auction_event_id = $1`, [
        ev.rows[0]!.id,
      ]),
    ).rejects.toThrow(/append-only/);
  });

  it('rejects a duplicate notice for the same lender reference', async () => {
    await db.pool.query(
      `INSERT INTO auctions.auction_events (asset_id, institution_id, source_auction_ref) VALUES ($1, $2, 'DUP-1')`,
      [assetId, institutionId],
    );
    await expect(
      db.pool.query(
        `INSERT INTO auctions.auction_events (asset_id, institution_id, source_auction_ref) VALUES ($1, $2, 'dup-1')`,
        [assetId, institutionId],
      ),
    ).rejects.toThrow(/duplicate key/);
  });
});

describe('audit log', () => {
  it('is append-only for the application', async () => {
    await asRole(db.pool, 'so_app', {}, async (c) => {
      await c.query(`INSERT INTO audit.events (action, actor_user_id) VALUES ('auth.login', $1)`, [
        userA,
      ]);
      await expect(c.query(`UPDATE audit.events SET action = 'x'`)).rejects.toThrow();
    });
  });

  it('requires a purpose on administrative reads of sensitive data', async () => {
    await expect(
      db.pool.query(`INSERT INTO audit.events (action) VALUES ('borrower_case.admin_read')`),
    ).rejects.toThrow(/audit_sensitive_has_purpose/);
  });
});

describe('provenance', () => {
  it('requires a reviewer for verified evidence', async () => {
    const src = await db.pool.query<{ id: string }>(
      `INSERT INTO provenance.source_records (source_name, source_type, retrieved_at) VALUES ('Test Bank site', 'bank_website', now()) RETURNING id`,
    );
    await expect(
      db.pool.query(
        `INSERT INTO provenance.field_evidence (entity_type, entity_id, field_name, source_record_id, extraction_method, verification_status)
         VALUES ('asset', $1, 'city', $2, 'ai', 'verified')`,
        [assetId, src.rows[0]!.id],
      ),
    ).rejects.toThrow(/field_evidence_review_complete/);
  });
});

describe('spatial, text and vector search', () => {
  it('finds assets by distance and full text', async () => {
    const near = await db.pool.query(
      `SELECT asset_code FROM assets.assets
        WHERE ST_DWithin(location, ST_SetSRID(ST_MakePoint(73.81, 18.51), 4326)::geography, 2000)`,
    );
    expect(near.rowCount).toBe(1);
    const text = await db.pool.query(
      `SELECT asset_code FROM assets.assets WHERE search_vector @@ plainto_tsquery('simple', 'kothrud pune')`,
    );
    expect(text.rowCount).toBe(1);
  });

  it('stores and ranks legal embeddings with pgvector', async () => {
    const src = await db.pool.query<{ id: string }>(
      `INSERT INTO legal.sources (source_type, title) VALUES ('statute', 'SARFAESI Act 2002') RETURNING id`,
    );
    const vec = (hot: number) =>
      `[${Array.from({ length: 1024 }, (_, i) => (i === hot ? 1 : 0)).join(',')}]`;
    await db.pool.query(
      `INSERT INTO legal.chunks (source_id, chunk_index, section_ref, content, embedding)
       VALUES ($1, 0, '13(2)', 'Demand notice of sixty days', $2), ($1, 1, '13(4)', 'Measures on failure to pay', $3)`,
      [src.rows[0]!.id, vec(0), vec(1)],
    );
    const { rows } = await db.pool.query<{ section_ref: string }>(
      `SELECT section_ref FROM legal.chunks ORDER BY embedding <=> $1 LIMIT 1`,
      [vec(1)],
    );
    expect(rows[0]!.section_ref).toBe('13(4)');
  });
});
