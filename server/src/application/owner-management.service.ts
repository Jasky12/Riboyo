import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { AuthService, type AuthContext } from './auth.service.ts';
import { AppError } from '../domain/errors.ts';
import { PORTAL_ACTIONS, type AuthProfile, type PortalAction, type PublicUser } from '../domain/auth-models.ts';
import { defaultPortalActions, portalActionsForAssignment } from '../domain/permissions.ts';
import type { AdminAuditEvent, Branch, BranchStatus, Company, CurrencyCode, PaymentMethodCode, PreparationStation, StaffInvitation } from '../domain/models.ts';
import { assertRecord, requiredText } from '../domain/validation.ts';
import { hashPassword, validatePassword } from '../security/password.ts';
import { allowsSimulation } from '../security/environment.ts';
import { IdentityRepository } from '../repositories/identity.repository.ts';

const INVITATION_TTL_MS = 48 * 60 * 60 * 1000;
const ASSIGNABLE_ROLES = ['branch_admin', 'waiter', 'kitchen', 'bar'] as const;
type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];

export interface OwnerStaffSummary {
  user: PublicUser;
  assignments: Array<{ id: string; branchId: string; role: AssignableRole; actions: PortalAction[] }>;
}

export interface OwnerInvitationSummary {
  id: string;
  email: string;
  assignments: Array<{ branchId: string; role: AssignableRole; actions: PortalAction[] }>;
  createdAt: string;
  expiresAt: string;
}

export interface OwnerDashboard {
  company: Company;
  branches: Branch[];
  staff: OwnerStaffSummary[];
  invitations: OwnerInvitationSummary[];
  selectedBranchId: string | null;
  summary: { activeBranches: number; activeStaff: number; pendingInvitations: number; totalBranches: number };
  recentActivity: AdminAuditEvent[];
}

export interface InvitationCreated extends OwnerInvitationSummary { token?: string; }

export class OwnerManagementService {
  private readonly auth: AuthService;
  private readonly store: IdentityRepository;
  constructor(auth: AuthService, store: IdentityRepository) { this.auth = auth; this.store = store; }

  dashboard(sessionToken: string | undefined, requestedBranchId?: string): OwnerDashboard {
    const context = this.portalContext(sessionToken);
    const companyId = context.user.companyId as string;
    const company = this.store.getCompany(companyId);
    if (!company) throw new AppError('RESOURCE_NOT_FOUND', 404, 'The company was not found');
    const branches = this.auth.branchesForContext(context).filter(branch =>
      context.roleCodes.includes('owner') || context.roles.some(r => r.role === 'branch_admin' && r.branchId === branch.id));
    const visibleBranchIds = new Set(branches.map((branch) => branch.id));
    const selectedBranchId = requestedBranchId || null;
    if (selectedBranchId && !branches.some((branch) => branch.id === selectedBranchId)) this.notFound();
    const staff = this.staffForCompany(companyId)
      .map((item) => ({ ...item, assignments: item.assignments.filter((assignment) => visibleBranchIds.has(assignment.branchId)) }))
      .filter(item => selectedBranchId
        ? item.assignments.some(assignment => assignment.branchId === selectedBranchId)
        : context.roleCodes.includes('owner') || item.assignments.length > 0);
    const invitations = this.pendingInvitations(companyId)
      .map((item) => ({ ...item, assignments: item.assignments.filter((assignment) => visibleBranchIds.has(assignment.branchId)) }))
      .filter((item) => item.assignments.length > 0 && (!selectedBranchId || item.assignments.some((assignment) => assignment.branchId === selectedBranchId)));
    const activeBranches = branches.filter((branch) => branch.status === 'active').length;
    const activeStaff = staff.filter((item) => item.user.status === 'active').length;
    return {
      company,
      branches,
      staff,
      invitations,
      selectedBranchId,
      summary: { activeBranches, activeStaff, pendingInvitations: invitations.length, totalBranches: branches.length },
      recentActivity: this.store.listAuditEvents().filter((event) => event.companyId === companyId).slice(-8).reverse(),
    };
  }

