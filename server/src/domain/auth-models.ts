export const SUPPORTED_LOCALES = ['es', 'en', 'fr', 'ht', 'pt', 'it'] as const;
export type LocaleCode = (typeof SUPPORTED_LOCALES)[number];

export const ROLE_CODES = ['super_admin', 'owner', 'branch_admin', 'waiter', 'kitchen', 'bar'] as const;
export type RoleCode = (typeof ROLE_CODES)[number];

export const PERMISSION_CODES = [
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
] as const;
export type PermissionCode = (typeof PERMISSION_CODES)[number];

/** Actions that may be granted on a specific branch of the shared portal. */
export const PORTAL_ACTIONS = ['read', 'create', 'update', 'delete'] as const;
export type PortalAction = (typeof PORTAL_ACTIONS)[number];

export type AccountStatus = 'active' | 'disabled';

export interface StoredUser {
  id: string;
  email: string;
  displayName: string;
  companyId: string | null;
  status: AccountStatus;
  preferredLocale: LocaleCode;
  emailVerifiedAt: string | null;
  passwordHash: string;
  sessionVersion: number;
  createdAt: string;
}

export interface RoleAssignment {
  id: string;
  userId: string;
  companyId: string | null;
  branchId: string | null;
  role: RoleCode;
  /** Optional for backwards compatibility with records created before M03-portal. */
  actions?: PortalAction[];
  createdAt: string;
}

export interface AuthSession {
  id: string;
  tokenHash: string;
  userId: string;
  sessionVersion: number;
  activeBranchId: string | null;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
}

export interface RecoveryChallenge {
  id: string;
  userId: string;
  tokenHash: string;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
}

export interface PublicUser {
  id: string;
  email: string;
  displayName: string;
  companyId: string | null;
  status: AccountStatus;
  preferredLocale: LocaleCode;
  emailVerified: boolean;
  createdAt: string;
}

export interface AuthProfile {
  user: PublicUser;
  roles: RoleAssignment[];
  permissions: PermissionCode[];
  branches: import('./models.ts').Branch[];
  activeBranchId: string | null;
  /** Effective branch-scoped actions for the shared Owner/branch-admin portal. */
  branchPermissions: Record<string, PortalAction[]>;
  operations: Record<string, ('waiter' | 'kitchen' | 'bar')[]>;
}
