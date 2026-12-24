import 'reflect-metadata';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplicationContext } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import {
  BAANKNET_DESCRIPTOR,
  mapBaanknetAuction,
  type BaanknetAuction,
} from '../src/modules/integrations/auction-platforms/baanknet/baanknet.connector.js';
import type {
  ConnectorDescriptor,
  ListingSnapshot,
} from '../src/modules/integrations/connector.js';
import { IngestionService } from '../src/modules/ingestion/pipeline/ingestion.service.js';
import { buildPdf, SALE_NOTICE_PAGES } from './fixtures/ingestion/sale-notice.js';
import { setupTestDatabase } from './setup-db.js';

/**
 * Runs the real pipeline over synthetic BAANKNET listings against a migrated
 * database, as the least-privilege app role. No network: documents come from
 * an in-memory fetcher, and the live connectors stay blocked by the gate.
 */
let app: INestApplicationContext;
let db: Awaited<ReturnType<typeof setupTestDatabase>>;
let ingestion: IngestionService;
let storeDir: string;

const raw = JSON.parse(
  await readFile(new URL('./fixtures/ingestion/baanknet-listing.json', import.meta.url), 'utf8'),
) as {
  data: { data: Array<{ _source: BaanknetAuction }> };
};
const sources = raw.data.data.map((h) => h._source);
const notice = buildPdf(SALE_NOTICE_PAGES);
const fetchDoc = async () => notice;

/** Same listing with some source fields changed. */
const variant = (i: number, patch: Partial<BaanknetAuction>): ListingSnapshot =>
  mapBaanknetAuction({ ...sources[i]!, ...patch } as BaanknetAuction);

/** BAANKNET's code for a cancelled auction is not confirmed, so the test sets the mapped field. */
const cancelled = (l: ListingSnapshot): ListingSnapshot => ({
  ...l,
  fields: {
    ...l.fields,
    auctionStatus: {
      value: 'cancelled',
      evidence: 'auctionStatus: cancelled',
      method: 'api',
      confidence: 0.95,
    },
  },
});

beforeAll(async () => {
  db = await setupTestDatabase();
  storeDir = await mkdtemp(join(tmpdir(), 'so-ingest-'));
  Object.assign(process.env, {
    NODE_ENV: 'test',
    DATABASE_URL: db.appUrl,
    JWT_ACCESS_SECRET: 'test-access-secret-0123456789abcdefghijklmnop',
    OTP_HMAC_SECRET: 'test-otp-secret-0123456789abcdefghijklmnopqrs',
    FIELD_ENCRYPTION_KEYS: `t1:${Buffer.alloc(32, 9).toString('base64')}`,
    FIELD_ENCRYPTION_ACTIVE_KEY_ID: 't1',
    DOCUMENT_STORE_DRIVER: 'local',
    DOCUMENT_STORE_DIR: storeDir,
    AI_DRIVER: 'none',
    OCR_DRIVER: 'none',
    INGESTION_ENABLED_CONNECTORS: BAANKNET_DESCRIPTOR.id,
  });
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication({ logger: false });
  await app.init();
  ingestion = app.get(IngestionService);
});

afterAll(async () => {
  await app?.close();
  await db?.drop();
  if (storeDir) await rm(storeDir, { recursive: true, force: true });
});

const q = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  (await db.owner.query(sql, params)).rows as T[];

const eventFor = async (ref: string) =>
  (
    await q<{ id: string }>(
      `SELECT id FROM auctions.auction_events WHERE source_auction_ref = $1`,
      [ref],
    )
  )[0]!.id;

describe('compliance gate', () => {
  it('blocks BAANKNET even when listed in the env, because no written permission is recorded', async () => {
    const run = await ingestion.runConnector(BAANKNET_DESCRIPTOR.id, 'manual');
    expect(run.status).toBe('blocked');
    expect(run.blockedReason).toMatch(/permission/i);
    const [row] = await q<{ status: string }>(
      `SELECT status FROM ingestion.connector_runs WHERE id = $1`,
      [run.runId],
    );
    expect(row!.status).toBe('blocked');
  });
});