  updateCompany(sessionToken: string | undefined, input: unknown): Company {
    const context = this.ownerContext(sessionToken);
    assertRecord(input);
    const allowed = new Set(['name', 'category', 'rut', 'phone', 'contactEmail', 'address', 'city']);
    this.assertAllowed(input, allowed);
    const patch: Partial<Pick<Company, 'name' | 'category' | 'rut' | 'phone' | 'contactEmail' | 'address' | 'city'>> = {};
    if ('name' in input) patch.name = requiredText(input['name'], 'name', 120);
    for (const key of ['category', 'rut', 'phone', 'contactEmail', 'address', 'city'] as const) {
      if (key in input) patch[key] = this.optionalText(input[key], key, key === 'address' ? 180 : 120);
    }
    if (patch.contactEmail && !isEmail(patch.contactEmail)) throw new AppError('INVALID_FIELD', 400, 'contactEmail must be valid', { field: 'contactEmail' });
    const company = this.store.updateCompany(context.user.companyId as string, patch);
    this.audit(context.user.id, company.id, 'company.profile_updated');
    return company;
  }

  createBranch(sessionToken: string | undefined, input: unknown): Branch {
    const context = this.ownerContext(sessionToken);
    assertRecord(input);
    const allowed = new Set(['name', 'city', 'address', 'capacity', 'currency', 'timeZone']);
    this.assertAllowed(input, allowed);
    const name = requiredText(input['name'], 'name', 120);
    const city = requiredText(input['city'], 'city', 80);
    const capacity = this.readCapacity(input['capacity']);
    const branch = this.store.createBranch({
      companyId: context.user.companyId as string,
      name,
      slug: uniqueSlug(name, this.store),
      city,
      address: this.optionalText(input['address'], 'address', 180) ?? '',
      capacity,
      currency: readCurrency(input['currency']),
      timeZone: this.readTimeZone(input['timeZone']),
    });
    this.audit(context.user.id, branch.companyId, 'branch.created');
    return branch;
  }

  updateBranch(sessionToken: string | undefined, branchId: string, input: unknown): Branch {
    const context = this.ownerContext(sessionToken);
    const branch = this.requireBranch(context.user.companyId as string, branchId);
    assertRecord(input);
    const allowed = new Set(['name', 'city', 'address', 'capacity', 'currency', 'timeZone', 'status', 'paymentMethods', 'stations']);
    this.assertAllowed(input, allowed);
    const patch: Partial<Pick<Branch, 'name' | 'city' | 'address' | 'capacity' | 'currency' | 'timeZone' | 'status' | 'paymentMethods' | 'stations'>> = {};
    if ('name' in input) patch.name = requiredText(input['name'], 'name', 120);
    if ('city' in input) patch.city = requiredText(input['city'], 'city', 80);
    if ('address' in input) patch.address = this.optionalText(input['address'], 'address', 180) ?? '';
    if ('capacity' in input) patch.capacity = this.readCapacity(input['capacity']);
    if ('currency' in input) patch.currency = readCurrency(input['currency']);
    if ('timeZone' in input) patch.timeZone = this.readTimeZone(input['timeZone']);
    if ('status' in input) patch.status = readBranchStatus(input['status']);
    if ('paymentMethods' in input) patch.paymentMethods = readPaymentMethods(input['paymentMethods']);
    if ('stations' in input) patch.stations = readStations(input['stations']);
    const updated = this.store.updateBranch(branch.id, patch);
    if ('status' in patch) this.audit(context.user.id, branch.companyId, 'branch.status_updated');
    if ('paymentMethods' in patch) this.audit(context.user.id, branch.companyId, 'branch.payment_methods_updated');
    if ('stations' in patch) this.audit(context.user.id, branch.companyId, 'branch.stations_updated');
    if (!('status' in patch) && !('paymentMethods' in patch) && !('stations' in patch)) this.audit(context.user.id, branch.companyId, 'branch.updated');
    return updated;
  }

