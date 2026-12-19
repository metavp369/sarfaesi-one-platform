import { describe, expect, it } from 'vitest';
import {
  hasPermission,
  PERMISSIONS,
  permissionsFor,
  ROLE_PERMISSIONS,
  ROLES,
  SELF_SERVICE_ROLES,
} from './roles.js';

describe('RBAC catalogue', () => {
  it('maps every role, including public_visitor, to known permissions', () => {
    for (const role of [...ROLES, 'public_visitor' as const]) {
      for (const p of ROLE_PERMISSIONS[role]) expect(PERMISSIONS).toContain(p);
    }
  });

  it('keeps buyers out of borrower data (ARCH §21.3 scenario 2)', () => {
    const buyer = permissionsFor(['buyer']);
    for (const p of buyer) expect(p.startsWith('borrower')).toBe(false);
  });

  it('only lets super_admin reach borrower documents administratively', () => {
    const holders = ROLES.filter((r) => hasPermission([r], 'borrower_document:admin_access'));
    expect(holders).toEqual(['super_admin']);
  });

  it('only allows borrower and buyer as self-service sign-up roles', () => {
    expect([...SELF_SERVICE_ROLES].sort()).toEqual(['borrower', 'buyer']);
  });

  it('grants everyone the public read permissions', () => {
    for (const role of ROLES) expect(hasPermission([role], 'asset:read_public')).toBe(true);
  });
});
