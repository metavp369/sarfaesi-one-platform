import { describe, expect, it } from 'vitest';
import { SALE_NOTICE_PAGES } from '../../../../test/fixtures/ingestion/sale-notice.js';
import type { PartialFields } from '../../integrations/connector.js';
import { mergeReadings, readingsFromAi } from './merge.js';
import { classifyByRules, extractByRules } from './rule-extractor.js';

describe('rule extraction from a sale notice', () => {
  const f = extractByRules(SALE_NOTICE_PAGES);

  it('classifies it', () =>
    expect(classifyByRules(SALE_NOTICE_PAGES.join('\n')).kind).toBe('sale_notice'));

  it('reads amounts, dates and possession with page and quote', () => {
    expect(f.reservePrice).toMatchObject({ value: 5_500_000, method: 'rule', pageNumber: 1 });
    expect(f.reservePrice!.evidence).toContain('Reserve Price: Rs. 55,00,000');
    expect(f.emdAmount?.value).toBe(550_000);
    expect(f.bidIncrement?.value).toBe(50_000);
    expect(f.auctionStartsAt).toMatchObject({ value: '2027-01-15T05:30:00.000Z', pageNumber: 2 });
    expect(f.emdDeadline?.value).toBe('2027-01-14T11:30:00.000Z');
    expect(f.inspectionFrom?.value).toBe('2027-01-08T05:30:00.000Z');
    expect(f.possessionStatus?.value).toBe('symbolic');
    expect(f.pincode?.value).toBe('411001');
    expect(f.areaValue?.value).toBe(950);
    expect(f.surveyNumber?.value).toBe('Survey No. 45/2');
    expect(f.propertyType?.value).toBe('residential');
  });

  it('lowers confidence when a notice states two different reserve prices', () => {
    const two = extractByRules(['Reserve Price: Rs. 10,00,000', 'Reserve Price: Rs. 12,00,000']);
    expect(two.reservePrice!.confidence).toBeLessThanOrEqual(0.4);
  });

  it('notices a cancellation', () => {
    expect(
      extractByRules(['The e-auction is hereby cancelled due to unavoidable reasons.'])
        .auctionStatus?.value,
    ).toBe('cancelled');
  });
});

describe('AI readings', () => {
  it('normalises values and down-weights quotes that are not in the document', () => {
    const r = readingsFromAi(
      {
        fields: [
          {
            name: 'reserve_price',
            value: 'Rs. 55,00,000/-',
            confidence: 0.95,
            evidence: { quote: 'Reserve Price: Rs. 55,00,000/-', sourceRef: 'page 1' },
          },
          {
            name: 'emd_amount',
            value: 'Rs. 6,00,000',
            confidence: 0.9,
            evidence: { quote: 'EMD of Rs 6 lakh', sourceRef: 'page 1' },
          },
          { name: 'city', value: '[MOBILE_1]', confidence: 0.9, evidence: null },
        ],
      },
      SALE_NOTICE_PAGES,
    );
    expect(r.reservePrice).toMatchObject({
      value: 5_500_000,
      method: 'ai',
      confidence: 0.95,
      pageNumber: 1,
    });
    expect(r.emdAmount!.confidence).toBeCloseTo(0.27);
    expect(r.city).toBeUndefined();
  });
});

describe('mergeReadings', () => {
  const api: PartialFields = {
    reservePrice: {
      value: 5_500_000,
      evidence: 'reservePrice: 5500000',
      method: 'api',
      confidence: 0.95,
    },
  };
  const rule: PartialFields = {
    reservePrice: {
      value: 4_950_000,
      evidence: 'Reserve Price Rs. 49,50,000',
      method: 'rule',
      confidence: 0.75,
    },
  };
  const ai: PartialFields = {
    reservePrice: {
      value: 4_950_000,
      evidence: 'Reserve Price Rs. 49,50,000',
      method: 'ai',
      confidence: 0.9,
    },
    city: { value: 'Pune', evidence: 'Pune', method: 'ai', confidence: 0.9 },
  };

  it('prefers the most authoritative reading and reports disagreements', () => {
    const m = mergeReadings([api, rule, ai]);
    expect(m.fields.reservePrice!.value).toBe(5_500_000);
    expect(m.fields.city!.value).toBe('Pune');
    expect(m.conflicts).toHaveLength(1);
    expect(m.conflicts[0]!.field).toBe('reservePrice');
    expect(m.readings.filter((r) => r.field === 'reservePrice')).toHaveLength(3);
  });

  it('lets a strong reading beat a weak one from a better method', () => {
    const weakRule: PartialFields = {
      city: { value: 'Pun', evidence: 'x', method: 'rule', confidence: 0.3 },
    };
    expect(mergeReadings([weakRule, ai]).fields.city!.value).toBe('Pune');
  });
});