  createInvitation(sessionToken: string | undefined, input: unknown): InvitationCreated {
    const context = this.staffManagementContext(sessionToken, 'create');
    if (!allowsSimulation()) throw new AppError('INVITATION_EMAIL_UNAVAILABLE', 503, 'Invitation email delivery is not configured');
    assertRecord(input);
    this.assertAllowed(input, new Set(['email', 'assignments']));
    const email = requiredText(input['email'], 'email', 254).trim().toLowerCase();
    if (!isEmail(email)) throw new AppError('INVALID_FIELD', 400, 'email must be valid', { field: 'email' });
    const assignments = this.readAssignments(input['assignments'], context.user.companyId as string);
    if (!assignments.length) throw new AppError('INVALID_FIELD', 400, 'At least one branch role is required', { field: 'assignments' });
    this.assertDelegatedAssignments(context, assignments, 'create');
    const companyId = context.user.companyId as string;
    if (this.store.getUserByEmail(email) || this.store.listInvitationsForCompany(companyId).some((item) => item.email === email && !item.acceptedAt && !item.revokedAt && Date.parse(item.expiresAt) > Date.now())) {
      throw new AppError('INVITATION_UNAVAILABLE', 409, 'An account or active invitation already exists');
    }
    const token = randomBytes(32).toString('base64url');
    const now = new Date();
    const invitation = this.store.createInvitation({
      companyId, email, tokenHash: hashToken(token), assignments,
      createdAt: now.toISOString(), expiresAt: new Date(now.getTime() + INVITATION_TTL_MS).toISOString(), acceptedAt: null, revokedAt: null,
    });
    this.audit(context.user.id, companyId, 'staff.invited');
    return { ...toInvitationSummary(invitation), token };
  }

  revokeInvitation(sessionToken: string | undefined, invitationId: string): void {
    const context = this.staffManagementContext(sessionToken, 'update');
    const companyId = context.user.companyId as string;
    const invitation = this.store.getInvitation(invitationId);
    if (!invitation || invitation.companyId !== companyId || invitation.acceptedAt || invitation.revokedAt) this.notFound();
    if (!context.roleCodes.includes('owner') && invitation.assignments.some(a => a.role === 'branch_admin'))
      throw new AppError('AUTH_FORBIDDEN', 403, 'Manager invitations require an owner');
    this.assertManagedBranches(context, invitation.assignments.map((assignment) => assignment.branchId), 'update');
    this.store.updateInvitation(invitation.id, { revokedAt: new Date().toISOString() });
    this.audit(context.user.id, companyId, 'staff.access_updated');
  }

  async acceptInvitation(input: unknown): Promise<{ profile: AuthProfile; sessionToken: string }> {
    if (!allowsSimulation()) throw new AppError('INVITATION_EMAIL_UNAVAILABLE', 503, 'Invitation acceptance is not available');
    assertRecord(input);
    this.assertAllowed(input, new Set(['token', 'displayName', 'password', 'preferredLocale']));
    const token = requiredText(input['token'], 'token', 200);
    const invitation = this.store.getInvitationByTokenHash(hashToken(token));
    if (!invitation || invitation.acceptedAt || invitation.revokedAt || Date.parse(invitation.expiresAt) <= Date.now()) this.notFound();
    const email = invitation.email;
    if (this.store.getUserByEmail(email)) this.notFound();
    this.readAssignments(invitation.assignments, invitation.companyId);
    const displayName = requiredText(input['displayName'], 'displayName', 80);
    const password = requiredText(input['password'], 'password', 128);
    validatePassword(password);
    const preferredLocale = readLocale(input['preferredLocale']);
    const user = this.store.createUser({ email, displayName, companyId: invitation.companyId, status: 'active', preferredLocale, emailVerifiedAt: new Date().toISOString(), passwordHash: await hashPassword(password) });
    for (const assignment of invitation.assignments) this.store.createRoleAssignment({ userId: user.id, companyId: invitation.companyId, branchId: assignment.branchId, role: assignment.role, actions: assignment.actions });
    this.store.updateInvitation(invitation.id, { acceptedAt: new Date().toISOString() });
    return this.auth.login({ email, password }, 'unknown', false);
  }

