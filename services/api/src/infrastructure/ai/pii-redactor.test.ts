import { describe, expect, it } from 'vitest';
import { redactPii, restorePii } from './pii-redactor.js';

describe('redactPii', () => {
  const notice = [
    'To: Ramesh Kulkarni, PAN ABCPK1234F, Aadhaar 2345 6789 0123, mobile +91 98765 43210,',
    'email ramesh.k@example.com. Loan A/c No. 3012 4567 8901 23 is NPA.',
    'Outstanding Rs. 55,00,000 and reserve price 5500000 with EMD 550000 as on 15/01/2027.',
  ].join('\n');

  it('masks identifiers and keeps amounts and dates', () => {
    const { text, counts } = redactPii(notice);
    expect(text).not.toMatch(/ABCPK1234F|2345 6789 0123|98765 43210|ramesh\.k@|3012 4567 8901 23/);
    expect(text).toContain('[PAN_1]');
    expect(text).toContain('[AADHAAR_1]');
    expect(text).toContain('[MOBILE_1]');
    expect(text).toContain('[EMAIL_1]');
    expect(text).toContain('Loan A/c No. [ACCOUNT_1]');
    expect(text).toContain('5500000');
    expect(text).toContain('550000');
    expect(text).toContain('15/01/2027');
    expect(counts).toMatchObject({ PAN: 1, AADHAAR: 1, MOBILE: 1, EMAIL: 1, ACCOUNT: 1 });
  });

  it('uses one placeholder for repeated values and restores them', () => {
    const { text, mapping } = redactPii('PAN ABCPK1234F; again ABCPK1234F');
    expect(text).toBe('PAN [PAN_1]; again [PAN_1]');
    expect(restorePii(text, mapping)).toBe('PAN ABCPK1234F; again ABCPK1234F');
  });
});
