import { Inject, Injectable, Logger, NotImplementedException } from '@nestjs/common';
import { ENV } from '../../../config/config.module.js';
import type { Env } from '../../../config/env.js';
import {
  AI_PROVIDER,
  type AIProvider,
  type DocumentKind,
} from '../../../infrastructure/ai/ai-provider.port.js';
import { redactPii } from '../../../infrastructure/ai/pii-redactor.js';
import { DatabaseService, type Tx } from '../../../infrastructure/database/database.service.js';
import { OutboxService } from '../../../infrastructure/outbox/outbox.service.js';
import type {
  ConnectorDescriptor,
  DocumentRef,
  FieldName,
  FieldReading,
  ListingSnapshot,
  PartialFields,
  SourceConnector,
} from '../../integrations/connector.js';
import {
  PoliteHttpClient,
  SourceRefusedError,
} from '../../integrations/http/polite-http-client.js';
import { normaliseForMatch, stripPersonalReferences } from '../../integrations/normalise/values.js';
import { ConnectorRegistry } from '../../integrations/registry.js';
import { checkDocument, MALWARE_SCANNER, type MalwareScanner } from '../documents/file-check.js';
import { extractPageText, OCR_PROVIDER, type OcrProvider } from '../documents/text-extraction.js';
import { mergeReadings, readingsFromAi, type Conflict } from '../extraction/merge.js';
import { classifyByRules, extractByRules } from '../extraction/rule-extractor.js';
import { queueDuplicateSuspects } from '../matching/asset-matcher.js';
import {
  DOCUMENT_STORE,
  sha256,
  sourceKey,
  type DocumentStore,
} from '../storage/document-store.js';
import { recordAuctionObservation, stateFromFields } from './auction-versions.js';

export const CONNECTOR_REGISTRY = Symbol('CONNECTOR_REGISTRY');

export type ListingOutcome = 'new' | 'changed' | 'unchanged' | 'failed';
export type RunTrigger = 'schedule' | 'manual' | 'fixture';

export interface RunSummary {
  runId: string;
  connector: string;
  status: 'succeeded' | 'partial' | 'failed' | 'blocked';
  blockedReason?: string;
  complete: boolean;
  counts: {
    seen: number;
    new: number;
    changed: number;
    unchanged: number;
    removed: number;
    failed: number;
    documents: number;
  };
  errors: Array<{ listing?: string; message: string }>;
}

/** How a listing's documents are fetched. The live path uses the polite client; tests pass recorded files. */
export type DocumentFetcher = (doc: DocumentRef) => Promise<Buffer>;

interface ProcessedDocument {
  ref: DocumentRef;
  sourceRecordId: string | null;
  layers: PartialFields[];
  rejected: string | null;
  kind: DocumentKind | null;
}

/** Fields that live on the asset; the rest describe the auction. */
const ASSET_FIELDS: FieldName[] = [
  'propertyType',
  'title',
  'description',
  'address',
  'locality',
  'city',
  'district',
  'state',
  'pincode',
  'surveyNumber',
  'areaValue',
  'areaUnit',
];
const AUCTION_FIELDS: FieldName[] = [
  'reservePrice',
  'emdAmount',
  'bidIncrement',
  'auctionStartsAt',
  'auctionEndsAt',
  'emdDeadline',
  'inspectionFrom',
  'inspectionTo',
  'possessionStatus',
  'auctionStatus',
  'auctionPlatform',
  'branchName',
  'institutionName',
];
const MATERIAL_FIELDS: FieldName[] = [...ASSET_FIELDS, ...AUCTION_FIELDS];
/** Below this, a key field is sent to an analyst even when nothing contradicts it. */
const LOW_CONFIDENCE = 0.5;
const KEY_FIELDS: FieldName[] = [
  'reservePrice',
  'emdAmount',
  'auctionStartsAt',
  'city',
  'state',
  'propertyType',
];
/** Consecutive complete runs without a listing before it counts as removed. */
const REMOVAL_AFTER_MISSES = 2;

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

