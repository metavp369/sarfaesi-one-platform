import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';
import type { AssetSearchHit, AssetSearchPort, AssetSearchQuery } from './search.port.js';

@Injectable()
export class PostgresAssetSearchAdapter implements AssetSearchPort {
  constructor(private readonly db: DatabaseService) {}

  async search(q: AssetSearchQuery): Promise<{ hits: AssetSearchHit[]; total: number }> {
    const where: string[] = [
      `a.publication_status = 'published'`,
      `a.deleted_at IS NULL`,
      `a.merged_into_id IS NULL`,
    ];
    const params: unknown[] = [];
    const p = (v: unknown) => {
      params.push(v);
      return `$${params.length}`;
    };

    let rank = '0::real';
    if (q.text?.trim()) {
      const ts = `websearch_to_tsquery('simple', ${p(q.text.trim())})`;
      where.push(`a.search_vector @@ ${ts}`);
      rank = `ts_rank(a.search_vector, ${ts})`;
    }
    if (q.state) where.push(`lower(a.state) = lower(${p(q.state)})`);
    if (q.city) where.push(`lower(a.city) = lower(${p(q.city)})`);
    if (q.propertyTypes?.length) where.push(`a.property_type = ANY(${p(q.propertyTypes)})`);
    if (q.near) {
      where.push(
        `ST_DWithin(a.location, ST_SetSRID(ST_MakePoint(${p(q.near.lng)}, ${p(q.near.lat)}), 4326)::geography, ${p(q.near.radiusMeters)})`,
      );
    }

    const auctionFilters: string[] = [];
    if (q.auctionStatuses?.length)
      auctionFilters.push(`c.auction_status = ANY(${p(q.auctionStatuses)})`);
    if (q.minReservePrice)
      auctionFilters.push(`c.reserve_price >= ${p(q.minReservePrice)}::numeric`);
    if (q.maxReservePrice)
      auctionFilters.push(`c.reserve_price <= ${p(q.maxReservePrice)}::numeric`);
    if (q.auctionFrom) auctionFilters.push(`c.auction_starts_at >= ${p(q.auctionFrom)}`);
    if (q.auctionTo) auctionFilters.push(`c.auction_starts_at <= ${p(q.auctionTo)}`);
    if (auctionFilters.length) {
      where.push(
        `EXISTS (SELECT 1 FROM auctions.auction_events_current c WHERE c.asset_id = a.id AND ${auctionFilters.join(' AND ')})`,
      );
    }

    const limit = p(q.pageSize);
    const offset = p((q.page - 1) * q.pageSize);
    const sql = `
      SELECT a.id AS "assetId", a.asset_code AS "assetCode", ${rank} AS rank, count(*) OVER () AS total
        FROM assets.assets a
       WHERE ${where.join(' AND ')}
       ORDER BY rank DESC, a.updated_at DESC
       LIMIT ${limit} OFFSET ${offset}`;

    const rows = await this.db.transaction(
      async (tx) => (await tx.query<AssetSearchHit & { total: string }>(sql, params)).rows,
    );
    return {
      total: rows[0] ? Number(rows[0].total) : 0,
      hits: rows.map(({ assetId, assetCode, rank: r }) => ({
        assetId,
        assetCode,
        rank: Number(r),
      })),
    };
  }
}
