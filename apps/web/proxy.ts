import { negotiateLocale } from '@sarfaesi/i18n';
import { NextResponse, type NextRequest } from 'next/server';

const LOCALE_PREFIX = /^\/(en|hi|mr)(\/|$)/;

/** Sends locale-less paths to the visitor's language: cookie first, then Accept-Language. */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (LOCALE_PREFIX.test(pathname)) return NextResponse.next();

  const cookie = request.cookies.get('so_locale')?.value;
  const locale =
    cookie && /^(en|hi|mr)$/.test(cookie)
      ? cookie
      : negotiateLocale(request.headers.get('accept-language'));
  const url = request.nextUrl.clone();
  url.pathname = `/${locale}${pathname === '/' ? '' : pathname}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ['/((?!api|_next|.*\\..*).*)'],
};