/** Hash of what matters about a listing: its material field values and document list. */
export function listingHash(listing: ListingSnapshot): string {
  const material = Object.fromEntries(
    MATERIAL_FIELDS.flatMap((f) => (listing.fields[f] ? [[f, listing.fields[f]!.value]] : [])),
  );
  return sha256(canonical({ material, documents: listing.documents.map((d) => d.url).sort() }));
}

@Injectable()
export class IngestionService {
  private readonly logger = new Logger(IngestionService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly outbox: OutboxService,
    @Inject(ENV) private readonly env: Env,
    @Inject(CONNECTOR_REGISTRY) readonly registry: ConnectorRegistry,
    @Inject(DOCUMENT_STORE) private readonly store: DocumentStore,
    @Inject(OCR_PROVIDER) private readonly ocr: OcrProvider,
    @Inject(MALWARE_SCANNER) private readonly scanner: MalwareScanner,
    @Inject(AI_PROVIDER) private readonly ai: AIProvider,
  ) {}

  /** Runs one connector end to end, if the compliance gate allows it. */
  async runConnector(
    id: string,
    trigger: RunTrigger,
    http?: PoliteHttpClient,
  ): Promise<RunSummary> {
    const connector = this.registry.get(id);
    const decision = this.registry.decide(id);
    if (!connector || !decision.runnable) {
      const reason = decision.runnable ? 'Unknown connector' : decision.reason;
      const runId = await this.db.transaction(async (tx) => {
        const { rows } = await tx.query<{ id: string }>(
          `INSERT INTO ingestion.connector_runs (connector, connector_version, trigger, status, blocked_reason, finished_at)
           VALUES ($1, $2, $3, 'blocked', $4, now()) RETURNING id`,
          [id, connector?.descriptor.version ?? 'unknown', trigger, reason],
        );
        return rows[0]!.id;
      });
      this.logger.warn(`Connector ${id} blocked: ${reason}`);
      return {
        runId,
        connector: id,
        status: 'blocked',
        blockedReason: reason,
        complete: false,
        counts: emptyCounts(),
        errors: [],
      };
    }

    const client =
      http ??
      new PoliteHttpClient({
        minIntervalMs: connector.descriptor.rateLimit.minIntervalMs,
        maxPages: connector.descriptor.rateLimit.maxPagesPerRun,
      });
    return this.collect(connector, trigger, client);
  }

  private async collect(
    connector: SourceConnector,
    trigger: RunTrigger,
    http: PoliteHttpClient,
  ): Promise<RunSummary> {
    const d = connector.descriptor;
    const runId = await this.startRun(d, trigger);
    const counts = emptyCounts();
    const errors: RunSummary['errors'] = [];
    let complete = false;
    const fetchDoc: DocumentFetcher = async (doc) =>
      (await http.get(doc.url, { countsAsPage: false })).body;

    try {
      let cursor: string | null = null;
      do {
        const page = await connector.listPage({ http, now: () => new Date() }, cursor);
        for (const listing of page.listings) {
          const outcome = await this.ingestListing(d, listing, fetchDoc, runId, counts, errors);
          counts.seen++;
          counts[outcome === 'failed' ? 'failed' : outcome]++;
        }
        cursor = page.next;
      } while (cursor);
      complete = true;
    } catch (err) {
      errors.push({ message: (err as Error).message });
      this.logger.error(`Connector ${d.id} stopped: ${(err as Error).message}`);
    }

    if (complete) counts.removed = await this.detectRemovals(d.id, runId);
    const status: RunSummary['status'] = !complete
      ? counts.seen > 0
        ? 'partial'
        : 'failed'
      : counts.failed > 0
        ? 'partial'
        : 'succeeded';
    await this.finishRun(runId, status, complete, counts, errors);
    return { runId, connector: d.id, status, complete, counts, errors };
  }

