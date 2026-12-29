import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { AppError } from '../domain/errors.ts';
import { allowsSimulation } from '../security/environment.ts';
import {
  SUPPORTED_LOCALES,
  type AuthProfile,
  type AuthSession,
  type LocaleCode,
  type PermissionCode,
  type PortalAction,
  type PublicUser,
  type RecoveryChallenge,
  type RoleAssignment,
  type RoleCode,
  type StoredUser,
} from '../domain/auth-models.ts';
import { operationalAccess, type Operation, isBranchScopedRole, isRoleCode, permissionsForRoles, portalActionsForAssignment } from '../domain/permissions.ts';
import { assertRecord, requiredText } from '../domain/validation.ts';
import type { Branch, Company } from '../domain/models.ts';
import { hashPassword, needsPasswordRehash, validatePassword, verifyPassword } from '../security/password.ts';
import { IdentityRepository } from '../repositories/identity.repository.ts';

const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const SESSION_IDLE_TTL_MS = 4 * 60 * 60 * 1000;
const RECOVERY_TTL_MS = 15 * 60 * 1000;
const GENERIC_LOGIN_MESSAGE = 'The email or password is not valid';
const GENERIC_RECOVERY_MESSAGE = 'If the account exists, recovery can continue in this browser';

export interface AuthResult {
  profile: AuthProfile;
  sessionToken: string;
}

export interface RecoveryRequestResult {
  accepted: true;
  message: string;
  recoveryCookie?: string;
}

export interface AuthContext {
  user: StoredUser;
  session: AuthSession;
  roles: RoleAssignment[];
  roleCodes: RoleCode[];
  permissions: PermissionCode[];
  branchPermissions: Record<string, PortalAction[]>;
}

export interface AdminCompanySummary extends Company {
  ownerCount: number;
  owners: Array<{ displayName: string; createdAt: string }>;
  branchCount: number;
  userCount: number;
}

export class AuthService {
  private readonly store: IdentityRepository;
  private readonly failedLogins = new Map<string, { count: number; blockedUntil: number }>();

  constructor(store: IdentityRepository) {
    this.store = store;
  }

  async registerOwner(input: unknown): Promise<AuthResult> {
    assertRecord(input);
    const displayName = requiredText(input['displayName'], 'displayName', 80);
    const email = normalizeEmail(requiredText(input['email'], 'email', 254));
    const password = requiredText(input['password'], 'password', 128);
    const companyName = requiredText(input['companyName'], 'companyName', 120);
    const branchName = requiredText(input['branchName'], 'branchName', 120);
    const city = requiredText(input['city'], 'city', 80);
    validatePassword(password);
    if (!isEmail(email)) {
      throw new AppError('INVALID_FIELD', 400, 'email must be valid', { field: 'email' });
    }
    if (this.store.getUserByEmail(email)) {
      throw new AppError('ACCOUNT_ALREADY_EXISTS', 409, 'An account with this email already exists');
    }

    const passwordHash = await hashPassword(password);
    const company: Company = this.store.createCompany({ name: companyName, slug: uniqueSlug(companyName, this.store), city });
    const branch: Branch = this.store.createBranch({
      companyId: company.id,
      name: branchName,
      slug: uniqueSlug(branchName, this.store),
      city,
    });
    const user = this.store.createUser({
      email,
      displayName,
      companyId: company.id,
      status: 'active',
      preferredLocale: readLocale(input['preferredLocale']),
      emailVerifiedAt: new Date().toISOString(),
      passwordHash,
    });
    this.store.createRoleAssignment({ userId: user.id, companyId: company.id, branchId: null, role: 'owner' });
    const issued = this.issueSession(user, branch.id);
    return { sessionToken: issued.token, profile: this.profileFromContext(issued.context) };
  }

