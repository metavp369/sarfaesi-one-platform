import type { Tx } from '../../../infrastructure/database/database.service.js';
import { normaliseForMatch } from '../../integrations/normalise/values.js';

/**
 * Duplicate detection (ARCH §6.1 G/H). The same flat is often auctioned again
 * and again, and announced by the bank, BAANKNET and newspapers in different
 * words. Suspects are scored and queued in assets.asset_match_candidates for a
 * person to confirm. Nothing is merged automatically: a wrong merge would mix
 * two properties' auction histories, which is worse than a duplicate.
 */

export interface AssetFacts {
  id: string;
  address: string | null;
  pincode: string | null;
  city: string | null;
  surveyNumber: string | null;
  areaValue: number | null;
  areaUnit: string | null;
}

export interface MatchSignals {
  address_similarity: number;
  pincode_match: boolean;
  survey_match: boolean;
  area_match: boolean;
}

/** Signals from SQL (pg_trgm similarity) plus field comparisons, combined into one score. */
export function scoreMatch(
  a: AssetFacts,
  b: AssetFacts,
  addressSimilarity: number,
): { score: number; signals: MatchSignals } {
  const survey = (s: string | null) =>
    s
      ? normaliseForMatch(s)
          .replace(/\b(survey|sy|s|gat|cts|plot|khasra|khata|no)\b/g, '')
          .replace(/\s+/g, '')
      : '';
  const signals: MatchSignals = {
    address_similarity: Math.round(addressSimilarity * 1000) / 1000,
    pincode_match: !!a.pincode && a.pincode === b.pincode,
    survey_match: !!survey(a.surveyNumber) && survey(a.surveyNumber) === survey(b.surveyNumber),
    area_match:
      a.areaValue != null &&
      b.areaValue != null &&
      a.areaUnit === b.areaUnit &&
      Math.abs(a.areaValue - b.areaValue) <= Math.max(a.areaValue, b.areaValue) * 0.03,
  };
  const score =
    0.55 * signals.address_similarity +
    (signals.pincode_match ? 0.15 : 0) +
    (signals.survey_match ? 0.2 : 0) +
    (signals.area_match ? 0.1 : 0);
  return { score: Math.min(1, Math.round(score * 10_000) / 10_000), signals };
}

export const MATCH_THRESHOLD = 0.55;

/** Finds likely duplicates of `asset` and queues each pair once. Returns how many were queued. */
export async function queueDuplicateSuspects(tx: Tx, asset: AssetFacts): Promise<number> {
  if (!asset.address && !asset.surveyNumber) return 0;
  const { rows } = await tx.query<{
    id: string;
    address: string | null;
    pincode: string | null;
    city: string | null;
    survey_number: string | null;
    area_value: string | null;
    area_unit: string | null;
    sim: number;
  }>(
    `SELECT a.id, a.address, a.pincode, a.city, a.survey_number, a.area_value, a.area_unit,
            similarity(lower(coalesce(a.address, '')), lower($2)) AS sim
       FROM assets.assets a
      WHERE a.id <> $1
        AND a.merged_into_id IS NULL
        AND a.deleted_at IS NULL
        AND (a.pincode = $3 OR lower(a.city) = lower($4))
        AND (lower(coalesce(a.address, '')) % lower($2)
             OR ($5::text IS NOT NULL AND lower(a.survey_number) = lower($5)))
      ORDER BY sim DESC
      LIMIT 20`,
    [asset.id, asset.address ?? '', asset.pincode, asset.city ?? '', asset.surveyNumber],
  );

  let queued = 0;
  for (const row of rows) {
    const other: AssetFacts = {
      id: row.id,
      address: row.address,
      pincode: row.pincode,
      city: row.city,
      surveyNumber: row.survey_number,
      areaValue: row.area_value === null ? null : Number(row.area_value),
      areaUnit: row.area_unit,
    };
    const { score, signals } = scoreMatch(asset, other, Number(row.sim));
    if (score < MATCH_THRESHOLD) continue;
    const [first, second] = asset.id < other.id ? [asset.id, other.id] : [other.id, asset.id];
    const res = await tx.query(
      `INSERT INTO assets.asset_match_candidates (asset_id, candidate_asset_id, score, signals)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (asset_id, candidate_asset_id) DO NOTHING`,
      [first, second, score, JSON.stringify(signals)],
    );
    queued += res.rowCount ?? 0;
  }
  return queued;
}