  /**
   * Feeds recorded listings through the same pipeline as a live run. Used by
   * tests and for replaying a capture after a parser change. Bypasses the
   * network, not the pipeline.
   */
  async ingestSnapshots(
    descriptor: ConnectorDescriptor,
    listings: ListingSnapshot[],
    fetchDoc: DocumentFetcher,
    options: { complete: boolean } = { complete: true },
  ): Promise<RunSummary> {
    const runId = await this.startRun(descriptor, 'fixture');
    const counts = emptyCounts();
    const errors: RunSummary['errors'] = [];
    for (const listing of listings) {
      const outcome = await this.ingestListing(
        descriptor,
        listing,
        fetchDoc,
        runId,
        counts,
        errors,
      );
      counts.seen++;
      counts[outcome === 'failed' ? 'failed' : outcome]++;
    }
    if (options.complete) counts.removed = await this.detectRemovals(descriptor.id, runId);
    const status = counts.failed ? 'partial' : 'succeeded';
    await this.finishRun(runId, status, options.complete, counts, errors);
    return { runId, connector: descriptor.id, status, complete: options.complete, counts, errors };
  }

  private async ingestListing(
    d: ConnectorDescriptor,
    listing: ListingSnapshot,
    fetchDoc: DocumentFetcher,
    runId: string,
    counts: RunSummary['counts'],
    errors: RunSummary['errors'],
  ): Promise<ListingOutcome> {
    try {
      return await this.processListing(d, listing, fetchDoc, counts);
    } catch (err) {
      if (err instanceof SourceRefusedError) throw err;
      this.logger.warn(
        `Listing ${listing.externalId} failed in run ${runId}: ${(err as Error).message}`,
      );
      errors.push({ listing: listing.externalId, message: (err as Error).message });
      return 'failed';
    }
  }

