/**
 * Role and permission catalogue (PRD §3, SO-ARCH-001 §12).
 *
 * This file is the single source of truth for RBAC. The database seeds the
 * same role names (database/migrations/0002_identity.sql) and an integration
 * test asserts the two stay in step.
 *
 * Public visitors are unauthenticated and have no stored role; the API treats
 * any request without a valid access token as `public_visitor`.
 */

export const ROLES = [
  'borrower',
  'buyer',
  'lawyer',
  'professional',
  'institutional_user',
  'institutional_admin',
  'admin',
  'super_admin',
] as const;

export type Role = (typeof ROLES)[number];

/** Pseudo-role for anonymous requests. Never persisted. */
export const PUBLIC_VISITOR = 'public_visitor' as const;
export type Principal = Role | typeof PUBLIC_VISITOR;

/** Roles a person may pick for themselves at sign-up. Everything else is granted. */
export const SELF_SERVICE_ROLES = ['borrower', 'buyer'] as const satisfies readonly Role[];
export type SelfServiceRole = (typeof SELF_SERVICE_ROLES)[number];

/**
 * Permissions are `resource:action[:scope]`. `:own` means the record must
 * belong to the caller; `:tenant` means it must belong to the caller's
 * organisation. Scope is enforced in the service layer and, for borrower data,
 * again by PostgreSQL row-level security.
 */
export const PERMISSIONS = [
  // Public marketplace
  'asset:read_public',
  'auction:read_public',
  'content:read',
  // Buyer / investor
  'watchlist:manage_own',
  'saved_search:manage_own',
  'alert:manage_own',
  'report:read_purchased',
  'service_request:create',
  // Borrower (private boundary)
  'borrower_profile:manage_own',
  'borrower_case:manage_own',
  'borrower_document:manage_own',
  'appointment:manage_own',
  // Professionals and lawyers
  'professional_profile:manage_own',
  'assignment:read_assigned',
  'assignment:update_assigned',
  'report:submit',
  'case_record:manage_assigned',
  'invoice:manage_own',
  // Institutional (tenant-scoped)
  'institution_dashboard:read_tenant',
  'institution_asset:manage_tenant',
  'institution_staff:manage_tenant',
  'analytics:read_tenant',
  'export:create_tenant',
  // Administration
  'admin:dashboard',
  'user:manage',
  'asset:verify',
  'asset:manage',
  'source:manage',
  'report:review',
  'content:manage',
  'professional:verify',
  'subscription:manage',
  'audit:read',
  'role:assign',
  'borrower_document:admin_access',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const PUBLIC: readonly Permission[] = ['asset:read_public', 'auction:read_public', 'content:read'];

const ADMIN: readonly Permission[] = [
  ...PUBLIC,
  'admin:dashboard',
  'user:manage',
  'asset:verify',
  'asset:manage',
  'source:manage',
  'report:review',
  'content:manage',
  'professional:verify',
  'subscription:manage',
  'audit:read',
];

export const ROLE_PERMISSIONS: Readonly<Record<Principal, readonly Permission[]>> = {
  public_visitor: PUBLIC,
  borrower: [
    ...PUBLIC,
    'borrower_profile:manage_own',
    'borrower_case:manage_own',
    'borrower_document:manage_own',
    'appointment:manage_own',
    'service_request:create',
  ],
  buyer: [
    ...PUBLIC,
    'watchlist:manage_own',
    'saved_search:manage_own',
    'alert:manage_own',
    'report:read_purchased',
    'service_request:create',
  ],
  lawyer: [
    ...PUBLIC,
    'professional_profile:manage_own',
    'assignment:read_assigned',
    'assignment:update_assigned',
    'case_record:manage_assigned',
    'appointment:manage_own',
    'invoice:manage_own',
  ],
  professional: [
    ...PUBLIC,
    'professional_profile:manage_own',
    'assignment:read_assigned',
    'assignment:update_assigned',
    'report:submit',
  ],
  institutional_user: [
    ...PUBLIC,
    'institution_dashboard:read_tenant',
    'institution_asset:manage_tenant',
    'analytics:read_tenant',
    'export:create_tenant',
  ],
  institutional_admin: [
    ...PUBLIC,
    'institution_dashboard:read_tenant',
    'institution_asset:manage_tenant',
    'institution_staff:manage_tenant',
    'analytics:read_tenant',
    'export:create_tenant',
  ],
  admin: ADMIN,
  // Borrower document access is deliberately not granted to `admin`: it is
  // purpose-limited (PRD §3.1 Role 7) and every use is audited.
  super_admin: [...ADMIN, 'role:assign', 'borrower_document:admin_access'],
};

/** Roles that must use MFA once it ships (SO-ARCH-001 §12.1). */
export const MFA_REQUIRED_ROLES: readonly Role[] = [
  'admin',
  'super_admin',
  'institutional_user',
  'institutional_admin',
];

export function permissionsFor(roles: readonly Principal[]): Set<Permission> {
  const out = new Set<Permission>();
  for (const role of roles) for (const p of ROLE_PERMISSIONS[role]) out.add(p);
  return out;
}

export function hasPermission(roles: readonly Principal[], permission: Permission): boolean {
  return roles.some((r) => ROLE_PERMISSIONS[r].includes(permission));
}

export function isRole(value: string): value is Role {
  return (ROLES as readonly string[]).includes(value);
}
