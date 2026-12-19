import type {
  ApiErrorBody,
  AuthResponse,
  CurrentUser,
  HealthResponse,
  LoginRequest,
  OtpChallengeResponse,
  RegisterRequest,
  TokenPair,
  VerifyOtpRequest,
} from '@sarfaesi/shared-types';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody | undefined,
  ) {
    super(body?.message ?? `Request failed with status ${status}`);
    this.name = 'ApiError';
  }
}

/**
 * Where tokens live is platform-specific: httpOnly cookies via a BFF on web,
 * SecureStore/Keychain on mobile. The client only needs this interface.
 */
export interface TokenStore {
  get(): TokenPair | null | Promise<TokenPair | null>;
  set(tokens: TokenPair | null): void | Promise<void>;
}

export function memoryTokenStore(initial: TokenPair | null = null): TokenStore {
  let tokens = initial;
  return {
    get: () => tokens,
    set: (next) => {
      tokens = next;
    },
  };
}

export interface ApiClientOptions {
  /** e.g. https://api.sarfaesione.com/api/v1 */
  baseUrl: string;
  tokenStore?: TokenStore;
  fetch?: typeof fetch;
  locale?: string;
  /** Sent as x-client-platform so consent and audit records note the channel. */
  platform?: 'web' | 'android' | 'ios';
}

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

export function createApiClient(options: ApiClientOptions) {
  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  const store = options.tokenStore ?? memoryTokenStore();
  const base = options.baseUrl.replace(/\/$/, '');
  let refreshing: Promise<boolean> | null = null;

  async function raw<T>(method: Method, path: string, body?: unknown, auth = true): Promise<T> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (options.locale) headers['Accept-Language'] = options.locale;
    if (options.platform) headers['x-client-platform'] = options.platform;
    if (auth) {
      const tokens = await store.get();
      if (tokens) headers.Authorization = `Bearer ${tokens.accessToken}`;
    }
    const res = await doFetch(`${base}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.status === 204) return undefined as T;
    const text = await res.text();
    const json = text ? (JSON.parse(text) as unknown) : undefined;
    if (!res.ok) throw new ApiError(res.status, json as ApiErrorBody | undefined);
    return json as T;
  }

  async function refresh(): Promise<boolean> {
    const tokens = await store.get();
    if (!tokens) return false;
    try {
      const next = await raw<TokenPair>(
        'POST',
        '/auth/refresh',
        { refreshToken: tokens.refreshToken },
        false,
      );
      await store.set(next);
      return true;
    } catch {
      await store.set(null);
      return false;
    }
  }

  /** Authenticated request that refreshes once on 401, sharing one refresh across callers. */
  async function request<T>(method: Method, path: string, body?: unknown): Promise<T> {
    try {
      return await raw<T>(method, path, body);
    } catch (err) {
      if (!(err instanceof ApiError) || err.status !== 401) throw err;
      refreshing ??= refresh().finally(() => {
        refreshing = null;
      });
      if (!(await refreshing)) throw err;
      return raw<T>(method, path, body);
    }
  }

  return {
    request,
    health: () => raw<HealthResponse>('GET', '/health', undefined, false),
    auth: {
      register: (input: RegisterRequest) =>
        raw<OtpChallengeResponse>('POST', '/auth/register', input, false),
      login: (input: LoginRequest) =>
        raw<OtpChallengeResponse>('POST', '/auth/login', input, false),
      async verifyOtp(input: VerifyOtpRequest): Promise<AuthResponse> {
        const res = await raw<AuthResponse>('POST', '/auth/verify-otp', input, false);
        await store.set(res.tokens);
        return res;
      },
      async logout(): Promise<void> {
        const tokens = await store.get();
        if (tokens) {
          await raw<void>(
            'POST',
            '/auth/logout',
            { refreshToken: tokens.refreshToken },
            false,
          ).catch(() => undefined);
        }
        await store.set(null);
      },
      me: () => request<CurrentUser>('GET', '/auth/me'),
      refresh,
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
