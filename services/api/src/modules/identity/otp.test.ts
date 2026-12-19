import { describe, expect, it } from 'vitest';
import { generateOtp, hashOtp, otpMatches } from './otp.js';

describe('otp', () => {
  it('generates 6-digit codes', () => {
    for (let i = 0; i < 200; i++) expect(generateOtp()).toMatch(/^\d{6}$/);
  });

  it('binds the hash to the challenge and secret', () => {
    const h = hashOtp('s'.repeat(32), 'c1', '123456');
    expect(otpMatches('s'.repeat(32), 'c1', '123456', h)).toBe(true);
    expect(otpMatches('s'.repeat(32), 'c2', '123456', h)).toBe(false);
    expect(otpMatches('t'.repeat(32), 'c1', '123456', h)).toBe(false);
    expect(otpMatches('s'.repeat(32), 'c1', '654321', h)).toBe(false);
  });
});
