import type {
  ConnectorContext,
  ConnectorDescriptor,
  FieldReading,
  ListingPage,
  ListingSnapshot,
  PartialFields,
  SourceConnector,
} from '../../connector.js';
import {
  normalisePincode,
  normalisePossession,
  normalisePropertyType,
  parseArea,
  parseIndianDateTime,
  parseInr,
} from '../../normalise/values.js';

/**
 * BAANKNET, the PSB Alliance e-auction portal used by the public sector banks.
 *
 * Shape observed on 2026-12-19: the site is a Next.js front end over a JSON API.
 * `POST /api/v1/auction/detail/auction-listing` returns Elasticsearch-style hits
 * (`data.data[]._source`) from the `psba_auction_property` index, one per auction,
 * with prices, dates, location, possession type, the lender, and sale-notice
 * PDFs on cdn.baanknet.com. The request body was not captured, so the paging
 * parameters below are an assumption to confirm against the API documentation
 * PSB Alliance provides with access.
 *
 * Listings also carry the borrower's name and address and the inspecting
 * officer's mobile number. The mapper never copies those into fields; they stay
 * only in the private raw source record.
 */
export const BAANKNET_DESCRIPTOR: ConnectorDescriptor = {
  id: 'auction-platforms/baanknet',
  version: '0.1.0',
  displayName: 'BAANKNET (PSB Alliance)',
  sourceType: 'auction_platform',
  baseUrl: 'https://baanknet.com',
  compliance: {
    termsUrl: 'https://baanknet.com/terms-conditions',
    termsReviewedOn: '2026-12-19',
    policy: 'requires_written_permission',
    permissionReference: null,
    summary:
      'robots.txt allows all crawling, but the Terms & Conditions forbid storing, reproducing, ' +
      'redistributing or reusing "in any computer system any information accessed on the service ' +
      'except with the written consent of the Company", and any public or commercial use. ' +
      'Needs written consent or a data-sharing agreement with PSB Alliance before it may run.',
  },
  rateLimit: { minIntervalMs: 10_000, maxPagesPerRun: 300 },
  schedule: { intervalMinutes: 360 },
  structureVerified: false,
};

const API = 'https://baanknet.com/api/v1/auction/detail/auction-listing';
const CDN = 'https://cdn.baanknet.com/';
const PAGE_SIZE = 50;
const API_CONFIDENCE = 0.95;

/** The subset of a listing hit the mapper reads. Everything else is kept in `raw`. */
export interface BaanknetAuction {
  auctionId: number;
  auctionFrom: string | null;
  auctionTo: string | null;
  auctionExtendedTo?: string | null;
  auctionBranch?: string | null;
  emd?: string | number | null;
  emdEnd?: string | null;
  reservePrice?: number | string | null;
  incrementPrice?: number | string | null;
  inspectionStart?: string | null;
  inspectionEnd?: string | null;
  auctionStatus?: number | null;
  propertyDetailId?: number | null;
  propertyUniqueId?: string | null;
  pincode?: string | null;
  cityName?: string | null;
  districtName?: string | null;
  stateName?: string | null;
  locality?: string | null;
  address?: string | null;
  propertyPossessionType?: string | null;
  propertyType?: string | null;
  propertySubType?: string | null;
  typeOfAction?: string | null;
  propertyBankName?: string | null;
  propertyBranchName?: string | null;
  carpetAreaSqft?: string | number | null;
  builtupAreaSqft?: string | number | null;
  measurementAbb?: string | null;
  propertyHeading?: string | null;
  auctionDocuments?: Array<{
    filepath: string;
    filename?: string | null;
    description?: string | null;
  }> | null;
}

interface ListingResponse {
  data?: { data?: Array<{ _id?: string; _source?: BaanknetAuction }>; total?: number };
}

/** Auction status codes seen on the portal. Unknown codes are left unset for review. */
const STATUS_CODES: Record<number, 'upcoming' | 'cancelled'> = { 1: 'upcoming' };

function reading<T extends string | number>(
  key: string,
  raw: unknown,
  value: T | null,
): FieldReading<T> | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  return {
    value,
    evidence: `${key}: ${JSON.stringify(raw)}`,
    method: 'api',
    confidence: API_CONFIDENCE,
  };
}

/** Keys that name or reach a person. Dropped before the raw record is stored (ARCH §4.3, data minimisation). */
const PERSONAL_KEYS =
  /^(borrower|guarantor|checker|maker|inspection(Name|Mobile|Email|Phone|Contact))|(mobile|email|phone|pan|aadhaar)(No|Number)?$/i;

function withoutPersonalData(a: BaanknetAuction): Record<string, unknown> {
  return Object.fromEntries(Object.entries(a).filter(([k]) => !PERSONAL_KEYS.test(k)));
}

