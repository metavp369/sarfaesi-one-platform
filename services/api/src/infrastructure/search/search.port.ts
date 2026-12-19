import type { AuctionStatus, PropertyType } from '@sarfaesi/shared-types';

export interface AssetSearchQuery {
  text?: string;
  state?: string;
  city?: string;
  propertyTypes?: PropertyType[];
  auctionStatuses?: AuctionStatus[];
  minReservePrice?: string;
  maxReservePrice?: string;
  auctionFrom?: Date;
  auctionTo?: Date;
  near?: { lat: number; lng: number; radiusMeters: number };
  page: number;
  pageSize: number;
}

export interface AssetSearchHit {
  assetId: string;
  assetCode: string;
  rank: number;
}

/**
 * Asset discovery (ARCH §7). Starts on PostgreSQL full-text + PostGIS so there
 * is one system of record; an OpenSearch adapter can replace it behind this
 * interface when volume or relevance tuning calls for it.
 *
 * Contract: implementations return ONLY published, non-deleted, non-merged
 * assets. Borrower data is never indexed (ARCH §7.4).
 */
export interface AssetSearchPort {
  search(query: AssetSearchQuery): Promise<{ hits: AssetSearchHit[]; total: number }>;
}

export const ASSET_SEARCH = Symbol('ASSET_SEARCH');
