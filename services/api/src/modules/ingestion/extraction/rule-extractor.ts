import type { DocumentKind } from '../../../infrastructure/ai/ai-provider.port.js';
import type { FieldReading, PartialFields } from '../../integrations/connector.js';
import {
  normalisePincode,
  normalisePossession,
  normalisePropertyType,
  parseArea,
  parseIndianDateTime,
  parseInr,
} from '../../integrations/normalise/values.js';

/**
 * Deterministic extraction for SARFAESI sale notices. Rules run before the AI
 * and check it: they are cheap, explainable, and right whenever the notice
 * uses the standard wording. A field matched with two different values is
 * returned with low confidence so a person decides.
 */

export function classifyByRules(text: string): { kind: DocumentKind; confidence: number } {
  const t = text.toLowerCase();
  if (
    /e-?auction|sale notice|auction sale notice|sale of immovable|rule\s*8\s*\(6\)|rule\s*9\s*\(1\)/.test(
      t,
    )
  ) {
    return {
      kind: /sale notice|rule\s*8\s*\(6\)|rule\s*9\s*\(1\)/.test(t)
        ? 'sale_notice'
        : 'auction_notice',
      confidence: 0.85,
    };
  }
  if (/possession notice|section\s*13\s*\(\s*4\s*\)/.test(t))
    return { kind: 'possession_notice_13_4', confidence: 0.8 };
  if (/demand notice|section\s*13\s*\(\s*2\s*\)/.test(t))
    return { kind: 'demand_notice_13_2', confidence: 0.8 };
  if (/debts recovery tribunal|\bdrt\b/.test(t))
    return { kind: 'drt_application', confidence: 0.5 };
  return { kind: 'other', confidence: 0.3 };
}

const AMOUNT = String.raw`(?:rs\.?|inr|₹)?\s*([0-9][0-9,]*(?:\.[0-9]+)?\s*(?:crores?|cr\.?|lakhs?|lacs?)?)`;
const DATE = String.raw`(\d{1,2}\s*[./-]\s*\d{1,2}\s*[./-]\s*\d{2,4}|\d{1,2}(?:st|nd|rd|th)?\s+[a-z]{3,9},?\s+\d{4})`;
const TIME = String.raw`(?:[^\d\n]{0,25}?(\d{1,2}(?:\s*[:.]\s*\d{2})?\s*(?:a\.?m\.?|p\.?m\.?|hrs|hours)?))?`;

interface Match {
  value: string | number;
  span: string;
  page: number;
}

function findAll(
  pages: string[],
  pattern: RegExp,
  read: (m: RegExpExecArray) => string | number | null,
): Match[] {
  const out: Match[] = [];
  pages.forEach((text, i) => {
    const re = new RegExp(
      pattern.source,
      pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g',
    );
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      const value = read(m);
      if (value !== null)
        out.push({ value, span: m[0].replace(/\s+/g, ' ').trim().slice(0, 300), page: i + 1 });
      if (m[0].length === 0) re.lastIndex++;
    }
  });
  return out;
}

function pick<T extends string | number>(
  matches: Match[],
  confidence: number,
): FieldReading<T> | undefined {
  if (!matches.length) return undefined;
  const distinct = new Set(matches.map((m) => m.value));
  const first = matches[0]!;
  return {
    value: first.value as T,
    evidence: first.span,
    method: 'rule',
    // Several properties or a corrigendum in one notice: let a person choose.
    confidence: distinct.size > 1 ? Math.min(confidence, 0.4) : confidence,
    pageNumber: first.page,
  };
}

const dateTime = (m: RegExpExecArray) => parseIndianDateTime(`${m[1]} ${m[2] ?? ''}`.trim());

