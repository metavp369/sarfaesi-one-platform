import { describe, expect, it } from 'vitest';
import { catalogues, createTranslator, LOCALES, negotiateLocale } from './index.js';

function keys(obj: object, prefix = ''): string[] {
  return Object.entries(obj).flatMap(([k, v]) =>
    typeof v === 'string' ? [`${prefix}${k}`] : keys(v as object, `${prefix}${k}.`),
  );
}

describe('i18n', () => {
  it('has the same keys in every locale', () => {
    const reference = keys(catalogues.en).sort();
    for (const locale of LOCALES) expect(keys(catalogues[locale]).sort()).toEqual(reference);
  });

  it('keeps placeholders consistent across locales', () => {
    const t = {
      en: createTranslator('en'),
      hi: createTranslator('hi'),
      mr: createTranslator('mr'),
    };
    for (const locale of LOCALES) {
      const out = t[locale]('auth.otpSent', { mobile: '+91XXXXXX3210', minutes: 5 });
      expect(out).toContain('+91XXXXXX3210');
      expect(out).toContain('5');
      expect(out).not.toMatch(/\{\w+\}/);
    }
  });

  it('negotiates Accept-Language', () => {
    expect(negotiateLocale('mr-IN,mr;q=0.9,en;q=0.8')).toBe('mr');
    expect(negotiateLocale('fr-FR, hi;q=0.5')).toBe('hi');
    expect(negotiateLocale('de')).toBe('en');
    expect(negotiateLocale(undefined)).toBe('en');
  });
});