  private async processListing(
    d: ConnectorDescriptor,
    listing: ListingSnapshot,
    fetchDoc: DocumentFetcher,
    counts: RunSummary['counts'],
  ): Promise<ListingOutcome> {
    const hash = listingHash(listing);
    const existing = await this.db.transaction(async (tx) => {
      const { rows } = await tx.query<{
        id: string;
        content_hash: string;
        status: string;
        asset_id: string | null;
        auction_event_id: string | null;
      }>(
        `SELECT id, content_hash, status, asset_id, auction_event_id FROM ingestion.source_listings
          WHERE connector = $1 AND external_id = $2`,
        [d.id, listing.externalId],
      );
      const row = rows[0];
      if (row && row.content_hash === hash && row.status === 'active') {
        await tx.query(
          `UPDATE ingestion.source_listings SET last_seen_at = now(), missed_runs = 0 WHERE id = $1`,
          [row.id],
        );
      }
      return row ?? null;
    });
    if (existing && existing.content_hash === hash && existing.status === 'active')
      return 'unchanged';

    // Slow work (downloads, OCR, AI) happens before the write transaction.
    const listingRecord = await this.storeBlob(
      d,
      Buffer.from(canonical(listing.raw)),
      'application/json',
      listing.sourceUrl,
    );
    const documents: ProcessedDocument[] = [];
    for (const ref of listing.documents) {
      documents.push(await this.processDocument(d, ref, fetchDoc));
      if (documents.at(-1)!.sourceRecordId) counts.documents++;
    }

    const merged = mergeReadings([listing.fields, ...documents.flatMap((doc) => doc.layers)]);
    const fields = merged.fields;
    const sourceRecordFor = (i: number): string => {
      if (i === 0) return listingRecord;
      let n = 1;
      for (const doc of documents) {
        if (i < n + doc.layers.length) return doc.sourceRecordId ?? listingRecord;
        n += doc.layers.length;
      }
      return listingRecord;
    };

    // Owner names inside property descriptions are borrower identity (ARCH §4.3).
    let addressCleaned = false;
    if (fields.address) {
      const cleaned = stripPersonalReferences(
        redactPii(fields.address.value).text.replace(/\[[A-Z]+_\d+\]/g, ''),
      );
      addressCleaned = cleaned.removed || cleaned.text !== fields.address.value;
      fields.address = { ...fields.address, value: cleaned.text };
    }

    return this.db.transaction(async (tx) => {
      const flags: Array<{
        kind: string;
        field?: string;
        details: Record<string, unknown>;
        sourceRecordId?: string;
      }> = [];
      const institutionId = fields.institutionName
        ? await this.resolveInstitution(tx, fields.institutionName.value, listing.institutionType)
        : null;

      // Asset: same source property id or the asset this listing created before; else a new one.
      let assetId = existing?.asset_id ?? null;
      if (!assetId && listing.propertyRef && institutionId) {
        const { rows } = await tx.query<{ asset_id: string }>(
          `SELECT asset_id FROM assets.asset_aliases
            WHERE institution_id = $1 AND alias_type = 'source_listing_id' AND normalised_value = $2`,
          [institutionId, normaliseForMatch(listing.propertyRef)],
        );
        assetId = rows[0]?.asset_id ?? null;
      }
      let assetCreated = false;
      if (!assetId) {
        if (!fields.state || !fields.city) {
          flags.push({
            kind: 'unparsed_listing',
            details: { missing: ['state', 'city'].filter((f) => !fields[f as FieldName]) },
          });
        } else {
          assetId = await this.createAsset(tx, fields);
          assetCreated = true;
        }
      } else {
        await this.refreshDraftAsset(tx, assetId, fields);
      }

      if (assetId) {
        if (listing.propertyRef && institutionId) {
          await tx.query(
            `INSERT INTO assets.asset_aliases (asset_id, alias_type, value, normalised_value, source_record_id, institution_id)
             VALUES ($1, 'source_listing_id', $2, $3, $4, $5)
             ON CONFLICT (institution_id, normalised_value) WHERE alias_type IN ('source_listing_id', 'institution_reference') DO NOTHING`,
            [
              assetId,
              listing.propertyRef,
              normaliseForMatch(listing.propertyRef),
              listingRecord,
              institutionId,
            ],
          );
        }
        if (fields.address && assetCreated) {
          await tx.query(
            `INSERT INTO assets.asset_aliases (asset_id, alias_type, value, normalised_value, source_record_id, institution_id)
             VALUES ($1, 'address_variant', $2, $3, $4, $5)`,
            [
              assetId,
              fields.address.value,
              normaliseForMatch(fields.address.value),
              listingRecord,
              institutionId,
            ],
          );
        }
        if (assetCreated) {
          await queueDuplicateSuspects(tx, {
            id: assetId,
            address: fields.address?.value ?? null,
            pincode: fields.pincode?.value ?? null,
            city: fields.city?.value ?? null,
            surveyNumber: fields.surveyNumber?.value ?? null,
            areaValue: fields.areaValue?.value ?? null,
            areaUnit: fields.areaUnit?.value ?? null,
          });
        }
        for (const r of merged.readings.filter((x) => ASSET_FIELDS.includes(x.field))) {
          const reading =
            r.field === 'address'
              ? { ...r.reading, value: fields.address!.value, evidence: fields.address!.value }
              : r.reading;
          await this.addEvidence(
            tx,
            'asset',
            assetId,
            r.field,
            reading,
            sourceRecordFor(r.sourceIndex),
          );
        }
      }

      // Auction history.
      let auctionEventId = existing?.auction_event_id ?? null;
      if (assetId && institutionId) {
        const result = await recordAuctionObservation(tx, {
          knownEventId: auctionEventId,
          assetId,
          institutionId,
          branchName: fields.branchName?.value ?? null,
          auctionRef: listing.auctionRef,
          officialSourceUrl: listing.sourceUrl,
          sourceRecordId: listingRecord,
          state: stateFromFields(fields),
        });
        auctionEventId = result.auctionEventId;
        if (result.versionId) {
          for (const r of merged.readings.filter((x) => AUCTION_FIELDS.includes(x.field))) {
            await this.addEvidence(
              tx,
              'auction_event_version',
              result.versionId,
              r.field,
              r.reading,
              sourceRecordFor(r.sourceIndex),
            );
          }
        }
        if (result.event) {
          await this.outbox.enqueue(tx, {
            type: result.event,
            aggregateType: 'auction_event',
            aggregateId: result.auctionEventId,
            payload: { assetId, version: result.version, changes: result.changes, connector: d.id },
          });
        }
      } else if (!institutionId) {
        flags.push({ kind: 'unparsed_listing', details: { missing: ['institutionName'] } });
      }

      for (const c of merged.conflicts)
        flags.push({ kind: 'extraction_conflict', field: c.field, details: conflictDetails(c) });
      for (const f of KEY_FIELDS) {
        const r = fields[f] as FieldReading | undefined;
        if (r && r.confidence < LOW_CONFIDENCE)
          flags.push({
            kind: 'low_confidence',
            field: f,
            details: { value: r.value, confidence: r.confidence, evidence: r.evidence },
          });
      }
      if (addressCleaned)
        flags.push({
          kind: 'personal_data_in_address',
          field: 'address',
          details: {
            note: 'Owner or contact details were removed from the address; check nothing remains.',
          },
        });
      for (const doc of documents) {
        if (doc.rejected)
          flags.push({
            kind: 'document_rejected',
            details: { url: doc.ref.url, reason: doc.rejected },
            ...(doc.sourceRecordId ? { sourceRecordId: doc.sourceRecordId } : {}),
          });
      }

      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO ingestion.source_listings
           (connector, external_id, source_url, institution_id, content_hash, latest_source_record_id, asset_id, auction_event_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (connector, external_id) DO UPDATE SET
           source_url = EXCLUDED.source_url,
           institution_id = coalesce(EXCLUDED.institution_id, ingestion.source_listings.institution_id),
           content_hash = EXCLUDED.content_hash,
           latest_source_record_id = EXCLUDED.latest_source_record_id,
           asset_id = coalesce(EXCLUDED.asset_id, ingestion.source_listings.asset_id),
           auction_event_id = coalesce(EXCLUDED.auction_event_id, ingestion.source_listings.auction_event_id),
           status = 'active', missed_runs = 0, removed_at = NULL,
           last_seen_at = now(), last_changed_at = now()
         RETURNING id`,
        [
          d.id,
          listing.externalId,
          listing.sourceUrl,
          institutionId,
          hash,
          listingRecord,
          assetId,
          auctionEventId,
        ],
      );
      const listingId = rows[0]!.id;
      for (const f of flags) {
        await tx.query(
          `INSERT INTO ingestion.review_flags (kind, source_listing_id, source_record_id, asset_id, auction_event_id, field_name, details)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT DO NOTHING`,
          [
            f.kind,
            listingId,
            f.sourceRecordId ?? null,
            assetId,
            auctionEventId,
            f.field ?? null,
            JSON.stringify(f.details),
          ],
        );
      }
      return existing ? 'changed' : 'new';
    });
  }

  /** Download, check, store, read and extract one document. Never throws for a bad file. */
  private async processDocument(
    d: ConnectorDescriptor,
    ref: DocumentRef,
    fetchDoc: DocumentFetcher,
  ): Promise<ProcessedDocument> {
    const body = await fetchDoc(ref);
    const check = checkDocument(body);
    const contentType = check.ok ? check.contentType : 'application/octet-stream';
    const scan = check.ok ? await this.scanner.scan(body) : 'not_scanned';
    const sourceRecordId = await this.storeBlob(d, body, contentType, ref.url);

    const done = await this.db.transaction(async (tx) => {
      const { rows } = await tx.query<{ text_storage_key: string | null; scan_status: string }>(
        `SELECT text_storage_key, scan_status FROM ingestion.documents WHERE source_record_id = $1`,
        [sourceRecordId],
      );
      return rows[0] ?? null;
    });

    const rejected = !check.ok ? check.reason : scan === 'infected' ? 'malware detected' : null;
    if (rejected) {
      await this.db.transaction((tx) =>
        tx.query(
          `INSERT INTO ingestion.documents (source_record_id, byte_size, scan_status, reject_reason, text_method)
           VALUES ($1, $2, 'rejected', $3, 'none') ON CONFLICT (source_record_id) DO NOTHING`,
          [sourceRecordId, body.length, rejected],
        ),
      );
      return { ref, sourceRecordId, layers: [], rejected, kind: null };
    }

    // Same file seen before: reuse its text, but still re-run extraction (cheap
    // rules always; the AI result is reused from ingestion.extractions).
    const storageKey = sourceKey(d.id, sha256(body), contentType);
    let pages: string[];
    let pageCount = 0;
    let method: 'text_layer' | 'ocr' | 'none';
    if (done?.text_storage_key) {
      pages = JSON.parse(
        (await this.store.get(done.text_storage_key)).toString('utf8'),
      ) as string[];
      method = 'text_layer';
    } else {
      const text = await extractPageText({ body, contentType, storageKey }, this.ocr);
      pages = text.pages;
      pageCount = text.pageCount;
      method = text.method;
    }

    const rules = extractByRules(pages);
    const ruleKind = classifyByRules(pages.join('\n'));
    const layers: PartialFields[] = [rules];
    let kind: DocumentKind = ruleKind.kind;
    let kindConfidence = ruleKind.confidence;

    let ai: PartialFields | null = null;
    let aiMeta: {
      model: string | null;
      ms: number;
      usage: { inputTokens: number; outputTokens: number } | null;
      raw: unknown;
    } | null = null;
    const previousAi = await this.db.transaction(async (tx) => {
      const { rows } = await tx.query<{ fields: unknown }>(
        `SELECT fields FROM ingestion.extractions WHERE source_record_id = $1 AND extractor = 'ai' ORDER BY created_at DESC LIMIT 1`,
        [sourceRecordId],
      );
      return rows[0]?.fields as { result?: Parameters<typeof readingsFromAi>[0] } | undefined;
    });
    if (previousAi?.result) {
      ai = readingsFromAi(previousAi.result, pages);
    } else if (pages.some((p) => p.trim().length > 0)) {
      const redactedPages = pages.map((p) => redactPii(p).text);
      const started = Date.now();
      try {
        const result = await this.ai.extractFields({
          text: redactedPages.join('\n\n'),
          pages: redactedPages,
          pageCount: pages.length,
        });
        ai = readingsFromAi(result, pages);
        if (result.documentKind && (result.documentKindConfidence ?? 0) > kindConfidence) {
          kind = result.documentKind;
          kindConfidence = result.documentKindConfidence ?? kindConfidence;
        }
        const provider = this.ai as {
          model?: string;
          lastUsage?: { inputTokens: number; outputTokens: number } | null;
        };
        aiMeta = {
          model: provider.model ?? null,
          ms: Date.now() - started,
          usage: provider.lastUsage ?? null,
          raw: result,
        };
      } catch (err) {
        if (!(err instanceof NotImplementedException)) {
          this.logger.warn(`AI extraction failed for ${ref.url}: ${(err as Error).message}`);
        }
      }
    }
    if (ai) layers.push(ai);

    await this.db.transaction(async (tx) => {
      let textKey = done?.text_storage_key ?? null;
      if (!textKey && pages.length) {
        textKey = storageKey.replace(/\.[a-z]+$/, '.pages.json');
        await this.store.put(textKey, Buffer.from(JSON.stringify(pages)), 'application/json');
      }
      await tx.query(
        `INSERT INTO ingestion.documents
           (source_record_id, byte_size, scan_status, page_count, text_method, text_chars, text_storage_key, document_kind, classify_confidence)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (source_record_id) DO NOTHING`,
        [
          sourceRecordId,
          body.length,
          scan,
          pageCount || pages.length,
          method,
          pages.join('').length,
          textKey,
          kind,
          kindConfidence,
        ],
      );
      await tx.query(
        `INSERT INTO ingestion.extractions (source_record_id, extractor, fields) VALUES ($1, 'rule', $2)`,
        [sourceRecordId, JSON.stringify(rules)],
      );
      if (aiMeta) {
        await tx.query(
          `INSERT INTO ingestion.extractions (source_record_id, extractor, model, fields, duration_ms, input_tokens, output_tokens)
           VALUES ($1, 'ai', $2, $3, $4, $5, $6)`,
          [
            sourceRecordId,
            aiMeta.model,
            JSON.stringify({ result: aiMeta.raw, readings: ai }),
            aiMeta.ms,
            aiMeta.usage?.inputTokens ?? null,
            aiMeta.usage?.outputTokens ?? null,
          ],
        );
      }
    });

    return { ref, sourceRecordId, layers, rejected: null, kind };
  }

  /** Content-addressed storage plus one source record per checksum. */
  private async storeBlob(
    d: ConnectorDescriptor,
    body: Buffer,
    contentType: string,
    url: string | null,
  ): Promise<string> {
    const checksum = sha256(body);
    const key = sourceKey(d.id, checksum, contentType);
    if (!(await this.store.exists(key))) await this.store.put(key, body, contentType);
    return this.db.transaction(async (tx) => {
      const inserted = await tx.query<{ id: string }>(
        `INSERT INTO provenance.source_records
           (source_name, source_type, source_url, connector, connector_version, storage_key, content_type, checksum_sha256, retrieved_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
         ON CONFLICT (checksum_sha256) WHERE checksum_sha256 IS NOT NULL DO NOTHING
         RETURNING id`,
        [d.displayName, d.sourceType, url, d.id, d.version, key, contentType, checksum],
      );
      if (inserted.rows[0]) return inserted.rows[0].id;
      const { rows } = await tx.query<{ id: string }>(
        `SELECT id FROM provenance.source_records WHERE checksum_sha256 = $1`,
        [checksum],
      );
      return rows[0]!.id;
    });
  }

  private async resolveInstitution(
    tx: Tx,
    name: string,
    type: ListingSnapshot['institutionType'],
  ): Promise<string> {
    const found = await tx.query<{ id: string }>(
      `SELECT institution_id AS id FROM organisations.institution_aliases WHERE lower(alias) = lower($1)
       UNION ALL
       SELECT id FROM organisations.institutions WHERE lower(name) = lower($1) OR lower(short_name) = lower($1)
       LIMIT 1`,
      [name],
    );
    if (found.rows[0]) return found.rows[0].id;
    await tx.query(
      `INSERT INTO organisations.institutions (name, type) VALUES ($1, $2) ON CONFLICT (lower(name)) DO NOTHING`,
      [name, type],
    );
    const { rows } = await tx.query<{ id: string }>(
      `SELECT id FROM organisations.institutions WHERE lower(name) = lower($1)`,
      [name],
    );
    return rows[0]!.id;
  }

  private async createAsset(tx: Tx, f: PartialFields): Promise<string> {
    const type = f.propertyType?.value ?? 'other';
    const title =
      f.title?.value ?? `${type[0]!.toUpperCase()}${type.slice(1)} property in ${f.city!.value}`;
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO assets.assets
         (property_type, title, description, state, district, city, locality, pincode, address, survey_number,
          area_value, area_unit, verification_status, publication_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'pending_review', 'draft')
       RETURNING id`,
      [
        type,
        title.slice(0, 300),
        f.description?.value ?? null,
        f.state!.value,
        f.district?.value ?? null,
        f.city!.value,
        f.locality?.value ?? null,
        f.pincode?.value ?? null,
        f.address?.value ?? null,
        f.surveyNumber?.value?.slice(0, 200) ?? null,
        f.areaValue && f.areaUnit ? f.areaValue.value : null,
        f.areaValue && f.areaUnit ? f.areaUnit.value : null,
      ],
    );
    return rows[0]!.id;
  }

  /**
   * Keeps an asset nobody has verified yet in step with its source. Once an
   * analyst has verified or published it, ingestion only adds evidence; people
   * change verified facts.
   */
  private async refreshDraftAsset(tx: Tx, assetId: string, f: PartialFields): Promise<void> {
    await tx.query(
      `UPDATE assets.assets SET
         property_type = coalesce($2, property_type),
         address = coalesce($3, address),
         pincode = coalesce($4, pincode),
         locality = coalesce($5, locality),
         survey_number = coalesce($6, survey_number)
       WHERE id = $1 AND publication_status = 'draft' AND verification_status IN ('unverified', 'pending_review')`,
      [
        assetId,
        f.propertyType?.value ?? null,
        f.address?.value ?? null,
        f.pincode?.value ?? null,
        f.locality?.value ?? null,
        f.surveyNumber?.value?.slice(0, 200) ?? null,
      ],
    );
  }

  private async addEvidence(
    tx: Tx,
    entityType: 'asset' | 'auction_event_version',
    entityId: string,
    field: FieldName,
    r: FieldReading,
    sourceRecordId: string,
  ): Promise<void> {
    await tx.query(
      `INSERT INTO provenance.field_evidence
         (entity_type, entity_id, field_name, value_text, source_record_id, evidence_text, page_number, extraction_method, confidence)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        entityType,
        entityId,
        snake(field),
        String(r.value),
        sourceRecordId,
        r.evidence.slice(0, 2000),
        r.pageNumber ?? null,
        r.method,
        Math.round(r.confidence * 1000) / 1000,
      ],
    );
  }

  /** Listings a complete run did not see. Two misses in a row mark one removed and ask a person why. */
  private async detectRemovals(connector: string, runId: string): Promise<number> {
    return this.db.transaction(async (tx) => {
      await tx.query(
        `UPDATE ingestion.source_listings SET missed_runs = missed_runs + 1
          WHERE connector = $1 AND status = 'active'
            AND last_seen_at < (SELECT started_at FROM ingestion.connector_runs WHERE id = $2)`,
        [connector, runId],
      );
      const { rows } = await tx.query<{
        id: string;
        asset_id: string | null;
        auction_event_id: string | null;
        external_id: string;
      }>(
        `UPDATE ingestion.source_listings SET status = 'removed', removed_at = now()
          WHERE connector = $1 AND status = 'active' AND missed_runs >= $2
          RETURNING id, asset_id, auction_event_id, external_id`,
        [connector, REMOVAL_AFTER_MISSES],
      );
      for (const r of rows) {
        await tx.query(
          `INSERT INTO ingestion.review_flags (kind, source_listing_id, asset_id, auction_event_id, details)
           VALUES ('listing_removed', $1, $2, $3, $4) ON CONFLICT DO NOTHING`,
          [
            r.id,
            r.asset_id,
            r.auction_event_id,
            JSON.stringify({
              externalId: r.external_id,
              note: 'No longer listed by the source. Sold, withdrawn or stayed? Check before changing the auction.',
            }),
          ],
        );
      }
      return rows.length;
    });
  }

  private async startRun(d: ConnectorDescriptor, trigger: RunTrigger): Promise<string> {
    return this.db.transaction(async (tx) => {
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO ingestion.connector_runs (connector, connector_version, trigger) VALUES ($1, $2, $3) RETURNING id`,
        [d.id, d.version, trigger],
      );
      return rows[0]!.id;
    });
  }

  private async finishRun(
    runId: string,
    status: string,
    complete: boolean,
    c: RunSummary['counts'],
    errors: RunSummary['errors'],
  ) {
    await this.db.transaction((tx) =>
      tx.query(
        `UPDATE ingestion.connector_runs SET status = $2, complete = $3, listings_seen = $4, listings_new = $5,
           listings_changed = $6, listings_unchanged = $7, listings_removed = $8, listings_failed = $9,
           documents_stored = $10, errors = $11, finished_at = now()
         WHERE id = $1`,
        [
          runId,
          status,
          complete,
          c.seen,
          c.new,
          c.changed,
          c.unchanged,
          c.removed,
          c.failed,
          c.documents,
          JSON.stringify(errors.slice(0, 200)),
        ],
      ),
    );
  }
}

function emptyCounts(): RunSummary['counts'] {
  return { seen: 0, new: 0, changed: 0, unchanged: 0, removed: 0, failed: 0, documents: 0 };
}

function snake(name: string): string {
  return name.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
}

function conflictDetails(c: Conflict): Record<string, unknown> {
  return { readings: c.readings.map((r) => ({ ...r, evidence: r.evidence.slice(0, 300) })) };
}
