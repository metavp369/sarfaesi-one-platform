import { describe, expect, it } from 'vitest';
import { createAppContext, type SecureStorage } from './index.js';

function memoryStorage(): SecureStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItemAsync: async (k) => data.get(k) ?? null,
    setItemAsync: async (k, v) => void data.set(k, v),
    deleteItemAsync: async (k) => void data.delete(k),
  };
}

describe('mobile app context', () => {
  it('wires shared packages with the brand theme and Hindi copy', () => {
    const ctx = createAppContext({
      apiUrl: 'http://x',
      locale: 'hi',
      storage: memoryStorage(),
      platform: 'android',
    });
    expect(ctx.theme.brand.primary).toBe('#062B59');
    expect(ctx.t('common.signIn')).toBe('साइन इन करें');
  });
});
