import { LOCALES } from '@sarfaesi/i18n';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { SiteHeader } from '../../components/site-header';
import { getT } from '../../lib/i18n';
import '../globals.css';

export function generateStaticParams() {
  return LOCALES.map((locale) => ({ locale }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { t, locale } = await getT(params);
  return {
    title: {
      default: `${t('common.appName')} | ${t('common.tagline')}`,
      template: `%s | ${t('common.appName')}`,
    },
    description: t('home.heroBody'),
    alternates: { languages: Object.fromEntries(LOCALES.map((l) => [l, `/${l}`])) },
    openGraph: { locale },
  };
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { t, locale } = await getT(params);
  return (
    <html lang={locale}>
      <body>
        <SiteHeader
          locale={locale}
          labels={{
            auctions: t('nav.auctions'),
            borrowers: t('nav.borrowers'),
            investors: t('nav.investors'),
            signIn: t('common.signIn'),
          }}
        />
        <main>{children}</main>
        <footer className="mt-24 border-t border-border py-8 text-center text-sm text-text-muted">
          {t('common.appName')} · {t('common.positioning')}
          <p className="mx-auto mt-2 max-w-2xl text-xs">{t('legal.notLegalAdvice')}</p>
        </footer>
      </body>
    </html>
  );
}
