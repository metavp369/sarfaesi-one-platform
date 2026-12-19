import { en, type Messages } from './messages/en.js';
import { hi } from './messages/hi.js';
import { mr } from './messages/mr.js';

import { DEFAULT_LOCALE, LOCALES, type Locale } from '@sarfaesi/shared-types';

export { DEFAULT_LOCALE, LOCALES, type Locale };

export const LOCALE_LABELS: Record<Locale, string> = {
  en: 'English',
  hi: 'हिन्दी',
  mr: 'मराठी',
};

export const catalogues: Record<Locale, Messages> = { en, hi, mr };
export type { Messages };

type Join<K, P> = K extends string ? (P extends string ? `${K}.${P}` : never) : never;
type Paths<T> = {
  [K in keyof T]: T[K] extends string ? K & string : Join<K, Paths<T[K]>>;
}[keyof T];
export type MessageKey = Paths<Messages>;

function lookup(messages: Messages, key: string): string | undefined {
  let node: unknown = messages;
  for (const part of key.split('.')) {
    if (node && typeof node === 'object' && part in node)
      node = (node as Record<string, unknown>)[part];
    else return undefined;
  }
  return typeof node === 'string' ? node : undefined;
}

export function isLocale(value: string | undefined | null): value is Locale {
  return !!value && (LOCALES as readonly string[]).includes(value);
}

/** Picks the best supported locale from an Accept-Language header. */
export function negotiateLocale(acceptLanguage: string | null | undefined): Locale {
  if (!acceptLanguage) return DEFAULT_LOCALE;
  const ranked = acceptLanguage
    .split(',')
    .map((part) => {
      const [tag = '', q] = part.trim().split(';q=');
      return { lang: tag.toLowerCase().split('-')[0] ?? '', q: q ? Number(q) : 1 };
    })
    .sort((a, b) => b.q - a.q);
  const match = ranked.find((r) => isLocale(r.lang));
  return match ? (match.lang as Locale) : DEFAULT_LOCALE;
}

/**
 * Returns a translator for a locale. Missing keys fall back to English so a
 * partial translation never shows a raw key to a borrower.
 */
export function createTranslator(locale: Locale) {
  const messages = catalogues[locale];
  return function t(key: MessageKey, params?: Record<string, string | number>): string {
    const template = lookup(messages, key) ?? lookup(en, key) ?? key;
    if (!params) return template;
    return template.replace(/\{(\w+)\}/g, (match, name: string) =>
      name in params ? String(params[name]) : match,
    );
  };
}
