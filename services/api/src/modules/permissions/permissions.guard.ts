import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { hasPermission, type Permission } from '@sarfaesi/shared-types';
import { ANONYMOUS, type AppRequest } from '../../common/auth-context.js';
import { REQUIRED_PERMISSIONS } from '../../common/decorators.js';
import { AuditService } from '../audit/audit.service.js';

/**
 * RBAC check against the shared role catalogue. Runs after AuthGuard.
 * Record-level rules (own case, own tenant) are enforced in services and, for
 * borrower data, by row-level security, i.e. RBAC + ABAC (ADR-015).
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly audit: AuditService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const required = this.reflector.getAllAndOverride<Permission[] | undefined>(
      REQUIRED_PERMISSIONS,
      [ctx.getHandler(), ctx.getClass()],
    );
    if (!required?.length) return true;

    const req = ctx.switchToHttp().getRequest<AppRequest>();
    const auth = req.auth ?? ANONYMOUS;
    const missing = required.filter((p) => !hasPermission(auth.roles, p));
    if (!missing.length) return true;
    if (!auth.userId) throw new UnauthorizedException('Sign in required');

    await this.audit
      .record({
        action: 'authz.denied',
        actorUserId: auth.userId,
        actorRoles: auth.roles,
        outcome: 'denied',
        requestId: req.requestId,
        ip: req.ip ?? null,
        metadata: { route: `${req.method} ${req.route?.path ?? req.path}`, missing },
      })
      .catch(() => undefined);
    throw new ForbiddenException('You do not have access to this resource');
  }
}
