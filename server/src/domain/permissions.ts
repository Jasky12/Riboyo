import type { PermissionCode, RoleCode } from './auth-models.ts';

const ROLE_PERMISSIONS: Record<RoleCode, readonly PermissionCode[]> = {
  super_admin: [
    'profile:read',
    'profile:update',
    'session:logout',
    'session:change_password',
    'company:read',
    'branch:read',
    'branch:switch',
    'users:read',
    'roles:manage',
    'security:manage',
    'menu:read',
    'menu:manage',
  ],
  owner: [
    'profile:read',
    'profile:update',
    'session:logout',
    'session:change_password',
    'company:read',
    'branch:read',
    'branch:switch',
    'users:read',
    'roles:manage',
    'security:manage',
    'menu:read',
    'menu:manage',
  ],
  branch_admin: [
    'profile:read',
    'profile:update',
    'session:logout',
    'session:change_password',
    'branch:read',
    'branch:switch',
    'users:read',
    'menu:read',
  ],
  waiter: ['profile:read', 'profile:update', 'session:logout', 'session:change_password', 'branch:read'],
  kitchen: ['profile:read', 'profile:update', 'session:logout', 'session:change_password', 'branch:read'],
  bar: ['profile:read', 'profile:update', 'session:logout', 'session:change_password', 'branch:read'],
};

export function permissionsForRoles(roles: readonly RoleCode[]): PermissionCode[] {
  const permissions = new Set<PermissionCode>();
  for (const role of roles) {
    for (const permission of ROLE_PERMISSIONS[role]) {
      permissions.add(permission);
    }
  }
  return [...permissions].sort();
}

export function roleHasPermission(role: RoleCode, permission: PermissionCode): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

export function isBranchScopedRole(role: RoleCode): boolean {
  return role !== 'owner' && role !== 'super_admin';
}

export function isRoleCode(value: unknown): value is RoleCode {
  return typeof value === 'string' && (['super_admin', 'owner', 'branch_admin', 'waiter', 'kitchen', 'bar'] as string[]).includes(value);
}