  setStaffAssignments(sessionToken: string | undefined, targetUserId: string, input: unknown): OwnerStaffSummary {
    const context = this.staffManagementContext(sessionToken, 'update');
    const companyId = context.user.companyId as string;
    if (targetUserId === context.user.id) {
      throw new AppError(context.roleCodes.includes('owner') ? 'PRIVILEGE_ESCALATION_DENIED' : 'AUTH_FORBIDDEN', 403, 'An account cannot change its own access');
    }
    const target = this.store.getUserById(targetUserId);
    const targetAssignments = this.store.getRoleAssignmentsForUser(targetUserId);
    if (!target || target.companyId !== companyId || targetAssignments.some((item) => item.role === 'owner' || item.role === 'super_admin')) this.notFound();
    if (!context.roleCodes.includes('owner') && targetAssignments.some((item) => item.role === 'branch_admin')) {
      throw new AppError('PRIVILEGE_ESCALATION_DENIED', 403, 'Branch managers cannot modify another branch manager');
    }
    assertRecord(input);
    this.assertAllowed(input, new Set(['assignments']));
    const assignments = this.readAssignments(input['assignments'], companyId);
    this.assertDelegatedAssignments(context, assignments, 'update');
    // Disabled branches retain their grants until reactivation.
    const managedBranches = context.roleCodes.includes('owner')
      ? new Set(this.store.getBranchesForCompany(companyId).map((branch) => branch.id))
      : new Set(this.auth.branchesForContext(context).filter((branch) => this.auth.canPerformBranchAction(context, branch.id, 'update')).map((branch) => branch.id));
    const existing = targetAssignments.filter((item) =>
      item.companyId === companyId && item.branchId && managedBranches.has(item.branchId) && this.store.getBranch(item.branchId)?.status === 'active');
    if (!context.roleCodes.includes('owner') && !existing.length) this.notFound();
    this.assertManagedBranches(context, assignments.map((assignment) => assignment.branchId), 'update');
    for (const assignment of existing) this.store.deleteRoleAssignment(assignment.id);
    for (const assignment of assignments) this.store.createRoleAssignment({ userId: targetUserId, companyId, branchId: assignment.branchId, role: assignment.role, actions: assignment.actions });
    this.audit(context.user.id, companyId, 'staff.access_updated');
    const staff = this.staffForCompany(companyId).find((item) => item.user.id === targetUserId);
    return { user: toPublicUser(target), assignments: staff?.assignments.filter(a => managedBranches.has(a.branchId)) ?? [] };
  }

  setStaffStatus(sessionToken: string | undefined, targetUserId: string, status: unknown): PublicUser {
    const context = this.staffManagementContext(sessionToken, 'update');
    const companyId = context.user.companyId as string;
    if (targetUserId === context.user.id || (status !== 'active' && status !== 'disabled')) throw new AppError('INVALID_FIELD', 400, 'Unsupported employee status');
    const target = this.store.getUserById(targetUserId);
    const targetAssignments = this.store.getRoleAssignmentsForUser(targetUserId);
    if (!target || target.companyId !== companyId || targetAssignments.some((item) => item.role === 'owner' || item.role === 'super_admin')) this.notFound();
    // Status affects the entire account, including assignments outside the current branch.
    if (!context.roleCodes.includes('owner') && (!targetAssignments.length ||
      targetAssignments.some(item => item.role === 'branch_admin' || !item.branchId ||
        !this.auth.canPerformBranchAction(context, item.branchId, 'update')))) {
      throw new AppError('PRIVILEGE_ESCALATION_DENIED', 403, 'The employee is outside the delegated branches');
    }
    const updated = this.store.updateUser(target.id, { status });
    if (status === 'disabled') {
      this.store.bumpUserSessionVersion(target.id);
      this.store.deleteSessionsForUser(target.id);
    }
    this.audit(context.user.id, companyId, status === 'active' ? 'staff.reactivated' : 'staff.deactivated');
    return toPublicUser(updated);
  }

