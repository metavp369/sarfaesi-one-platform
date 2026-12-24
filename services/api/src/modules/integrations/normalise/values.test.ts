import { describe, expect, it } from 'vitest';
import {
  normalisePincode,
  normalisePossession,
  normalisePropertyType,
  parseArea,
  parseIndianDateTime,
  parseInr,
  stripPersonalReferences,
} from './values.js';

describe('parseInr', () => {
  it.each([
    ['Rs. 55,00,000/-', 5_500_000],
    ['₹ 1.25 Crore', 12_500_000],
    ['INR 12.5 lakh', 1_250_000],
    ['Rs.12.50 Lacs', 1_250_000],
    ['510000.00000', 510_000],
    [5_100_000, 5_100_000],
  ])('%s -> %d', (input, expected) => expect(parseInr(input)).toBe(expected));

  it('returns null for text without an amount', () =>
    expect(parseInr('to be announced')).toBeNull());
});

describe('parseIndianDateTime', () => {
  it('reads day-first dates as IST', () => {
    expect(parseIndianDateTime('15/01/2027 11:00 AM')).toBe('2027-01-15T05:30:00.000Z');
    expect(parseIndianDateTime('15.01.2027 at 14.30 hrs')).toBe('2027-01-15T09:00:00.000Z');
    expect(parseIndianDateTime('15th January 2027')).toBe('2027-01-14T18:30:00.000Z');
    expect(parseIndianDateTime('5-Sep-27 12:00 PM')).toBe('2027-09-05T06:30:00.000Z');
  });

  it('passes ISO strings through and rejects impossible dates', () => {
    expect(parseIndianDateTime('2026-12-20T06:00:00.000Z')).toBe('2026-12-20T06:00:00.000Z');
    expect(parseIndianDateTime('31/02/2027')).toBeNull();
    expect(parseIndianDateTime('13/13/2027')).toBeNull();
  });
});

describe('field normalisers', () => {
  it('maps property and possession wording', () => {
    expect(normalisePropertyType('Individual House')).toBe('residential');
    expect(normalisePropertyType('Agricultural Land')).toBe('agricultural');
    expect(normalisePropertyType('Industrial shed')).toBe('industrial');
    expect(normalisePossession('Symbolic')).toBe('symbolic');
    expect(normalisePossession('PHYSICAL POSSESSION')).toBe('physical');
  });

  it('reads areas and pincodes', () => {
    expect(parseArea('extent of 331.39 sq yds situated')).toMatchObject({
      value: 331.39,
      unit: 'sq_yd',
    });
    expect(parseArea('admeasuring 1,250 sq.ft.')).toMatchObject({ value: 1250, unit: 'sq_ft' });
    expect(parseArea('area 2 acres')).toMatchObject({ value: 2, unit: 'acre' });
    expect(normalisePincode('Warangal - 506 013')).toBe('506013');
    expect(normalisePincode('011001')).toBeNull();
  });
});

describe('stripPersonalReferences', () => {
  it('removes owner names and relations from a property address', () => {
    const { text, removed } = stripPersonalReferences(
      'H No: 11-5-34, Christian Colony, Warangal - 506 013 in name of Sri Test Owner S/o Test Parent',
    );
    expect(removed).toBe(true);
    expect(text).toBe('H No: 11-5-34, Christian Colony, Warangal - 506 013');
  });

  it('does not stop at the full stop of an honorific', () => {
    const { text } = stripPersonalReferences(
      'Flat No. 302, Sunrise Residency, Camp, Pune 411001, standing in the name of Mr. Test Owner S/o Test Parent',
    );
    expect(text).toBe('Flat No. 302, Sunrise Residency, Camp, Pune 411001');
  });

  it('leaves a clean address alone', () => {
    const address = 'Plot 7, Gat No. 118, Village Example, Nashik 422001';
    expect(stripPersonalReferences(address)).toEqual({ text: address, removed: false });
  });
});