export function mapBaanknetAuction(a: BaanknetAuction): ListingSnapshot {
  const fields: PartialFields = {};
  const set = <K extends keyof PartialFields>(k: K, v: PartialFields[K] | undefined) => {
    if (v) fields[k] = v;
  };
  set(
    'institutionName',
    reading('propertyBankName', a.propertyBankName, a.propertyBankName?.trim() || null),
  );
  const branch = a.propertyBranchName ?? a.auctionBranch ?? null;
  set('branchName', reading('propertyBranchName', branch, branch?.trim() || null));
  set(
    'propertyType',
    reading(
      'propertyType',
      a.propertyType,
      normalisePropertyType(a.propertyType) ?? normalisePropertyType(a.propertySubType),
    ),
  );
  set('title', reading('propertyHeading', a.propertyHeading, a.propertyHeading?.trim() || null));
  set('address', reading('address', a.address, a.address?.replace(/\s+/g, ' ').trim() || null));
  set('locality', reading('locality', a.locality, a.locality?.trim() || null));
  set('city', reading('cityName', a.cityName, a.cityName?.trim() || null));
  set('district', reading('districtName', a.districtName, a.districtName?.trim() || null));
  set('state', reading('stateName', a.stateName, a.stateName?.trim() || null));
  set('pincode', reading('pincode', a.pincode, normalisePincode(a.pincode)));
  set(
    'reservePrice',
    reading('reservePrice', a.reservePrice, parseInr(a.reservePrice as string | number | null)),
  );
  set('emdAmount', reading('emd', a.emd, parseInr(a.emd as string | number | null)));
  set(
    'bidIncrement',
    reading(
      'incrementPrice',
      a.incrementPrice,
      parseInr(a.incrementPrice as string | number | null),
    ),
  );
  set('auctionStartsAt', reading('auctionFrom', a.auctionFrom, parseIndianDateTime(a.auctionFrom)));
  const ends = a.auctionExtendedTo ?? a.auctionTo ?? null;
  set(
    'auctionEndsAt',
    reading(
      a.auctionExtendedTo ? 'auctionExtendedTo' : 'auctionTo',
      ends,
      parseIndianDateTime(ends),
    ),
  );
  set('emdDeadline', reading('emdEnd', a.emdEnd, parseIndianDateTime(a.emdEnd)));
  set(
    'inspectionFrom',
    reading('inspectionStart', a.inspectionStart, parseIndianDateTime(a.inspectionStart)),
  );
  set(
    'inspectionTo',
    reading('inspectionEnd', a.inspectionEnd, parseIndianDateTime(a.inspectionEnd)),
  );
  set(
    'possessionStatus',
    reading(
      'propertyPossessionType',
      a.propertyPossessionType,
      normalisePossession(a.propertyPossessionType),
    ),
  );
  const status = a.auctionStatus != null ? STATUS_CODES[a.auctionStatus] : undefined;
  set('auctionStatus', reading('auctionStatus', a.auctionStatus, status ?? null));
  set('auctionPlatform', reading('platform', 'BAANKNET', 'BAANKNET'));

  // The portal's area columns are often empty or in a different unit than their
  // name says; prefer an explicit unit, otherwise read the area from the address.
  const declared = a.builtupAreaSqft ?? a.carpetAreaSqft;
  const declaredArea =
    declared && a.measurementAbb ? parseArea(`${declared} ${a.measurementAbb}`) : null;
  const addressArea = a.address ? parseArea(a.address) : null;
  if (declaredArea) {
    fields.areaValue = {
      value: declaredArea.value,
      evidence: `area: ${declaredArea.span}`,
      method: 'api',
      confidence: 0.8,
    };
    fields.areaUnit = {
      value: declaredArea.unit,
      evidence: `area: ${declaredArea.span}`,
      method: 'api',
      confidence: 0.8,
    };
  } else if (addressArea) {
    fields.areaValue = {
      value: addressArea.value,
      evidence: addressArea.span,
      method: 'rule',
      confidence: 0.6,
    };
    fields.areaUnit = {
      value: addressArea.unit,
      evidence: addressArea.span,
      method: 'rule',
      confidence: 0.6,
    };
  }

  return {
    connectorId: BAANKNET_DESCRIPTOR.id,
    externalId: `auction:${a.auctionId}`,
    sourceUrl: `https://baanknet.com/auction-detail/${a.auctionId}`,
    propertyRef: a.propertyDetailId != null ? `baanknet:property:${a.propertyDetailId}` : null,
    auctionRef: `baanknet:auction:${a.auctionId}`,
    institutionType: 'bank',
    fields,
    documents: (a.auctionDocuments ?? [])
      .filter((d) => d.filepath && /\.pdf$/i.test(d.filepath))
      .map((d) => ({
        url: new URL(d.filepath, CDN).toString(),
        label: d.description ?? null,
        fileName: d.filename ?? null,
      })),
    raw: withoutPersonalData(a),
  };
}

export class BaanknetConnector implements SourceConnector {
  readonly descriptor = BAANKNET_DESCRIPTOR;

  async listPage(ctx: ConnectorContext, cursor: string | null): Promise<ListingPage> {
    const page = cursor ? Number(cursor) : 1;
    const res = await ctx.http.postJson(API, {
      pageNo: page,
      pageSize: PAGE_SIZE,
      sortBy: 'auctionFrom',
    });
    const body = res.json<ListingResponse>();
    const hits = body.data?.data ?? [];
    const listings = hits.flatMap((h) =>
      h._source?.auctionId ? [mapBaanknetAuction(h._source)] : [],
    );
    const total = body.data?.total;
    const more = total !== undefined ? page * PAGE_SIZE < total : hits.length === PAGE_SIZE;
    return { listings, next: more ? String(page + 1) : null };
  }
}