  private ownerContext(sessionToken: string | undefined) {
    const context = this.auth.requireContext(sessionToken);
    if (!context.roleCodes.includes('owner') || context.roleCodes.includes('super_admin') || !context.user.companyId) {
      throw new AppError('AUTH_FORBIDDEN', 403, 'Owner access is required');
    }
    if (!context.permissions.includes('company:read')) throw new AppError('AUTH_FORBIDDEN', 403, 'Owner access is required');
    return context;
  }

  private staffManagementContext(sessionToken: string | undefined, action: Extract<PortalAction, 'create' | 'update'>) {
    const context = this.portalContext(sessionToken);
    if (context.roleCodes.includes('owner')) return context;
    const branchAdminAssignments = context.roles.filter((assignment) => assignment.role === 'branch_admin' && assignment.branchId);
    if (!branchAdminAssignments.length) throw new AppError('AUTH_FORBIDDEN', 403, 'Branch manager access is required');
    if (!branchAdminAssignments.some((assignment) => this.auth.canPerformBranchAction(context, assignment.branchId as string, action))) {
      throw new AppError('AUTH_FORBIDDEN', 403, `The account is not authorized to ${action} staff`);
    }
    return context;
  }

  private assertManagedBranches(context: AuthContext, branchIds: string[], action: Extract<PortalAction, 'create' | 'update'>): void {
    if (context.roleCodes.includes('owner')) return;
    for (const branchId of branchIds) {
      this.auth.requireBranchAction(context, branchId, action);
    }
  }

  private assertDelegatedAssignments(context: AuthContext, assignments: Array<{ branchId: string; role: AssignableRole; actions: PortalAction[] }>, action: Extract<PortalAction, 'create' | 'update'>): void {
    this.assertManagedBranches(context, assignments.map((assignment) => assignment.branchId), action);
    if (context.roleCodes.includes('owner')) return;
    if (assignments.some((assignment) => assignment.role === 'branch_admin' || assignment.actions.some((action) => action !== 'read'))) {
      throw new AppError('PRIVILEGE_ESCALATION_DENIED', 403, 'Branch managers may assign operational roles with read access only');
    }
  }

  private portalContext(sessionToken: string | undefined) {
    const context = this.auth.requireContext(sessionToken);
    const allowedRole = context.roleCodes.includes('owner') || context.roleCodes.includes('branch_admin');
    if (!allowedRole || context.roleCodes.includes('super_admin') || !context.user.companyId || !context.permissions.includes('company:read')) {
      throw new AppError('AUTH_FORBIDDEN', 403, 'Company portal access is required');
    }
    return context;
  }

  private staffForCompany(companyId: string): OwnerStaffSummary[] {
    return this.store.listUsers()
      .filter((user) => user.companyId === companyId && !this.store.getRoleAssignmentsForUser(user.id).some((assignment) => assignment.role === 'owner' || assignment.role === 'super_admin'))
      .map((user) => ({
        user: toPublicUser(user),
        assignments: this.store.getRoleAssignmentsForUser(user.id).filter((item) => item.companyId === companyId && item.branchId && ASSIGNABLE_ROLES.includes(item.role as AssignableRole)).map((item) => ({ id: item.id, branchId: item.branchId as string, role: item.role as AssignableRole, actions: portalActionsForAssignment(item) })),
      }));
  }