export function extractByRules(pages: string[]): PartialFields {
  const fields: PartialFields = {};

  const reserve = pick<number>(
    findAll(pages, new RegExp(String.raw`reserve\s+price[^0-9₹\n]{0,60}?${AMOUNT}`, 'i'), (m) =>
      parseInr(m[1]!),
    ),
    0.75,
  );
  if (reserve) fields.reservePrice = reserve;

  const emd = pick<number>(
    findAll(
      pages,
      new RegExp(
        String.raw`(?:earnest\s+money\s+deposit|\be\.?\s?m\.?\s?d\.?\b)(?!\s*(?:last|submission|deadline))[^0-9₹\n]{0,60}?${AMOUNT}`,
        'i',
      ),
      (m) => parseInr(m[1]!),
    ),
    0.7,
  );
  if (emd) fields.emdAmount = emd;

  const increment = pick<number>(
    findAll(
      pages,
      new RegExp(
        String.raw`(?:bid\s+increment(?:al)?(?:\s+amount)?|incremental\s+bid|bid\s+multiplier)[^0-9₹\n]{0,40}?${AMOUNT}`,
        'i',
      ),
      (m) => parseInr(m[1]!),
    ),
    0.7,
  );
  if (increment) fields.bidIncrement = increment;

  const starts = pick<string>(
    findAll(
      pages,
      new RegExp(
        String.raw`(?:date\s+(?:and|&)\s+time\s+of\s+(?:the\s+)?e?-?\s?auction|e-?auction\s+(?:date|on)|auction\s+date|date\s+of\s+(?:e-?)?auction)[^0-9\n]{0,30}?${DATE}${TIME}`,
        'i',
      ),
      dateTime,
    ),
    0.7,
  );
  if (starts) fields.auctionStartsAt = starts;

  const emdDeadline = pick<string>(
    findAll(
      pages,
      new RegExp(
        String.raw`last\s+date\s+(?:and\s+time\s+)?(?:for|of)\s+(?:the\s+)?(?:submission|deposit|payment)\s+of\s+(?:emd|earnest|bid)[^0-9\n]{0,60}?${DATE}${TIME}`,
        'i',
      ),
      dateTime,
    ),
    0.65,
  );
  if (emdDeadline) fields.emdDeadline = emdDeadline;

  const inspection = pick<string>(
    findAll(pages, new RegExp(String.raw`inspection[^0-9\n]{0,60}?${DATE}${TIME}`, 'i'), dateTime),
    0.6,
  );
  if (inspection) fields.inspectionFrom = inspection;

  const possession = pick<string>(
    findAll(pages, /\b(symbolic|physical|constructive)\s+possession/i, (m) =>
      normalisePossession(m[1]!),
    ),
    0.75,
  );
  if (possession) fields.possessionStatus = possession as FieldReading<'symbolic' | 'physical'>;

  const area = pages.map((p, i) => ({ a: parseArea(p), page: i + 1 })).find((x) => x.a);
  if (area?.a) {
    fields.areaValue = {
      value: area.a.value,
      evidence: area.a.span,
      method: 'rule',
      confidence: 0.55,
      pageNumber: area.page,
    };
    fields.areaUnit = {
      value: area.a.unit,
      evidence: area.a.span,
      method: 'rule',
      confidence: 0.55,
      pageNumber: area.page,
    };
  }

  const pin = pick<string>(
    findAll(pages, /(?:pin(?:\s*code)?|pincode)\s*[:.-]?\s*([1-9]\d{2}\s?\d{3})\b/i, (m) =>
      normalisePincode(m[1]!),
    ),
    0.7,
  );
  if (pin) fields.pincode = pin;

  const survey = pick<string>(
    findAll(
      pages,
      /\b(survey|sy|s\.|gat|cts|plot|khasra|khata)\.?\s*no\.?\s*[:.-]?\s*([0-9][0-9A-Za-z/\-,. ]{0,40}?)(?=[,;]|\s+(?:admeasuring|area|of|at|in|situated|village|mouza)\b|$)/i,
      (m) => `${m[1]!.replace(/\.$/, '')} No. ${m[2]!.trim().replace(/[,.]$/, '')}`,
    ),
    0.6,
  );
  if (survey) fields.surveyNumber = survey;

  const type = pick<string>(
    findAll(
      pages,
      /\b(residential|commercial|industrial|agricultural)\s+(?:flat|house|property|land|plot|unit|premises|shop|building)/i,
      (m) => normalisePropertyType(m[1]!),
    ),
    0.6,
  );
  if (type) fields.propertyType = type as FieldReading<'residential'>;

  if (
    /\b(?:auction\s+(?:is\s+)?(?:hereby\s+)?cancel+ed|cancellation\s+of\s+(?:e-?)?auction)\b/i.test(
      pages.join('\n'),
    )
  ) {
    fields.auctionStatus = {
      value: 'cancelled',
      evidence: 'notice states the auction is cancelled',
      method: 'rule',
      confidence: 0.6,
    };
  } else if (
    /\b(?:auction\s+(?:is\s+)?(?:hereby\s+)?postponed|postponement\s+of\s+(?:e-?)?auction)\b/i.test(
      pages.join('\n'),
    )
  ) {
    fields.auctionStatus = {
      value: 'postponed',
      evidence: 'notice states the auction is postponed',
      method: 'rule',
      confidence: 0.6,
    };
  }

  return fields;
}
