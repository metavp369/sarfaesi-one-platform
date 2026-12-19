import { ForbiddenException, UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import { ANONYMOUS, type AuthContext } from '../../common/auth-context.js';
import type { AuditService } from '../audit/audit.service.js';
import { PermissionsGuard } from './permissions.guard.js';

function ctx(auth: AuthContext): ExecutionContext {
  const req = { auth, method: 'GET', path: '/x', ip: '127.0.0.1', header: () => undefined };
  return {
    getHandler: () => () => undefined,
    getClass: () => class {},
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
}

function guard(required: string[] | undefined) {
  const reflector = { getAllAndOverride: () => required } as unknown as Reflector;
  const audit = { record: vi.fn(async () => undefined) } as unknown as AuditService;
  return { g: new PermissionsGuard(reflector, audit), audit };
}

const user = (roles: AuthContext['roles']): AuthContext => ({
  userId: 'u1',
  roles,
  organisationId: null,
  sessionFamilyId: 's1',
});

describe('PermissionsGuard', () => {
  it('allows routes without permission metadata', async () => {
    await expect(guard(undefined).g.canActivate(ctx(ANONYMOUS))).resolves.toBe(true);
  });

  it('lets a borrower manage their cases but not a buyer (scenario 2)', async () => {
    await expect(
      guard(['borrower_case:manage_own']).g.canActivate(ctx(user(['borrower']))),
    ).resolves.toBe(true);
    const { g, audit } = guard(['borrower_case:manage_own']);
    await expect(g.canActivate(ctx(user(['buyer'])))).rejects.toBeInstanceOf(ForbiddenException);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'authz.denied', outcome: 'denied' }),
    );
  });

  it('asks anonymous callers to sign in rather than forbidding them', async () => {
    await expect(
      guard(['watchlist:manage_own']).g.canActivate(ctx(ANONYMOUS)),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('keeps ordinary admins away from borrower documents', async () => {
    await expect(
      guard(['borrower_document:admin_access']).g.canActivate(ctx(user(['admin']))),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