  private pendingInvitations(companyId: string): OwnerInvitationSummary[] {
    return this.store.listInvitationsForCompany(companyId)
      .filter((item) => !item.acceptedAt && !item.revokedAt && Date.parse(item.expiresAt) > Date.now())
      .map(toInvitationSummary);
  }

  private readAssignments(value: unknown, companyId: string): Array<{ branchId: string; role: AssignableRole; actions: PortalAction[] }> {
    if (!Array.isArray(value) || value.length > 24) throw new AppError('INVALID_FIELD', 400, 'assignments must be an array', { field: 'assignments' });
    const seen = new Set<string>();
    return value.map((entry) => {
      assertRecord(entry);
      const branchId = requiredText(entry['branchId'], 'branchId', 120);
      const role = requiredText(entry['role'], 'role', 40) as AssignableRole;
      if (!ASSIGNABLE_ROLES.includes(role)) throw new AppError('PRIVILEGE_ESCALATION_DENIED', 403, 'This role cannot be assigned by an Owner');
      this.requireBranch(companyId, branchId, true);
      const rawActions = entry['actions'];
      const actions = rawActions === undefined ? defaultPortalActions(role) : this.readPortalActions(rawActions, role);
      const key = `${branchId}|${role}`;
      if (seen.has(key)) throw new AppError('INVALID_FIELD', 400, 'Duplicate role assignment', { field: 'assignments' });
      seen.add(key);
      return { branchId, role, actions };
    });
  }

  private readPortalActions(value: unknown, role: AssignableRole): PortalAction[] {
    if (!Array.isArray(value) || !value.length || value.some((item) => typeof item !== 'string' || !PORTAL_ACTIONS.includes(item as PortalAction))) {
      throw new AppError('INVALID_FIELD', 400, 'actions must contain one or more valid portal actions', { field: 'assignments.actions' });
    }
    const actions = [...new Set(value as PortalAction[])];
    if (role !== 'branch_admin' && actions.some((action) => action !== 'read')) {
      throw new AppError('PRIVILEGE_ESCALATION_DENIED', 403, 'Only branch managers can receive write actions');
    }
    if (actions.some((action) => action !== 'read') && !actions.includes('read')) {
      throw new AppError('INVALID_FIELD', 400, 'Write actions require read access', { field: 'assignments.actions' });
    }
    return actions;
  }

  private requireBranch(companyId: string, branchId: string, requireActive = false): Branch {
    const branch = this.store.getBranch(branchId);
    if (!branch || branch.companyId !== companyId || (requireActive && branch.status !== 'active')) this.notFound();
    return branch;
  }

  private requireBranchFromContext(companyId: string, branchId: string): Branch { return this.requireBranch(companyId, branchId); }

  private readCapacity(value: unknown): number | null {
    if (value === undefined || value === null || value === '') return null;
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 1000) throw new AppError('INVALID_FIELD', 400, 'capacity must be a whole number from 1 to 1000', { field: 'capacity' });
    return value;
  }

  private readTimeZone(value: unknown): string {
    const zone = value === undefined || value === null || value === '' ? 'America/Santiago' : requiredText(value, 'timeZone', 80);
    try { new Intl.DateTimeFormat('en', { timeZone: zone }); } catch { throw new AppError('INVALID_FIELD', 400, 'timeZone is not supported', { field: 'timeZone' }); }
    return zone;
  }

  private optionalText(value: unknown, field: string, max: number): string | null {
    if (value === undefined || value === null || value === '') return null;
    if (typeof value !== 'string' || value.trim().length > max) throw new AppError('INVALID_FIELD', 400, `${field} is invalid`, { field });
    return value.trim() || null;
  }

  private assertAllowed(input: Record<string, unknown>, allowed: Set<string>): void {
    for (const key of Object.keys(input)) if (!allowed.has(key)) throw new AppError('INVALID_FIELD', 400, `${key} cannot be changed`, { field: key });
  }

  private audit(actorUserId: string, companyId: string, action: AdminAuditEvent['action']): void {
    this.store.createAuditEvent({ actorUserId, companyId, action });
  }

  private notFound(): never { throw new AppError('RESOURCE_NOT_FOUND', 404, 'The requested resource was not found'); }
}