  async login(input: unknown, ip = 'unknown', audit = true): Promise<AuthResult> {
    assertRecord(input);
    const email = normalizeEmail(requiredText(input['email'], 'email', 254));
    const password = requiredText(input['password'], 'password', 128);
    const key = `${ip}|${email}`;
    if (!this.store.persistent) this.assertLoginRate(key);
    const user = this.store.getUserByEmail(email);
    const company = user?.companyId ? this.store.getCompany(user.companyId) : undefined;
    if (!user || user.status !== 'active' || (company && company.status !== 'active') || !user.emailVerifiedAt || !await verifyPassword(password, user.passwordHash)) {
      if (!this.store.persistent) this.recordLoginFailure(key);
      throw new AppError('AUTH_INVALID_CREDENTIALS', 401, GENERIC_LOGIN_MESSAGE);
    }
    if (!this.store.persistent) this.failedLogins.delete(key);
    const authenticatedUser = needsPasswordRehash(user.passwordHash)
      ? this.store.bumpUserSessionVersion(this.store.updateUser(user.id, { passwordHash: await hashPassword(password) }).id)
      : user;
    const issued = this.issueSession(authenticatedUser, this.defaultBranchForUser(authenticatedUser));
    if (audit) this.securityAudit(authenticatedUser, 'security.login_succeeded');
    return { sessionToken: issued.token, profile: this.profileFromContext(issued.context) };
  }

  getProfile(sessionToken: string | undefined): AuthProfile | null {
    if (!sessionToken) return null;
    try {
      return this.profileFromContext(this.requireContext(sessionToken));
    } catch (error) {
      if (error instanceof AppError && error.code === 'AUTH_UNAUTHENTICATED') return null;
      throw error;
    }
  }

  logout(sessionToken: string | undefined): void {
    if (!sessionToken) return;
    const session = this.store.getSessionByTokenHash(hashToken(sessionToken));
    if (session) {
      const user = this.store.getUserById(session.userId);
      if (user) this.securityAudit(user, 'security.logout');
      this.store.deleteSession(session.id);
    }
  }

  updateProfile(sessionToken: string | undefined, input: unknown): AuthProfile {
    const context = this.requireContext(sessionToken);
    this.requirePermission(context, 'profile:update');
    assertRecord(input);
    const allowed = new Set(['displayName', 'preferredLocale']);
    for (const key of Object.keys(input)) {
      if (!allowed.has(key)) throw new AppError('INVALID_FIELD', 400, `${key} cannot be changed`, { field: key });
    }
    const patch: { displayName?: string; preferredLocale?: LocaleCode } = {};
    if ('displayName' in input) patch.displayName = requiredText(input['displayName'], 'displayName', 80);
    if ('preferredLocale' in input) patch.preferredLocale = readLocale(input['preferredLocale']);
    const user = this.store.updateUser(context.user.id, patch);
    return this.profileFromContext({ ...context, user });
  }

  async changePassword(sessionToken: string | undefined, input: unknown): Promise<AuthResult> {
    const context = this.requireContext(sessionToken);
    this.requirePermission(context, 'session:change_password');
    assertRecord(input);
    const currentPassword = requiredText(input['currentPassword'], 'currentPassword', 128);
    const newPassword = requiredText(input['newPassword'], 'newPassword', 128);
    validatePassword(newPassword);
    if (!await verifyPassword(currentPassword, context.user.passwordHash)) {
      throw new AppError('AUTH_INVALID_PASSWORD', 401, 'The current password is not valid');
    }
    const updated = this.store.updateUser(context.user.id, { passwordHash: await hashPassword(newPassword) });
    const versioned = this.store.bumpUserSessionVersion(updated.id);
    this.store.deleteSessionsForUser(versioned.id);
    this.securityAudit(versioned, 'security.password_changed');
    const issued = this.issueSession(versioned, context.session.activeBranchId);
    return { sessionToken: issued.token, profile: this.profileFromContext(issued.context) };
  }

