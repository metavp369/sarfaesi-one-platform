/**
 * Normalisers for the way Indian auction notices write values. Each returns
 * null rather than guessing when the input is ambiguous.
 */

import type { AreaUnit, PossessionStatus, PropertyType } from '../connector.js';

const IST_OFFSET_MINUTES = 330;

/**
 * Rupee amounts: "Rs. 55,00,000/-", "₹ 1.25 Crore", "INR 12.5 lakh", "5500000.00000".
 * Returns whole rupees with paise kept as decimals.
 */
export function parseInr(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined) return null;
  if (typeof input === 'number') return Number.isFinite(input) && input >= 0 ? input : null;
  const text = input.toLowerCase().replace(/\s+/g, ' ').trim();
  const m = text.match(
    /(?:rs\.?|inr|₹)?\s*([0-9][0-9,]*(?:\.[0-9]+)?)\s*(crores?|cr\.?|lakhs?|lacs?|lac|l\b)?/,
  );
  if (!m) return null;
  const n = Number(m[1]!.replace(/,/g, ''));
  if (!Number.isFinite(n)) return null;
  const unit = m[2] ?? '';
  const multiplier = /^cr/.test(unit) ? 1e7 : /^(lakh|lac|l)/.test(unit) ? 1e5 : 1;
  return Math.round(n * multiplier * 100) / 100;
}

const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  sept: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

/**
 * Indian-format dates (day first) and optional times, read as IST, returned as
 * a UTC ISO string. "15/01/2027 11:00 AM", "15.01.2027 at 11.00 hrs",
 * "15th January 2027", "15-Jan-27". ISO strings pass through.
 */
