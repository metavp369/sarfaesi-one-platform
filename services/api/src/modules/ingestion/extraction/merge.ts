import type { ExtractResult } from '../../../infrastructure/ai/ai-provider.port.js';
import type { FieldName, FieldReading, PartialFields } from '../../integrations/connector.js';
import {
  normaliseForMatch,
  normalisePincode,
  normalisePossession,
  normalisePropertyType,
  parseArea,
  parseIndianDateTime,
  parseInr,
} from '../../integrations/normalise/values.js';

/**
 * Converts AI output into field readings, normalised with the same parsers the
 * rules use, and checks grounding: a value whose quote cannot be found in the
 * document text keeps only a fraction of its confidence (ARCH §1.1 "AI outputs
 * are source-grounded").
 */
export function readingsFromAi(result: ExtractResult, pages: string[]): PartialFields {
  const haystack = normaliseForMatch(pages.join('\n'));
  const out: PartialFields = {};
  const put = <K extends FieldName>(name: K, value: PartialFields[K]) => {
    if (value && !out[name]) out[name] = value;
  };

  for (const f of result.fields) {
    if (f.value === null || f.value.trim() === '' || /\[[A-Z]+_\d+\]/.test(f.value)) continue;
    const quote = f.evidence?.quote ?? '';
    const grounded = quote.length >= 3 && haystack.includes(normaliseForMatch(quote));
    const confidence = grounded ? f.confidence : f.confidence * 0.3;
    const page = Number(f.evidence?.sourceRef.match(/page (\d+)/)?.[1]) || undefined;
    const r = <T extends string | number>(value: T | null): FieldReading<T> | undefined =>
      value === null
        ? undefined
        : {
            value,
            evidence: quote || `AI: ${f.value}`,
            method: 'ai',
            confidence,
            ...(page ? { pageNumber: page } : {}),
          };
    const text = f.value.trim();

    switch (f.name) {
      case 'institution_name':
        put('institutionName', r(text));
        break;
      case 'branch_name':
        put('branchName', r(text));
        break;
      case 'property_type':
        put('propertyType', r(normalisePropertyType(text)));
        break;
      case 'property_description':
        put('description', r(text));
        break;
      case 'address':
        put('address', r(text));
        break;
      case 'locality':
        put('locality', r(text));
        break;
      case 'city':
        put('city', r(text));
        break;
      case 'district':
        put('district', r(text));
        break;
      case 'state':
        put('state', r(text));
        break;
      case 'pincode':
        put('pincode', r(normalisePincode(text)));
        break;
      case 'survey_number':
        put('surveyNumber', r(text));
        break;
      case 'area': {
        const a = parseArea(text);
        if (a) {
          put('areaValue', r(a.value));
          put('areaUnit', r(a.unit));
        }
        break;
      }
      case 'reserve_price':
        put('reservePrice', r(parseInr(text)));
        break;
      case 'emd_amount':
        put('emdAmount', r(parseInr(text)));
        break;
      case 'bid_increment':
        put('bidIncrement', r(parseInr(text)));
        break;
      case 'auction_start':
        put('auctionStartsAt', r(parseIndianDateTime(text)));
        break;
      case 'auction_end':
        put('auctionEndsAt', r(parseIndianDateTime(text)));
        break;
      case 'emd_deadline':
        put('emdDeadline', r(parseIndianDateTime(text)));
        break;
      case 'inspection_start':
        put('inspectionFrom', r(parseIndianDateTime(text)));
        break;
      case 'inspection_end':
        put('inspectionTo', r(parseIndianDateTime(text)));
        break;
      case 'possession_status':
        put('possessionStatus', r(normalisePossession(text)));
        break;
      case 'auction_status': {
        const s = text.toLowerCase();
        const v = s.includes('cancel')
          ? 'cancelled'
          : s.includes('postpon')
            ? 'postponed'
            : s.includes('stay')
              ? 'stayed'
              : s.includes('upcoming')
                ? 'upcoming'
                : null;
        put('auctionStatus', r(v as 'upcoming' | 'cancelled' | 'postponed' | 'stayed' | null));
        break;
      }
      case 'auction_platform':
        put('auctionPlatform', r(text));
        break;
    }
  }
  return out;
}

export interface Conflict {
  field: FieldName;
  readings: Array<{ value: string | number; method: string; evidence: string }>;
}

export interface MergedFields {
  fields: PartialFields;
  /** Every reading of every field, winners included, for field_evidence. */
  readings: Array<{ field: FieldName; reading: FieldReading; sourceIndex: number }>;
  conflicts: Conflict[];
}

const PRIORITY: Record<string, number> = { manual: 4, api: 3, rule: 2, ai: 1 };

function same(a: string | number, b: string | number): boolean {
  if (typeof a === 'number' && typeof b === 'number')
    return Math.abs(a - b) <= Math.max(1, Math.abs(a) * 0.005);
  const da = Date.parse(String(a));
  const db = Date.parse(String(b));
  if (/^\d{4}-\d{2}-\d{2}T/.test(String(a)) && Number.isFinite(da) && Number.isFinite(db))
    return Math.abs(da - db) <= 60_000;
  return normaliseForMatch(String(a)) === normaliseForMatch(String(b));
}

/** Fields where two sources disagreeing matters enough to stop and ask. */
const CHECKED: FieldName[] = [
  'reservePrice',
  'emdAmount',
  'bidIncrement',
  'auctionStartsAt',
  'auctionEndsAt',
  'emdDeadline',
  'possessionStatus',
  'auctionStatus',
  'pincode',
  'propertyType',
  'areaValue',
];

/**
 * Combines readings from several sources. `layers[i]` is the readings of source
 * i (the listing itself, then each document's rule and AI passes). The winner
 * per field is the most authoritative method (api > rule > ai), unless that
 * reading is weak and a lower one is strong. Disagreements on checked fields
 * are returned as conflicts for review; nothing is silently averaged.
 */
export function mergeReadings(layers: PartialFields[]): MergedFields {
  const fields: PartialFields = {};
  const readings: MergedFields['readings'] = [];
  const conflicts: Conflict[] = [];
  const names = new Set(layers.flatMap((l) => Object.keys(l) as FieldName[]));

  for (const name of names) {
    const candidates = layers.flatMap((l, sourceIndex) => {
      const r = l[name] as FieldReading | undefined;
      return r ? [{ r, sourceIndex }] : [];
    });
    candidates.forEach((c) =>
      readings.push({ field: name, reading: c.r, sourceIndex: c.sourceIndex }),
    );
    const ranked = [...candidates].sort((a, b) => {
      const strongA = a.r.confidence >= 0.5 ? 1 : 0;
      const strongB = b.r.confidence >= 0.5 ? 1 : 0;
      return (
        strongB - strongA ||
        PRIORITY[b.r.method]! - PRIORITY[a.r.method]! ||
        b.r.confidence - a.r.confidence
      );
    });
    const winner = ranked[0]!.r;
    (fields as Record<string, FieldReading>)[name] = winner;

    if (CHECKED.includes(name)) {
      const differing = candidates.filter(
        (c) => c.r.confidence >= 0.5 && !same(c.r.value, winner.value),
      );
      if (differing.length) {
        conflicts.push({
          field: name,
          readings: [winner, ...differing.map((d) => d.r)].map((x) => ({
            value: x.value,
            method: x.method,
            evidence: x.evidence,
          })),
        });
      }
    }
  }
  return { fields, readings, conflicts };
}
