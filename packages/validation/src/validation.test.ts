import { describe, expect, it } from 'vitest';
import { inrAmount, indianMobile, registerSchema } from './index.js';

describe('indianMobile', () => {
  it.each(['9876543210', '+91 98765 43210', '09876543210', '91-9876543210'])(
    'normalises %s to E.164',
    (input) => {
      expect(indianMobile.parse(input)).toBe('+919876543210');
    },
  );

  it.each(['12345', '5876543210', '+1 9876543210', 'abcdefghij'])('rejects %s', (input) => {
    expect(indianMobile.safeParse(input).success).toBe(false);
  });
});

describe('inrAmount', () => {
  it('keeps decimals as strings', () => {
    expect(inrAmount.parse(5500000)).toBe('5500000');
    expect(inrAmount.parse('550000.50')).toBe('550000.50');
  });
  it('rejects negatives and three decimals', () => {
    expect(inrAmount.safeParse('-1').success).toBe(false);
    expect(inrAmount.safeParse('1.234').success).toBe(false);
  });
});

describe('registerSchema', () => {
  const base = {
    fullName: 'Asha Patil',
    mobile: '9876543210',
    role: 'borrower',
    consents: ['account'],
    privacyNoticeVersion: '2026-12',
  };

  it('accepts a minimal borrower sign-up and defaults language to English', () => {
    const parsed = registerSchema.parse(base);
    expect(parsed.preferredLanguage).toBe('en');
    expect(parsed.mobile).toBe('+919876543210');
  });

  it('requires account consent', () => {
    expect(
      registerSchema.safeParse({ ...base, consents: ['marketing_communications'] }).success,
    ).toBe(false);
  });

  it('refuses privileged roles at self sign-up', () => {
    expect(registerSchema.safeParse({ ...base, role: 'admin' }).success).toBe(false);
  });
});