export function parseIndianDateTime(input: string | null | undefined): string | null {
  if (!input) return null;
  const text = input.trim();
  if (/^\d{4}-\d{2}-\d{2}T/.test(text)) {
    const d = new Date(text);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  let day: number;
  let month: number;
  let year: number;
  let rest: string;
  const numeric = text.match(/(\d{1,2})\s*[./-]\s*(\d{1,2})\s*[./-]\s*(\d{2,4})(.*)$/);
  const named = text.match(
    /(\d{1,2})(?:st|nd|rd|th)?[\s.-]*(?:of\s+)?([a-z]{3,9})[\s.,-]*(\d{2,4})(.*)$/i,
  );
  const monthKey = named ? named[2]!.toLowerCase().slice(0, 3) : '';
  if (numeric) {
    day = Number(numeric[1]);
    month = Number(numeric[2]);
    year = Number(numeric[3]);
    rest = numeric[4] ?? '';
  } else if (named && MONTHS[monthKey]) {
    day = Number(named[1]);
    month = MONTHS[monthKey]!;
    year = Number(named[3]);
    rest = named[4] ?? '';
  } else {
    return null;
  }
  if (year < 100) year += 2000;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  let hours = 0;
  let minutes = 0;
  const time = rest.match(/(\d{1,2})(?:\s*[:.]\s*(\d{2}))?\s*(a\.?m\.?|p\.?m\.?|hrs|hours|noon)?/i);
  if (time && (time[2] !== undefined || time[3] !== undefined)) {
    hours = Number(time[1]);
    minutes = Number(time[2] ?? 0);
    const suffix = (time[3] ?? '').toLowerCase().replace(/\./g, '');
    if (suffix === 'pm' && hours < 12) hours += 12;
    if (suffix === 'am' && hours === 12) hours = 0;
    if (hours > 23 || minutes > 59) return null;
  }
  const utc = Date.UTC(year, month - 1, day, hours, minutes) - IST_OFFSET_MINUTES * 60_000;
  const check = new Date(utc + IST_OFFSET_MINUTES * 60_000);
  if (check.getUTCDate() !== day || check.getUTCMonth() !== month - 1) return null;
  return new Date(utc).toISOString();
}

export function normalisePropertyType(input: string | null | undefined): PropertyType | null {
  if (!input) return null;
  const t = input.toLowerCase();
  if (/agri|farm/.test(t)) return 'agricultural';
  if (/industr|factory|shed|godown|warehouse/.test(t)) return 'industrial';
  if (/commercial|shop|office|showroom|hotel/.test(t)) return 'commercial';
  if (/resid|flat|house|apartment|villa|bungalow|row\s*house/.test(t)) return 'residential';
  if (/land|plot|site/.test(t)) return 'land';
  if (/other/.test(t)) return 'other';
  return null;
}

export function normalisePossession(input: string | null | undefined): PossessionStatus | null {
  if (!input) return null;
  const t = input.toLowerCase();
  if (/physical/.test(t)) return 'physical';
  if (/symbolic|constructive/.test(t)) return 'symbolic';
  return null;
}

const AREA_UNITS: Array<[RegExp, AreaUnit]> = [
  [/^(sq\.?\s*ft|sqft|square\s*feet|sft)/i, 'sq_ft'],
  [/^(sq\.?\s*m(?:trs?|eters?|etres?)?|sqm|square\s*met(?:er|re)s?)/i, 'sq_m'],
  [/^(sq\.?\s*y(?:ar)?ds?|square\s*yards?)/i, 'sq_yd'],
  [/^(acres?|ac\b)/i, 'acre'],
  [/^(hectares?|ha\b)/i, 'hectare'],
  [/^(gunthas?)/i, 'guntha'],
];

export function parseArea(text: string): { value: number; unit: AreaUnit; span: string } | null {
  const re =
    /(\d+(?:,\d{3})*(?:\.\d+)?)\s*(sq\.?\s*ft|sqft|sft|square\s*feet|sq\.?\s*m(?:trs?|eters?|etres?)?|sqm|square\s*met(?:er|re)s?|sq\.?\s*y(?:ar)?ds?|square\s*yards?|acres?|hectares?|gunthas?)/i;
  const m = text.match(re);
  if (!m) return null;
  const value = Number(m[1]!.replace(/,/g, ''));
  const unit = AREA_UNITS.find(([r]) => r.test(m[2]!))?.[1];
  if (!unit || !(value > 0)) return null;
  return { value, unit, span: m[0] };
}

export function normalisePincode(input: string | null | undefined): string | null {
  if (!input) return null;
  const m = String(input).match(/\b([1-9]\d{2})\s?(\d{3})\b/);
  return m ? `${m[1]}${m[2]}` : null;
}

/** Collapsed form used for alias and address matching. */
export function normaliseForMatch(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Notices often name the owner inside the property description ("in the name of
 * Sri X", "S/o Y"). Those names are borrower identity and stay out of public
 * records (ARCH §4.3). Removes the common phrasings; anything removed is
 * reported so the pipeline can ask an analyst to check the rest.
 */
export function stripPersonalReferences(address: string): { text: string; removed: boolean } {
  let text = address;
  // An honorific's full stop ("Mr.") is not the end of the name.
  const title = String.raw`(?:(?:mr|mrs|ms|smt|shri|sri|kum|dr|late|m\/s)\.?\s+)*`;
  const patterns = [
    new RegExp(
      String.raw`,?\s*(?:standing\s+)?in\s+(?:the\s+)?names?\s+of\s+${title}[^,;.]+(?:[,;.]|$)`,
      'gi',
    ),
    new RegExp(
      String.raw`,?\s*(?:belonging\s+to|owned\s+by|property\s+of)\s+${title}[^,;.]+(?:[,;.]|$)`,
      'gi',
    ),
    /,?\s*\b[SDWC]\/[Oo]\.?\s*:?\s*[^,;.]+(?:[,;.]|$)/g,
    /,?\s*\b(?:mr|mrs|ms|smt|shri|sri)\.?\s+[A-Z][\w.]*(?:\s+[A-Z][\w.]*){0,3}/g,
  ];
  for (const p of patterns) text = text.replace(p, (m) => (/[,;.]$/.test(m) ? m.slice(-1) : ''));
  text = text
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([,;.])/g, '$1')
    .replace(/^[,;.\s]+|[,;\s]+$/g, '')
    .trim();
  return { text, removed: text !== address.replace(/\s{2,}/g, ' ').trim() };
}
