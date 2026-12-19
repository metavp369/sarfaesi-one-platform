import { createApiClient } from '@sarfaesi/api-client';
import { brand, semantic } from '@sarfaesi/design-tokens';
import { createTranslator, type Locale } from '@sarfaesi/i18n';
import { secureTokenStore, type SecureStorage } from './secure-token-store.js';

export interface MobileConfig {
  apiUrl: string;
  locale: Locale;
  storage: SecureStorage;
  platform: 'android' | 'ios';
}

/**
 * Everything the screens need, built from the same packages the web uses:
 * one API client, one translation catalogue, one set of brand tokens.
 */
export function createAppContext(config: MobileConfig) {
  const tokenStore = secureTokenStore(config.storage);
  return {
    api: createApiClient({
      baseUrl: config.apiUrl,
      tokenStore,
      locale: config.locale,
      platform: config.platform,
    }),
    t: createTranslator(config.locale),
    theme: { brand, colors: semantic },
    platform: config.platform,
  };
}
