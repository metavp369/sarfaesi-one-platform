import { createParamDecorator, SetMetadata, type ExecutionContext } from '@nestjs/common';
import type { Permission } from '@sarfaesi/shared-types';
import { ANONYMOUS, type AppRequest, type AuthContext } from './auth-context.js';

export const IS_PUBLIC = 'so:isPublic';
export const REQUIRED_PERMISSIONS = 'so:permissions';

/** Route is reachable without a token. A valid token, if sent, is still read. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Caller must hold every listed permission (RBAC). Ownership/tenant checks stay in services (ABAC). */
export const RequirePermissions = (...permissions: Permission[]) =>
  SetMetadata(REQUIRED_PERMISSIONS, permissions);

export const Auth = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthContext =>
    ctx.switchToHttp().getRequest<AppRequest>().auth ?? ANONYMOUS,
);
