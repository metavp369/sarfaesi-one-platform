import { describe, expect, it } from 'vitest';
import { FieldEncryptionService } from './field-encryption.service.js';

const ring = new Map([
  ['k1', Buffer.alloc(32, 1)],
  ['k2', Buffer.alloc(32, 2)],
]);

describe('FieldEncryptionService', () => {
  it('round-trips and binds ciphertext to its record via AAD', () => {
    const svc = new FieldEncryptionService({
      FIELD_ENCRYPTION_KEYS: ring,
      FIELD_ENCRYPTION_ACTIVE_KEY_ID: 'k1',
    });
    const enc = svc.encrypt('LOAN-0012345678', 'case:abc');
    expect(enc.ciphertext.toString('utf8')).not.toContain('0012345678');
    expect(svc.decrypt(enc, 'case:abc')).toBe('LOAN-0012345678');
    expect(() => svc.decrypt(enc, 'case:other')).toThrow();
  });

  it('decrypts old data after the active key rotates', () => {
    const old = new FieldEncryptionService({
      FIELD_ENCRYPTION_KEYS: ring,
      FIELD_ENCRYPTION_ACTIVE_KEY_ID: 'k1',
    });
    const enc = old.encrypt('Flat 4, Kothrud');
    const rotated = new FieldEncryptionService({
      FIELD_ENCRYPTION_KEYS: ring,
      FIELD_ENCRYPTION_ACTIVE_KEY_ID: 'k2',
    });
    expect(rotated.decrypt(enc)).toBe('Flat 4, Kothrud');
    expect(rotated.encrypt('x').keyId).toBe('k2');
  });
});
