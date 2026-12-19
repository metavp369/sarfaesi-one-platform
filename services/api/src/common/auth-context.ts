import type { Permission, Principal, Role } from '@sarfaesi/shared-types';
import type { Request } from 'express';

/** The caller as established by AuthGuard. Anonymous callers are public visitors. */
export interface AuthContext {
  userId: string | null;
  roles: Principal[];
  organisationId: string | null;
  sessionFamilyId: string | null;
}

export const ANONYMOUS: AuthContext = {
  userId: null,
  roles: ['public_visitor'],
  organisationId: null,
  sessionFamilyId: null,
};

export interface AppRequest extends Request {
  auth?: AuthContext;
  requestId?: string;
}

export interface AccessTokenClaims {
  sub: string;
  roles: Role[];
  org: string | null;
  sid: string;
}

export type { Permission };
