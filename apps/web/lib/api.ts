import { createApiClient } from '@sarfaesi/api-client';

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api/v1';

/** Server-side client for public data. Signed-in calls go through a BFF route that holds tokens in httpOnly cookies. */
export function serverApi(locale: string) {
  return createApiClient({ baseUrl: API_URL, locale });
}
