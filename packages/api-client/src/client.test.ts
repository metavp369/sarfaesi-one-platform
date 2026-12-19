import type { TokenPair } from '@sarfaesi/shared-types';
import { describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient, memoryTokenStore } from './index.js';

const pair = (n: number): TokenPair => ({
  accessToken: `access-${n}`,
  accessTokenExpiresAt: '2030-01-01T00:00:00Z',
  refreshToken: `refresh-${n}`.padEnd(40, 'x'),
  refreshTokenExpiresAt: '2030-01-01T00:00:00Z',
  tokenType: 'Bearer',
});

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('api client', () => {
  it('refreshes once on 401 and retries with the new token', async () => {
    const store = memoryTokenStore(pair(1));
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      const auth = new Headers(init?.headers).get('Authorization');
      if (u.endsWith('/auth/refresh')) return json(200, pair(2));
      if (auth === 'Bearer access-1') return json(401, { statusCode: 401, message: 'expired' });
      return json(200, { id: 'u1' });
    });
    const api = createApiClient({
      baseUrl: 'http://api/api/v1/',
      tokenStore: store,
      fetch: fetchMock,
    });

    await expect(api.auth.me()).resolves.toEqual({ id: 'u1' });
    expect((await store.get())?.accessToken).toBe('access-2');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('clears tokens and surfaces the 401 when refresh fails', async () => {
    const store = memoryTokenStore(pair(1));
    const fetchMock = vi.fn(async () => json(401, { statusCode: 401, message: 'nope' }));
    const api = createApiClient({ baseUrl: 'http://api', tokenStore: store, fetch: fetchMock });

    await expect(api.auth.me()).rejects.toBeInstanceOf(ApiError);
    expect(await store.get()).toBeNull();
  });
});
