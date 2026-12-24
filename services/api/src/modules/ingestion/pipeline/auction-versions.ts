import type { EventType } from '@sarfaesi/shared-types';
import type { Tx } from '../../../infrastructure/database/database.service.js';
import type { PartialFields } from '../../integrations/connector.js';

/**
 * Immutable auction history (ARCH §5.3). Each observation either matches the
 * current version (nothing written) or appends a new version that says what
 * changed. Postponements, revised reserve prices and cancellations therefore
 * never overwrite what a buyer saw before.
 */

export interface AuctionState {
  reserve_price: number | null;
  emd_amount: number | null;
  bid_increment: number | null;
  auction_starts_at: string | null;
  auction_ends_at: string | null;
  emd_deadline: string | null;
  inspection_from: string | null;
  inspection_to: string | null;
  auction_status: string;
  possession_status: string;
  auction_platform: string | null;
}

const LABELS: Record<keyof AuctionState, string> = {
  reserve_price: 'reserve price',
  emd_amount: 'EMD',
  bid_increment: 'bid increment',
  auction_starts_at: 'auction start',
  auction_ends_at: 'auction end',
  emd_deadline: 'EMD deadline',
  inspection_from: 'inspection from',
  inspection_to: 'inspection to',
  auction_status: 'status',
  possession_status: 'possession',
  auction_platform: 'platform',
};

export function stateFromFields(f: PartialFields): AuctionState {
  return {
    reserve_price: f.reservePrice?.value ?? null,
    emd_amount: f.emdAmount?.value ?? null,
    bid_increment: f.bidIncrement?.value ?? null,
    auction_starts_at: f.auctionStartsAt?.value ?? null,
    auction_ends_at: f.auctionEndsAt?.value ?? null,
    emd_deadline: f.emdDeadline?.value ?? null,
    inspection_from: f.inspectionFrom?.value ?? null,
    inspection_to: f.inspectionTo?.value ?? null,
    auction_status: f.auctionStatus?.value ?? 'announced',
    possession_status: f.possessionStatus?.value ?? 'not_confirmed',
    auction_platform: f.auctionPlatform?.value ?? null,
  };
}

function norm(key: keyof AuctionState, v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (key.endsWith('_at') || key === 'emd_deadline' || key.startsWith('inspection_')) {
    const t = new Date(v as string).getTime();
    return Number.isFinite(t) ? String(Math.round(t / 60_000)) : null;
  }
  if (key === 'reserve_price' || key === 'emd_amount' || key === 'bid_increment')
    return Number(v).toFixed(2);
  return String(v);
}

function show(key: keyof AuctionState, v: unknown): string {
  if (v === null || v === undefined) return 'none';
  if (key.endsWith('_at') || key === 'emd_deadline' || key.startsWith('inspection_'))
    return new Date(v as string).toISOString();
  return String(v);
}

/** Human-readable list of changes, or an empty list when nothing material changed. */
export function diffStates(before: AuctionState, after: AuctionState): string[] {
  const changes: string[] = [];
  for (const key of Object.keys(LABELS) as Array<keyof AuctionState>) {
    // A source that stops stating a value has not changed it.
    if (after[key] === null) continue;
    if (norm(key, before[key]) !== norm(key, after[key])) {
      changes.push(`${LABELS[key]}: ${show(key, before[key])} → ${show(key, after[key])}`);
    }
  }
  const start = (s: AuctionState) => (s.auction_starts_at ? Date.parse(s.auction_starts_at) : NaN);
  if (after.auction_status !== 'cancelled' && start(after) > start(before))
    changes.unshift('postponed');
  return changes;
}

export interface VersionResult {
  auctionEventId: string;
  versionId: string | null;
  version: number;
  event: EventType | null;
  changes: string[];
}

/** Finds or creates the auction event and appends a version when the facts moved. */
export async function recordAuctionObservation(
  tx: Tx,
  input: {
    knownEventId: string | null;
    assetId: string;
    institutionId: string;
    branchName: string | null;
    auctionRef: string | null;
    officialSourceUrl: string | null;
    sourceRecordId: string;
    state: AuctionState;
  },
): Promise<VersionResult> {
  let eventId = input.knownEventId;
  if (!eventId && input.auctionRef) {
    const found = await tx.query<{ id: string }>(
      `SELECT id FROM auctions.auction_events WHERE institution_id = $1 AND lower(source_auction_ref) = lower($2)`,
      [input.institutionId, input.auctionRef],
    );
    eventId = found.rows[0]?.id ?? null;
  }

  let previous: (AuctionState & { version: number }) | null = null;
  if (eventId) {
    const cur = await tx.query<AuctionState & { version: number }>(
      `SELECT version, reserve_price, emd_amount, bid_increment, auction_starts_at, auction_ends_at, emd_deadline,
              inspection_from, inspection_to, auction_status, possession_status, auction_platform
         FROM auctions.auction_events_current WHERE id = $1`,
      [eventId],
    );
    previous = cur.rows[0] ?? null;
  } else {
    const created = await tx.query<{ id: string }>(
      `INSERT INTO auctions.auction_events (asset_id, institution_id, branch_name, source_auction_ref)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [input.assetId, input.institutionId, input.branchName, input.auctionRef],
    );
    eventId = created.rows[0]!.id;
  }

  // Carry forward values the source no longer repeats, so a sparse re-listing
  // does not read as "price removed".
  const next: AuctionState = previous
    ? (Object.fromEntries(
        (Object.keys(input.state) as Array<keyof AuctionState>).map((k) => [
          k,
          input.state[k] ?? previous![k],
        ]),
      ) as unknown as AuctionState)
    : input.state;
  if (previous && input.state.possession_status === 'not_confirmed')
    next.possession_status = previous.possession_status;
  if (previous && input.state.auction_status === 'announced')
    next.auction_status = previous.auction_status;

  const changes = previous ? diffStates(previous, next) : ['first observation'];
  if (previous && changes.length === 0) {
    return {
      auctionEventId: eventId,
      versionId: null,
      version: previous.version,
      event: null,
      changes,
    };
  }

  const version = (previous?.version ?? 0) + 1;
  const inserted = await tx.query<{ id: string }>(
    `INSERT INTO auctions.auction_event_versions
       (auction_event_id, version, reserve_price, emd_amount, bid_increment, auction_starts_at, auction_ends_at,
        emd_deadline, inspection_from, inspection_to, auction_status, possession_status, auction_platform,
        official_source_url, source_record_id, change_reason, verification_status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, 'pending_review')
     RETURNING id`,
    [
      eventId,
      version,
      next.reserve_price,
      next.emd_amount,
      next.bid_increment,
      next.auction_starts_at,
      next.auction_ends_at,
      next.emd_deadline,
      next.inspection_from,
      next.inspection_to,
      next.auction_status,
      next.possession_status,
      next.auction_platform,
      input.officialSourceUrl,
      input.sourceRecordId,
      changes.join('; '),
    ],
  );

  const event: EventType = !previous
    ? 'AUCTION_DISCOVERED'
    : next.auction_status === 'cancelled' && previous.auction_status !== 'cancelled'
      ? 'AUCTION_CANCELLED'
      : 'AUCTION_UPDATED';
  return { auctionEventId: eventId, versionId: inserted.rows[0]!.id, version, event, changes };
}