  requestRecovery(input: unknown): RecoveryRequestResult {
    if (!allowsSimulation()) throw new AppError('RECOVERY_DISABLED', 404, 'Recovery unavailable');
    assertRecord(input);
    const email = normalizeEmail(requiredText(input['email'], 'email', 254));
    const user = this.store.getUserByEmail(email);
    if (!user || !user.companyId || user.status !== 'active') return { accepted: true, message: GENERIC_RECOVERY_MESSAGE };
    const rawToken = randomBytes(32).toString('base64url');
    const challenge: RecoveryChallenge = this.store.createRecoveryChallenge({
      userId: user.id,
      tokenHash: hashToken(rawToken),
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + RECOVERY_TTL_MS).toISOString(),
      usedAt: null,
    });
    return {
      accepted: true,
      message: GENERIC_RECOVERY_MESSAGE,
      recoveryCookie: `${challenge.id}.${rawToken}`,
    };
  }

  async confirmRecovery(recoveryCookie: string | undefined, input: unknown): Promise<void> {
    if (!allowsSimulation()) throw new AppError('RECOVERY_DISABLED', 404, 'Recovery unavailable');
    if (!recoveryCookie) throw new AppError('RECOVERY_INVALID', 400, 'The recovery request is not valid');
    assertRecord(input);
    const newPassword = requiredText(input['newPassword'], 'newPassword', 128);
    validatePassword(newPassword);
    const separator = recoveryCookie.indexOf('.');
    const challengeId = separator > 0 ? recoveryCookie.slice(0, separator) : '';
    const rawToken = separator > 0 ? recoveryCookie.slice(separator + 1) : '';
    const challenge = this.store.getRecoveryChallenge(challengeId);
    if (!challenge || challenge.usedAt || Date.parse(challenge.expiresAt) <= Date.now() || !safeToken(rawToken, challenge.tokenHash)) {
      throw new AppError('RECOVERY_INVALID', 400, 'The recovery request is not valid');
    }
    const user = this.store.getUserById(challenge.userId);
    if (!user || user.status !== 'active') throw new AppError('RECOVERY_INVALID', 400, 'The recovery request is not valid');
    this.store.updateUser(user.id, { passwordHash: await hashPassword(newPassword) });
    this.store.bumpUserSessionVersion(user.id);
    this.store.deleteSessionsForUser(user.id);
    this.store.updateRecoveryChallenge(challenge.id, { usedAt: new Date().toISOString() });
    this.securityAudit(user, 'security.recovery_completed');
  }

  switchBranch(sessionToken: string | undefined, branchId: unknown): AuthProfile {
    const context = this.requireContext(sessionToken);
    this.requirePermission(context, 'branch:switch');
    const targetBranchId = requiredText(branchId, 'branchId', 120);
    if (!this.canAccessBranch(context, targetBranchId)) {
      throw new AppError('BRANCH_ACCESS_DENIED', 403, 'The branch is not available for this account');
    }
    const session = this.store.updateSession(context.session.id, { activeBranchId: targetBranchId, lastSeenAt: new Date().toISOString() });
    return this.profileFromContext({ ...context, session });
  }

  listUsers(sessionToken: string | undefined): PublicUser[] {
    const context = this.requireContext(sessionToken);
    this.requirePermission(context, 'users:read');
    return this.store
      .listUsers()
      .filter((user) => this.canSeeUser(context, user))
      .map(toPublicUser);
  }

  getUser(sessionToken: string | undefined, targetUserId: string): PublicUser {
    const context = this.requireContext(sessionToken);
    this.requirePermission(context, 'users:read');
    const target = this.store.getUserById(targetUserId);
    if (!target || !this.canSeeUser(context, target)) {
      throw new AppError('RESOURCE_NOT_FOUND', 404, 'The requested resource was not found');
    }
    return toPublicUser(target);
  }

  assignRole(sessionToken: string | undefined, input: unknown): RoleAssignment {
    const context = this.requireContext(sessionToken);
    this.requirePermission(context, 'roles:manage');
    assertRecord(input);
    const targetUserId = requiredText(input['targetUserId'], 'targetUserId', 120);
    const roleValue = requiredText(input['role'], 'role', 40);
    const branchId = input['branchId'] === undefined || input['branchId'] === null ? null : requiredText(input['branchId'], 'branchId', 120);
    if (!isRoleCode(roleValue) || roleValue === 'super_admin') {
      throw new AppError('INVALID_FIELD', 400, 'This role cannot be assigned through the public owner flow', { field: 'role' });
    }
    if (targetUserId === context.user.id) {
      throw new AppError('PRIVILEGE_ESCALATION_DENIED', 403, 'An account cannot modify its own privileges');
    }
    const target = this.store.getUserById(targetUserId);
    if (!target || !this.canSeeUser(context, target)) {
      throw new AppError('RESOURCE_NOT_FOUND', 404, 'The requested resource was not found');
    }
    if (roleValue === 'owner' && !context.roleCodes.includes('super_admin')) {
      throw new AppError('PRIVILEGE_ESCALATION_DENIED', 403, 'Only Super Admin can grant Owner');
    }
    if (isBranchScopedRole(roleValue)) {
      if (!branchId || this.store.getBranch(branchId)?.companyId !== target.companyId || !this.canAccessBranch(context, branchId)) {
        throw new AppError('BRANCH_ACCESS_DENIED', 403, 'The branch is not available for this account');
      }
    } else if (branchId) {
      throw new AppError('INVALID_FIELD', 400, 'This role is not branch scoped', { field: 'branchId' });
    }
    const existing = this.store.getRoleAssignmentsForUser(targetUserId).find((item) => item.role === roleValue && item.branchId === branchId);
    if (existing) return existing;
    return this.store.createRoleAssignment({ userId: targetUserId, companyId: target.companyId, branchId, role: roleValue });
  }

  revokeRole(sessionToken: string | undefined, assignmentId: string): void {
    const context = this.requireContext(sessionToken);
    this.requirePermission(context, 'roles:manage');
    const assignment = this.store.getRoleAssignment(assignmentId);
    if (!assignment || assignment.userId === context.user.id || !this.canAccessCompany(context, assignment.companyId)) {
      throw new AppError('RESOURCE_NOT_FOUND', 404, 'The requested resource was not found');
    }
    if (assignment.role === 'owner' || assignment.role === 'super_admin') {
      throw new AppError('PRIVILEGE_ESCALATION_DENIED', 403, 'Owner access requires an explicit account workflow');
    }
    this.store.deleteRoleAssignment(assignmentId);
  }

  listAdminCompanies(sessionToken: string | undefined, query?: string): AdminCompanySummary[] {
    const context = this.requireContext(sessionToken);
    this.requireSuperAdmin(context);
    const needle = query?.trim().toLocaleLowerCase() ?? '';
    return this.store.listCompanies()
      .filter((company) => !needle || `${company.id} ${company.name} ${company.slug}`.toLocaleLowerCase().includes(needle))
      .map((company) => {
        const companyUsers = this.store.listUsers().filter((user) => user.companyId === company.id);
        const owners = companyUsers
          .filter((user) => this.store.getRoleAssignmentsForUser(user.id).some((role) => role.role === 'owner'))
          .map((user) => ({ displayName: user.displayName, createdAt: user.createdAt }));
        return {
          ...company,
          ownerCount: owners.length,
          owners,
          branchCount: this.store.getBranchesForCompany(company.id).length,
          userCount: companyUsers.length,
        };
      });
  }

  adminOverview(sessionToken: string | undefined): { companies: number; activeCompanies: number; suspendedCompanies: number; users: number; branches: number; recentAudit: ReturnType<IdentityRepository['listAuditEvents']> } {
    const context = this.requireContext(sessionToken);
    this.requireSuperAdmin(context);
    const companies = this.store.listCompanies();
    return {
      companies: companies.length,
      activeCompanies: companies.filter((company) => company.status === 'active').length,
      suspendedCompanies: companies.filter((company) => company.status === 'suspended').length,
      users: this.store.listUsers().length,
      branches: companies.reduce((total, company) => total + this.store.getBranchesForCompany(company.id).length, 0),
      recentAudit: this.store.listAuditEvents().slice(-10).reverse(),
    };
  }

  setCompanyStatus(sessionToken: string | undefined, companyId: string, status: Company['status']): AdminCompanySummary {
    const context = this.requireContext(sessionToken);
    this.requireSuperAdmin(context);
    if (status !== 'active' && status !== 'suspended') throw new AppError('INVALID_FIELD', 400, 'Unsupported company status', { field: 'status' });
    const company = this.store.getCompany(companyId);
    if (!company) throw new AppError('RESOURCE_NOT_FOUND', 404, 'The requested company was not found');
    const updated = this.store.updateCompanyStatus(companyId, status);
    if (status === 'suspended') this.store.deleteSessionsForCompany(companyId);
    this.store.createAuditEvent({ actorUserId: context.user.id, action: status === 'active' ? 'company.activated' : 'company.suspended', companyId });
    return this.listAdminCompanies(sessionToken).find((item) => item.id === updated.id) as AdminCompanySummary;
  }

  private requireSuperAdmin(context: AuthContext): void {
    if (!context.roleCodes.includes('super_admin')) throw new AppError('AUTH_FORBIDDEN', 403, 'Super Admin access is required');
  }

  requireContext(sessionToken: string | undefined, touch = true): AuthContext {
    if (!sessionToken) throw new AppError('AUTH_UNAUTHENTICATED', 401, 'Authentication is required');
    const session = this.store.getSessionByTokenHash(hashToken(sessionToken));
    const now = Date.now();
    const expiresAt = session ? Date.parse(session.expiresAt) : NaN;
    const lastSeenAt = session ? Date.parse(session.lastSeenAt) : NaN;
    if (!session || !Number.isFinite(expiresAt) || expiresAt <= now || !Number.isFinite(lastSeenAt) || lastSeenAt + SESSION_IDLE_TTL_MS <= now) {
      if (session && touch) this.store.deleteSession(session.id);
      throw new AppError('AUTH_UNAUTHENTICATED', 401, 'Authentication is required');
    }
    const user = this.store.getUserById(session.userId);
    const company = user?.companyId ? this.store.getCompany(user.companyId) : undefined;
    if (!user || user.status !== 'active' || (company && company.status !== 'active') || user.sessionVersion !== session.sessionVersion || !user.emailVerifiedAt) {
      if (touch) this.store.deleteSession(session.id);
      throw new AppError('AUTH_SESSION_REVOKED', 401, 'The session is no longer valid');
    }
    const roles = this.activeRoles(user.id);
    const roleCodes = roles.map((item) => item.role);
    const permissions = permissionsForRoles(roleCodes);
    const branchPermissions = this.branchPermissionsForRoles(roleCodes, roles);
    const sole = this.store.persistent ? this.defaultBranchForUser(user) : null;
    if (!touch) return { user, session: sole ? { ...session, activeBranchId: sole } : session,
      roles, roleCodes, permissions, branchPermissions };
    if (sole && session.activeBranchId !== sole) {
      const updated = this.store.updateSession(session.id, {activeBranchId: sole, lastSeenAt: new Date().toISOString()});
      return { user, session: updated, roles, roleCodes, permissions, branchPermissions };
    }
    if (session.activeBranchId && !this.canAccessBranch({ user, session, roles, roleCodes, permissions, branchPermissions }, session.activeBranchId)) {
      const updatedSession = this.store.updateSession(session.id, { activeBranchId: null, lastSeenAt: new Date().toISOString() });
      return { user, session: updatedSession, roles, roleCodes, permissions, branchPermissions };
    }
    const updatedSession = this.store.updateSession(session.id, { lastSeenAt: new Date().toISOString() });
    return { user, session: updatedSession, roles, roleCodes, permissions, branchPermissions };
  }

  private activeRoles(id: string): RoleAssignment[] {
    return this.store.getRoleAssignmentsForUser(id).filter(role =>
      !role.branchId || this.store.getBranch(role.branchId)?.status === 'active');
  }

  private profileFromContext(context: AuthContext): AuthProfile {
    const branches = this.branchesForContext(context);
    return {
      user: toPublicUser(context.user),
      roles: context.roles,
      permissions: context.permissions,
      branches,
      activeBranchId: context.session.activeBranchId,
      branchPermissions: context.branchPermissions,
      operations: Object.fromEntries(branches.map(branch => [
        branch.id, (['waiter','kitchen','bar'] as const).filter(op=>this.canOperate(context,branch.id,op)),
      ])),
    };
  }

  branchesForContext(context: AuthContext): Branch[] {
    if (context.roleCodes.includes('super_admin')) return [];
    if (!context.user.companyId) return [];
    if (context.roleCodes.includes('owner')) return this.store.getBranchesForCompany(context.user.companyId);
    const branchIds = new Set(context.roles.filter((item) => item.branchId).map((item) => item.branchId as string));
    return this.store.getBranchesForCompany(context.user.companyId).filter((branch) => branchIds.has(branch.id));
  }

  /** Returns whether a caller can perform an action on the requested branch. */
  canOperate(context: AuthContext, branchId: string, operation: Operation): boolean {
    return this.canAccessBranch(context, branchId) && operationalAccess(
      context.roles, context.user.companyId!, branchId, operation,
    );
  }

  canPerformBranchAction(context: AuthContext, branchId: string, action: PortalAction): boolean {
    if (context.roleCodes.includes('super_admin') || context.roleCodes.includes('owner')) return this.canAccessBranch(context, branchId);
    return this.canAccessBranch(context, branchId) && Boolean(context.branchPermissions[branchId]?.includes(action));
  }

  requireBranchAction(context: AuthContext, branchId: string, action: PortalAction): void {
    if (!this.canPerformBranchAction(context, branchId, action)) {
      throw new AppError('AUTH_FORBIDDEN', 403, `The account is not authorized to ${action} on this branch`);
    }
  }

  private canAccessBranch(context: AuthContext, branchId: string): boolean {
    const branch = this.store.getBranch(branchId);
    if (!branch || branch.status !== 'active') return false;
    if (context.roleCodes.includes('super_admin')) return false;
    if (!context.user.companyId || branch.companyId !== context.user.companyId) return false;
    if (context.roleCodes.includes('owner')) return true;
    return context.roles.some((assignment) => assignment.branchId === branchId);
  }

  private canAccessCompany(context: AuthContext, companyId: string | null): boolean {
    return context.roleCodes.includes('super_admin') || Boolean(companyId && companyId === context.user.companyId);
  }

  private canSeeUser(context: AuthContext, target: StoredUser): boolean {
    if (!this.canAccessCompany(context, target.companyId)) return false;
    if (context.roleCodes.includes('super_admin') || context.roleCodes.includes('owner')) return true;
    const visibleBranchIds = new Set(context.roles.filter((assignment) => assignment.role === 'branch_admin').map((assignment) => assignment.branchId as string));
    return this.store.getRoleAssignmentsForUser(target.id).some((assignment) => assignment.branchId && visibleBranchIds.has(assignment.branchId));
  }

  private requirePermission(context: AuthContext, permission: PermissionCode): void {
    if (!context.permissions.includes(permission)) {
      throw new AppError('AUTH_FORBIDDEN', 403, 'The account is not authorized for this operation');
    }
  }

  private securityAudit(user: StoredUser, action: Extract<import('../domain/models.ts').AdminAuditEvent['action'], `security.${string}`>): void {
    if (!user.companyId) return;
    this.store.createAuditEvent({ actorUserId: user.id, companyId: user.companyId, action });
  }

  private defaultBranchForUser(user: StoredUser): string | null {
    if (!user.companyId) return null;
    if (this.store.persistent) {
      const roles = this.store.getRoleAssignmentsForUser(user.id);
      const active = this.store.getBranchesForCompany(user.companyId).filter(b => b.status === 'active' &&
        roles.some(r => r.role === 'owner' || r.branchId === b.id));
      return active.length === 1 ? active[0].id : null;
    }
    const assignments = this.store.getRoleAssignmentsForUser(user.id).filter((assignment) => assignment.branchId);
    if (!assignments.some((assignment) => assignment.role === 'owner' || assignment.role === 'super_admin')) {
      return assignments[0]?.branchId ?? null;
    }
    return this.store.getBranchesForCompany(user.companyId)[0]?.id ?? null;
  }

  private issueSession(user: StoredUser, activeBranchId: string | null): { token: string; context: AuthContext } {
    const token = randomBytes(32).toString('base64url');
    const now = new Date();
    const session = this.store.createSession({
      tokenHash: hashToken(token),
      userId: user.id,
      sessionVersion: user.sessionVersion,
      activeBranchId,
      createdAt: now.toISOString(),
      lastSeenAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + SESSION_TTL_MS).toISOString(),
    });
    const roles = this.activeRoles(user.id);
    const roleCodes = roles.map((item) => item.role);
    return { token, context: { user, session, roles, roleCodes, permissions: permissionsForRoles(roleCodes), branchPermissions: this.branchPermissionsForRoles(roleCodes, roles) } };
  }

  private branchPermissionsForRoles(roleCodes: RoleCode[], roles: RoleAssignment[]): Record<string, PortalAction[]> {
    if (roleCodes.includes('super_admin')) return {};
    if (roleCodes.includes('owner')) return { '*': ['read', 'create', 'update', 'delete'] };
    const output: Record<string, PortalAction[]> = {};
    for (const assignment of roles) {
      if (!assignment.branchId) continue;
      if (assignment.role !== 'branch_admin') continue;
      const actions = portalActionsForAssignment(assignment);
      output[assignment.branchId] = [...new Set([...(output[assignment.branchId] ?? []), ...actions])];
    }
    return output;
  }

  private assertLoginRate(key: string): void {
    const record = this.failedLogins.get(key);
    if (record && record.blockedUntil > Date.now()) {
      throw new AppError('AUTH_RATE_LIMITED', 429, 'Too many attempts. Try again later');
    }
    if (record && record.blockedUntil > 0 && record.blockedUntil <= Date.now()) this.failedLogins.delete(key);
  }

  private recordLoginFailure(key: string): void {
    const record = this.failedLogins.get(key) ?? { count: 0, blockedUntil: 0 };
    record.count += 1;
    if (record.count >= 5) record.blockedUntil = Date.now() + 5 * 60 * 1000;
    this.failedLogins.set(key, record);
  }
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function readLocale(value: unknown): LocaleCode {
  if (typeof value === 'string' && SUPPORTED_LOCALES.includes(value as LocaleCode)) return value as LocaleCode;
  if (value === undefined || value === null || value === '') return 'es';
  throw new AppError('INVALID_FIELD', 400, 'preferredLocale is not supported', { field: 'preferredLocale' });
}

function uniqueSlug(name: string, store: IdentityRepository): string {
  const base = slugify(name);
  if (store.persistent) return base + '-' + randomBytes(6).toString('hex');
  const existing = new Set(store.listBranches().map((item) => item.slug));
  return existing.has(base) ? `${base}-${randomBytes(3).toString('hex')}` : base;
}

function slugify(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60) || `riboyo-${randomBytes(3).toString('hex')}`;
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function safeToken(rawToken: string, expectedHash: string): boolean {
  const actual = Buffer.from(hashToken(rawToken), 'hex');
  const expected = Buffer.from(expectedHash, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function toPublicUser(user: StoredUser): PublicUser {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    companyId: user.companyId,
    status: user.status,
    preferredLocale: user.preferredLocale,
    emailVerified: Boolean(user.emailVerifiedAt),
    createdAt: user.createdAt,
  };
}
