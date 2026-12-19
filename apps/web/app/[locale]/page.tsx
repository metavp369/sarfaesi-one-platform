import { Button, Card, Container } from '@sarfaesi/ui';
import Link from 'next/link';
import { getT } from '../../lib/i18n';

export default async function Home({ params }: { params: Promise<{ locale: string }> }) {
  const { t, locale } = await getT(params);
  return (
    <>
      <section className="bg-surface-inverse text-text-inverse">
        <Container className="py-20">
          <p className="text-sm font-semibold uppercase tracking-wider text-accent">
            {t('common.tagline')}
          </p>
          <h1 className="mt-4 max-w-3xl text-4xl font-bold leading-tight md:text-5xl">
            {t('home.heroTitle')}
          </h1>
          <p className="mt-6 max-w-2xl text-lg text-navy-100">{t('home.heroBody')}</p>
          <form action={`/${locale}/auctions`} className="mt-10 flex max-w-2xl gap-3" role="search">
            <input
              name="q"
              type="search"
              placeholder={t('home.searchPlaceholder')}
              aria-label={t('home.searchPlaceholder')}
              className="h-12 flex-1 rounded-md bg-white px-4 text-text placeholder:text-text-muted"
            />
            <Button type="submit" variant="accent" size="lg">
              {t('nav.auctions')}
            </Button>
          </form>
        </Container>
      </section>
      <Container className="grid gap-6 py-16 md:grid-cols-2">
        <Card>
          <h2 className="text-xl font-semibold text-primary">{t('nav.borrowers')}</h2>
          <p className="mt-2 text-text-muted">{t('home.borrowerCta')}</p>
          <Link
            href={`/${locale}/borrower`}
            className="mt-4 inline-block font-semibold text-accent-hover"
          >
            {t('common.continue')} →
          </Link>
        </Card>
        <Card>
          <h2 className="text-xl font-semibold text-primary">{t('nav.investors')}</h2>
          <p className="mt-2 text-text-muted">{t('home.investorCta')}</p>
          <Link
            href={`/${locale}/auctions`}
            className="mt-4 inline-block font-semibold text-accent-hover"
          >
            {t('common.continue')} →
          </Link>
        </Card>
      </Container>
    </>
  );
}
