import type { TokenStore } from '@sarfaesi/api-client';
import type { TokenPair } from '@sarfaesi/shared-types';

/** The subset of expo-secure-store we need, so this file has no native dependency yet. */
export interface SecureStorage {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

const KEY = 'so.tokens.v1';

/** Keeps tokens in the iOS Keychain / Android Keystore, never AsyncStorage. */
export function secureTokenStore(storage: SecureStorage): TokenStore {
  return {
    async get() {
      const raw = await storage.getItemAsync(KEY);
      return raw ? (JSON.parse(raw) as TokenPair) : null;
    },
    async set(tokens) {
      if (tokens) await storage.setItemAsync(KEY, JSON.stringify(tokens));
      else await storage.deleteItemAsync(KEY);
    },
  };
}
