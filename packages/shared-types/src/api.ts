import type { ConsentPurpose, UserStatus } from './domain.js';
import type { Locale } from './locale.js';
import type { Role, SelfServiceRole } from './roles.js';

/** Standard error body returned by every API endpoint. */
export interface ApiErrorBody {
  statusCode: number;
  error: string;
  message: string;
  details?: unknown;
  requestId?: string;
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

// ---- Auth (SO-ARCH-001 §10.2) ---------------------------------------------

export interface RegisterRequest {
  fullName: string;
  mobile: string;
  email?: string;
  state?: string;
  city?: string;
  preferredLanguage: Locale;
  role: SelfServiceRole;
  /** Must include `account`. Other purposes are optional and recorded separately. */
  consents: ConsentPurpose[];
  /** Version of the privacy notice the user saw. */
  privacyNoticeVersion: string;
}

export interface LoginRequest {
  mobile: string;
}

export interface OtpChallengeResponse {
  challengeId: string;
  expiresAt: string;
  /** Present only when OTP_DEV_ECHO=true in a non-production environment. */
  devCode?: string;
}

export interface VerifyOtpRequest {
  challengeId: string;
  code: string;
  deviceName?: string;
}

export interface TokenPair {
  accessToken: string;
  accessTokenExpiresAt: string;
  refreshToken: string;
  refreshTokenExpiresAt: string;
  tokenType: 'Bearer';
}

export interface RefreshRequest {
  refreshToken: string;
}

export interface LogoutRequest {
  refreshToken: string;
}

export interface CurrentUser {
  id: string;
  fullName: string;
  mobile: string;
  email: string | null;
  status: UserStatus;
  preferredLanguage: Locale;
  roles: Role[];
  organisationId: string | null;
}

export interface AuthResponse {
  user: CurrentUser;
  tokens: TokenPair;
}

export interface HealthResponse {
  status: 'ok' | 'degraded';
  version: string;
  checks: Record<string, 'up' | 'down'>;
}
