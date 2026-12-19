import { LOCALE_LABELS, LOCALES, type Locale } from '@sarfaesi/i18n';
import { Container, Wordmark } from '@sarfaesi/ui';
import Link from 'next/link';

interface Props {
  locale: Locale;
  labels: { auctions: string; borrowers: string; investors: string; signIn: string };
}

export function SiteHeader({ locale, labels }: Props) {
  return (
    <header className="border-b border-border bg-background">
      <Container className="flex h-16 items-center justify-between gap-6">
        <Link href={`/${locale}`} aria-label="SARFAESI ONE home">
          <Wordmark />
        </Link>
        <nav className="hidden gap-6 text-sm font-medium text-text-muted md:flex">
          <Link href={`/${locale}/auctions`} className="hover:text-primary">
            {labels.auctions}
          </Link>
          <Link href={`/${locale}/borrower`} className="hover:text-primary">
            {labels.borrowers}
          </Link>
          <Link href={`/${locale}/buyer`} className="hover:text-primary">
            {labels.investors}
          </Link>
        </nav>
        <div className="flex items-center gap-3 text-sm">
          {LOCALES.map((l) => (
            <Link
              key={l}
              href={`/${l}`}
              hrefLang={l}
              aria-current={l === locale ? 'true' : undefined}
              className={
                l === locale ? 'font-semibold text-primary' : 'text-text-muted hover:text-primary'
              }
            >
              {LOCALE_LABELS[l]}
            </Link>
          ))}
        </div>
      </Container>
    </header>
  );
}
