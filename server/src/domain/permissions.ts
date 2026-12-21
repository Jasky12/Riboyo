import { PORTAL_ACTIONS, type PermissionCode, type PortalAction, type RoleAssignment, type RoleCode } from './auth-models.ts';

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
    'company:read',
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

export function defaultPortalActions(role: RoleCode): PortalAction[] {
  if (role === 'owner' || role === 'super_admin' || role === 'branch_admin') return [...PORTAL_ACTIONS];
  return ['read'];
}

export function portalActionsForAssignment(assignment: Pick<RoleAssignment, 'role' | 'actions'>): PortalAction[] {
  const fallback = defaultPortalActions(assignment.role);
  if (!assignment.actions?.length) return fallback;
  const allowed = new Set<PortalAction>(PORTAL_ACTIONS);
  const actions = [...new Set(assignment.actions)].filter((action): action is PortalAction => allowed.has(action));
  return actions.length ? actions : fallback;
}
