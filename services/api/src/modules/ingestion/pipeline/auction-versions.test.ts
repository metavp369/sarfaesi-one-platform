import { describe, expect, it } from 'vitest';
import { scoreMatch } from '../matching/asset-matcher.js';
import { diffStates, type AuctionState } from './auction-versions.js';

const base: AuctionState = {
  reserve_price: 5_500_000,
  emd_amount: 550_000,
  bid_increment: 50_000,
  auction_starts_at: '2027-01-15T05:30:00.000Z',
  auction_ends_at: '2027-01-15T07:30:00.000Z',
  emd_deadline: null,
  inspection_from: null,
  inspection_to: null,
  auction_status: 'upcoming',
  possession_status: 'symbolic',
  auction_platform: 'BAANKNET',
};

describe('diffStates', () => {
  it('finds nothing when values match in different representations', () => {
    const fromDb = {
      ...base,
      reserve_price: '5500000.00' as unknown as number,
      auction_starts_at: new Date(base.auction_starts_at!) as unknown as string,
    };
    expect(diffStates(fromDb, base)).toEqual([]);
  });

  it('describes a price cut and a postponement', () => {
    const changes = diffStates(base, {
      ...base,
      reserve_price: 4_950_000,
      auction_starts_at: '2027-02-15T05:30:00.000Z',
    });
    expect(changes[0]).toBe('postponed');
    expect(changes).toContain('reserve price: 5500000 → 4950000');
  });

  it('ignores values a source stopped repeating', () => {
    expect(diffStates(base, { ...base, bid_increment: null })).toEqual([]);
  });
});

describe('scoreMatch', () => {
  const a = {
    id: 'a',
    address: 'Flat 302 Sunrise Residency Camp Pune',
    pincode: '411001',
    city: 'Pune',
    surveyNumber: 'Survey No. 45/2',
    areaValue: 950,
    areaUnit: 'sq_ft',
  };

  it('scores the same flat described twice as a strong suspect', () => {
    const b = { ...a, id: 'b', surveyNumber: 'S. No. 45/2', areaValue: 960 };
    const { score, signals } = scoreMatch(a, b, 0.72);
    expect(signals).toEqual({
      address_similarity: 0.72,
      pincode_match: true,
      survey_match: true,
      area_match: true,
    });
    expect(score).toBeGreaterThan(0.8);
  });

  it('keeps a neighbour in the same building below the threshold', () => {
    const neighbour = { ...a, id: 'c', surveyNumber: null, areaValue: 1200 };
    expect(scoreMatch(a, neighbour, 0.6).score).toBeLessThan(0.55);
  });
});
