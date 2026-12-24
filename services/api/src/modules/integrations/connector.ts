/**
 * Source connector framework (SO-ARCH-001 §6.2). Each external source gets its
 * own connector. A connector only knows how to read its source and turn what it
 * reads into a `ListingSnapshot`; storing, extracting, matching, versioning and
 * review all happen in the shared ingestion pipeline.
 */

import type { PoliteHttpClient } from './http/polite-http-client.js';

/** Whether the source's own terms allow us to collect from it automatically. */
export type CollectionPolicy =
  /** Terms or a published API licence allow automated collection. */
  | 'permitted'
  /** Terms forbid storing or reusing the content without the owner's written consent. */
  | 'requires_written_permission'
  /** Nobody has read the terms yet. Treated like `requires_written_permission`. */
  | 'not_reviewed';

export interface ConnectorCompliance {
  termsUrl: string | null;
  /** ISO date the terms were last read. */
  termsReviewedOn: string | null;
  policy: CollectionPolicy;
  /**
   * Reference to the written consent, data-sharing agreement or API licence
   * that lets us run this connector (e.g. "PSBA-DSA-2027-014"). Lives in code,
   * not configuration, so enabling a restricted source needs a reviewed change.
   */
  permissionReference: string | null;
  /** What the reviewer found, in plain words. Shown in the admin console. */
  summary: string;
}

export interface ConnectorDescriptor {
  /** Stable id, also the folder path: e.g. `auction-platforms/baanknet`, `banks/sbi`. */
  id: string;
  version: string;
  displayName: string;
  sourceType: 'bank_website' | 'auction_platform' | 'partner_api';
  baseUrl: string;
  compliance: ConnectorCompliance;
  /** Politeness limits. The HTTP client enforces them; robots.txt can only make them stricter. */
  rateLimit: { minIntervalMs: number; maxPagesPerRun: number };
  schedule: { intervalMinutes: number };
  /** False until the parser has been checked against a capture of the live source. */
  structureVerified: boolean;
}

export type FieldMethod = 'api' | 'rule' | 'ai' | 'manual';

/** One value read from a source, with what it was read from. */
export interface FieldReading<T = string | number> {
  value: T;
  /** The exact text the value was read from (a JSON key/value or a quoted span). */
  evidence: string;
  method: FieldMethod;
  confidence: number;
  pageNumber?: number;
}

/**
 * Canonical fields the pipeline understands. Money is in rupees, times are UTC
 * ISO strings. Borrower names and contact details are deliberately absent:
 * they are never copied into public records (ARCH §4.3).
 */
export interface ListingFields {
  institutionName: FieldReading<string>;
  branchName: FieldReading<string>;
  propertyType: FieldReading<PropertyType>;
  title: FieldReading<string>;
  description: FieldReading<string>;
  address: FieldReading<string>;
  locality: FieldReading<string>;
  city: FieldReading<string>;
  district: FieldReading<string>;
  state: FieldReading<string>;
  pincode: FieldReading<string>;
  surveyNumber: FieldReading<string>;
  areaValue: FieldReading<number>;
  areaUnit: FieldReading<AreaUnit>;
  reservePrice: FieldReading<number>;
  emdAmount: FieldReading<number>;
  bidIncrement: FieldReading<number>;
  auctionStartsAt: FieldReading<string>;
  auctionEndsAt: FieldReading<string>;
  emdDeadline: FieldReading<string>;
  inspectionFrom: FieldReading<string>;
  inspectionTo: FieldReading<string>;
  possessionStatus: FieldReading<PossessionStatus>;
  auctionStatus: FieldReading<SourceAuctionStatus>;
  auctionPlatform: FieldReading<string>;
}
export type FieldName = keyof ListingFields;
export type PartialFields = Partial<ListingFields>;

export type PropertyType =
  'residential' | 'commercial' | 'industrial' | 'land' | 'agricultural' | 'other';
export type AreaUnit = 'sq_ft' | 'sq_m' | 'sq_yd' | 'acre' | 'hectare' | 'guntha';
export type PossessionStatus = 'symbolic' | 'physical' | 'not_confirmed' | 'not_applicable';
/** Only statuses a source can assert. "Live" and "concluded" are derived from dates at read time. */
export type SourceAuctionStatus = 'upcoming' | 'cancelled' | 'postponed' | 'stayed';

export interface DocumentRef {
  url: string;
  /** What the source calls it, e.g. "SALE NOTICE". */
  label: string | null;
  fileName: string | null;
}

/** Everything a connector learned about one listing in one run. */
export interface ListingSnapshot {
  connectorId: string;
  /** The source's own id for this listing; stable across runs. */
  externalId: string;
  sourceUrl: string | null;
  /** The source's id for the property, if it has one separate from the auction. */
  propertyRef: string | null;
  /** The source's id for the auction event. */
  auctionRef: string | null;
  institutionType: 'bank' | 'nbfc' | 'arc' | 'hfc' | 'cooperative_bank' | 'other';
  fields: PartialFields;
  documents: DocumentRef[];
  /** The listing as the source returned it, stored verbatim as a source record. */
  raw: unknown;
}

export interface ListingPage {
  listings: ListingSnapshot[];
  /** Opaque cursor for the next page, or null when the source has no more. */
  next: string | null;
}

export interface ConnectorContext {
  http: PoliteHttpClient;
  now: () => Date;
}

export interface SourceConnector {
  readonly descriptor: ConnectorDescriptor;
  /** Reads one page of listings. `cursor` is null for the first page. */
  listPage(ctx: ConnectorContext, cursor: string | null): Promise<ListingPage>;
}
