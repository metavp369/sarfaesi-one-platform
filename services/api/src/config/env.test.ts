import { describe, expect, it } from 'vitest';
import { loadEnv } from './env.js';

const key = Buffer.alloc(32, 7).toString('base64');
const base = {
  DATABASE_URL: 'postgres://localhost/db',
  JWT_ACCESS_SECRET: 'x'.repeat(32),
  OTP_HMAC_SECRET: 'y'.repeat(32),
  FIELD_ENCRYPTION_KEYS: `k1:${key}`,
  FIELD_ENCRYPTION_ACTIVE_KEY_ID: 'k1',
};

describe('env', () => {
  it('applies safe defaults', () => {
    const env = loadEnv(base);
    expect(env.OTP_DEV_ECHO).toBe(false);
    expect(env.AWS_REGION).toBe('ap-south-1');
    expect(env.FIELD_ENCRYPTION_KEYS.get('k1')).toHaveLength(32);
  });

  it('refuses OTP echo and console SMS in production', () => {
    expect(() => loadEnv({ ...base, NODE_ENV: 'production', OTP_DEV_ECHO: 'true' })).toThrow(
      /OTP_DEV_ECHO/,
    );
    expect(() => loadEnv({ ...base, NODE_ENV: 'production' })).toThrow(/SMS_DRIVER/);
  });

  it('rejects short secrets and bad keys', () => {
    expect(() => loadEnv({ ...base, JWT_ACCESS_SECRET: 'short' })).toThrow(/JWT_ACCESS_SECRET/);
    expect(() => loadEnv({ ...base, FIELD_ENCRYPTION_KEYS: 'k1:abcd' })).toThrow(/32 bytes/);
    expect(() => loadEnv({ ...base, FIELD_ENCRYPTION_ACTIVE_KEY_ID: 'k9' })).toThrow(/Active key/);
  });
});