describe('first ingestion', () => {
  it('creates assets, auction events and evidence from the listings and the sale notice', async () => {
    const run = await ingestion.ingestSnapshots(
      BAANKNET_DESCRIPTOR,
      sources.map(mapBaanknetAuction),
      fetchDoc,
    );
    expect(run).toMatchObject({
      status: 'succeeded',
      counts: { seen: 2, new: 2, documents: 1, failed: 0 },
    });

    const assets = await q<{
      city: string;
      property_type: string;
      address: string;
      publication_status: string;
    }>(`SELECT city, property_type, address, publication_status FROM assets.assets ORDER BY city`);
    expect(assets.map((a) => a.city)).toEqual(['Nashik', 'Pune']);
    expect(assets.every((a) => a.publication_status === 'draft')).toBe(true);

    const versions = await q<{ version: number; reserve_price: string }>(
      `SELECT v.version, v.reserve_price FROM auctions.auction_event_versions v
         JOIN auctions.auction_events e ON e.id = v.auction_event_id
        WHERE e.source_auction_ref = 'baanknet:auction:900001'`,
    );
    expect(versions).toHaveLength(1);
    expect(Number(versions[0]!.reserve_price)).toBe(5_500_000);

    const outbox = await q<{ type: string }>(
      `SELECT event_type AS type FROM platform.outbox_events ORDER BY occurred_at`,
    );
    expect(outbox.filter((o) => o.type === 'AUCTION_DISCOVERED')).toHaveLength(2);

    const evidence = await q<{ field_name: string; extraction_method: string }>(
      `SELECT field_name, extraction_method FROM provenance.field_evidence`,
    );
    expect(
      evidence.some((e) => e.field_name === 'reserve_price' && e.extraction_method === 'api'),
    ).toBe(true);
  });

  it('keeps borrower identity out of the asset, the stored listing and the evidence', async () => {
    const assets = await q<{ address: string }>(`SELECT address FROM assets.assets`);
    for (const a of assets) expect(a.address).not.toMatch(/test borrower|test parent/i);
    const evidence = await q<{ evidence: string }>(
      `SELECT coalesce(evidence_text, '') AS evidence FROM provenance.field_evidence`,
    );
    for (const e of evidence) expect(e.evidence).not.toMatch(/test borrower|98765|ABCPT1234Q/i);
    const stored = await q<{ storage_key: string }>(
      `SELECT storage_key FROM provenance.source_records WHERE content_type = 'application/json'`,
    );
    for (const s of stored) {
      const body = await readFile(join(storeDir, s.storage_key), 'utf8');
      expect(body).not.toMatch(/TEST BORROWER|9000000001|INSPECTION CONTACT/);
    }
  });

  it('stores the sale notice once, by checksum, with its text and rule extraction', async () => {
    const docs = await q<{
      scan_status: string;
      text_method: string;
      document_kind: string | null;
    }>(`SELECT scan_status, text_method, document_kind FROM ingestion.documents`);
    expect(docs).toHaveLength(1);
    expect(docs[0]).toMatchObject({ scan_status: 'not_scanned', text_method: 'text_layer' });
    const extractions = await q<{ extractor: string }>(
      `SELECT extractor FROM ingestion.extractions`,
    );
    expect(extractions.map((e) => e.extractor)).toContain('rule');
  });
});

