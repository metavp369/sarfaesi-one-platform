import { createTranslator, isLocale, LOCALES, type Locale } from '@sarfaesi/i18n';
import { notFound } from 'next/navigation';

export { LOCALES, type Locale };

/** Resolves the [locale] segment, 404ing on anything we do not support. */
export async function resolveLocale(params: Promise<{ locale: string }>): Promise<Locale> {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return locale;
}

export async function getT(params: Promise<{ locale: string }>) {
  const locale = await resolveLocale(params);
  return { locale, t: createTranslator(locale) };
}