function readBranchStatus(value: unknown): BranchStatus {
  if (value === 'active' || value === 'maintenance' || value === 'inactive') return value;
  throw new AppError('INVALID_FIELD', 400, 'status is not supported', { field: 'status' });
}

function readCurrency(value: unknown): CurrencyCode {
  const currency = value === undefined || value === null || value === '' ? 'CLP' : value;
  if (currency === 'CLP' || currency === 'USD' || currency === 'EUR' || currency === 'BRL' || currency === 'HTG') return currency;
  throw new AppError('INVALID_FIELD', 400, 'currency is not supported', { field: 'currency' });
}

function readPaymentMethods(value: unknown): PaymentMethodCode[] {
  const allowed: PaymentMethodCode[] = ['cash', 'debit_card', 'credit_card', 'transfer', 'other'];
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string' || !allowed.includes(item as PaymentMethodCode))) throw new AppError('INVALID_FIELD', 400, 'paymentMethods are not supported', { field: 'paymentMethods' });
  return [...new Set(value as PaymentMethodCode[])];
}

function readStations(value: unknown): PreparationStation[] {
  if (!Array.isArray(value) || value.length > 12) throw new AppError('INVALID_FIELD', 400, 'stations must be an array', { field: 'stations' });
  return value.map((item) => {
    assertRecord(item);
    const name = requiredText(item['name'], 'name', 60);
    const kind = item['kind'];
    const active = item['active'];
    if ((kind !== 'kitchen' && kind !== 'bar') || typeof active !== 'boolean') throw new AppError('INVALID_FIELD', 400, 'station is invalid', { field: 'stations' });
    return { id: typeof item['id'] === 'string' && item['id'] ? item['id'] : `station_${randomUUID().replaceAll('-', '').slice(0, 12)}`, name, kind, active };
  });
}

function toInvitationSummary(invitation: StaffInvitation): OwnerInvitationSummary {
  return {
    id: invitation.id,
    email: invitation.email,
    assignments: invitation.assignments.map((assignment) => ({ ...assignment, actions: assignment.actions?.length ? assignment.actions : defaultPortalActions(assignment.role) })),
    createdAt: invitation.createdAt,
    expiresAt: invitation.expiresAt,
  };
}

function toPublicUser(user: import('../domain/auth-models.ts').StoredUser): PublicUser {
  return { id: user.id, email: user.email, displayName: user.displayName, companyId: user.companyId, status: user.status, preferredLocale: user.preferredLocale, emailVerified: Boolean(user.emailVerifiedAt), createdAt: user.createdAt };
}

function normalizeSlug(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || `riboyo-${randomBytes(3).toString('hex')}`;
}

function uniqueSlug(name: string, store: IdentityRepository): string {
  const base = normalizeSlug(name);
  const existing = new Set(store.listBranches().map((branch) => branch.slug));
  return existing.has(base) ? `${base}-${randomBytes(3).toString('hex')}` : base;
}

function hashToken(token: string): string { return createHash('sha256').update(token).digest('hex'); }
function isEmail(value: string): boolean { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value); }

function readLocale(value: unknown): import('../domain/auth-models.ts').LocaleCode {
  const supported = ['es', 'en', 'fr', 'ht', 'pt', 'it'] as const;
  if (value === undefined || value === null || value === '') return 'es';
  if (typeof value === 'string' && supported.includes(value as (typeof supported)[number])) return value as (typeof supported)[number];
  throw new AppError('INVALID_FIELD', 400, 'preferredLocale is not supported', { field: 'preferredLocale' });
}