describe('change monitoring', () => {
  it('ignores a listing that has not changed', async () => {
    const run = await ingestion.ingestSnapshots(
      BAANKNET_DESCRIPTOR,
      sources.map(mapBaanknetAuction),
      fetchDoc,
    );
    expect(run.counts).toMatchObject({ unchanged: 2, new: 0, changed: 0 });
    const event = await eventFor('baanknet:auction:900001');
    const [v] = await q<{ n: string }>(
      `SELECT count(*) AS n FROM auctions.auction_event_versions WHERE auction_event_id = $1`,
      [event],
    );
    expect(Number(v!.n)).toBe(1);
  });

  it('appends a new version when the reserve price drops, and never edits the old one', async () => {
    const run = await ingestion.ingestSnapshots(
      BAANKNET_DESCRIPTOR,
      [variant(0, { reservePrice: 5_000_000 }), mapBaanknetAuction(sources[1]!)],
      fetchDoc,
    );
    expect(run.counts).toMatchObject({ changed: 1, unchanged: 1 });
    const event = await eventFor('baanknet:auction:900001');
    const versions = await q<{
      version: number;
      reserve_price: string;
      change_reason: string | null;
    }>(
      `SELECT version, reserve_price, change_reason FROM auctions.auction_event_versions
        WHERE auction_event_id = $1 ORDER BY version`,
      [event],
    );
    expect(versions.map((v) => [v.version, Number(v.reserve_price)])).toEqual([
      [1, 5_500_000],
      [2, 5_000_000],
    ]);
    const outbox = await q<{ type: string }>(
      `SELECT event_type FROM platform.outbox_events WHERE event_type = 'AUCTION_UPDATED'`,
    );
    expect(outbox).toHaveLength(1);
  });

  it('records a cancellation as a new version and a cancelled event', async () => {
    await ingestion.ingestSnapshots(
      BAANKNET_DESCRIPTOR,
      [cancelled(variant(0, { reservePrice: 5_000_000 })), mapBaanknetAuction(sources[1]!)],
      fetchDoc,
    );
    const event = await eventFor('baanknet:auction:900001');
    const [latest] = await q<{ auction_status: string; version: number }>(
      `SELECT auction_status, version FROM auctions.auction_events_current WHERE id = $1`,
      [event],
    );
    expect(latest!.auction_status).toBe('cancelled');
    const outbox = await q<{ type: string }>(
      `SELECT event_type FROM platform.outbox_events WHERE event_type = 'AUCTION_CANCELLED'`,
    );
    expect(outbox).toHaveLength(1);
  });

  it('marks a listing removed after two complete runs without it, and asks a person why', async () => {
    const onlyPune = [cancelled(variant(0, { reservePrice: 5_000_000 }))];
    await ingestion.ingestSnapshots(BAANKNET_DESCRIPTOR, onlyPune, fetchDoc);
    let [nashik] = await q<{ status: string }>(
      `SELECT status FROM ingestion.source_listings WHERE external_id = 'auction:900002'`,
    );
    expect(nashik!.status).toBe('active');

    const run = await ingestion.ingestSnapshots(BAANKNET_DESCRIPTOR, onlyPune, fetchDoc);
    expect(run.counts.removed).toBe(1);
    [nashik] = await q<{ status: string }>(
      `SELECT status FROM ingestion.source_listings WHERE external_id = 'auction:900002'`,
    );
    expect(nashik!.status).toBe('removed');
    const flags = await q<{ kind: string }>(
      `SELECT kind FROM ingestion.review_flags WHERE kind = 'listing_removed' AND resolved_at IS NULL`,
    );
    expect(flags).toHaveLength(1);
  });

  it('does not count a partial run as a miss', async () => {
    const before = await q<{ missed_runs: number }>(
      `SELECT missed_runs FROM ingestion.source_listings WHERE external_id = 'auction:900001'`,
    );
    await ingestion.ingestSnapshots(BAANKNET_DESCRIPTOR, [], fetchDoc, { complete: false });
    const after = await q<{ missed_runs: number }>(
      `SELECT missed_runs FROM ingestion.source_listings WHERE external_id = 'auction:900001'`,
    );
    expect(after[0]!.missed_runs).toBe(before[0]!.missed_runs);
  });
});

describe('duplicate detection', () => {
  it('queues the same flat seen through another source for review instead of merging it', async () => {
    const otherSource: ConnectorDescriptor = {
      ...BAANKNET_DESCRIPTOR,
      id: 'example-bank-site',
      displayName: 'Example bank site',
    };
    const listing = mapBaanknetAuction({
      ...sources[0]!,
      auctionId: 910001,
      propertyDetailId: 710001,
      propertyBankName: 'Example Co-operative Bank',
      address:
        'Flat 302, 3rd floor, Sunrise Residency, S. No. 45/2, Camp, Pune 411001, 950 sq ft carpet',
      auctionDocuments: [],
    } as BaanknetAuction);
    await ingestion.ingestSnapshots(
      otherSource,
      [{ ...listing, connectorId: otherSource.id }],
      fetchDoc,
    );

    const assets = await q<{ id: string }>(`SELECT id FROM assets.assets WHERE city = 'Pune'`);
    expect(assets).toHaveLength(2);
    const candidates = await q<{ status: string; score: string }>(
      `SELECT status, score FROM assets.asset_match_candidates`,
    );
    expect(candidates).toHaveLength(1);
    expect(candidates[0]!.status).toBe('pending');
    expect(Number(candidates[0]!.score)).toBeGreaterThanOrEqual(0.55);
  });
});
