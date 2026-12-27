import { randomUUID } from 'node:crypto';
import type { AuthSession, RecoveryChallenge, RoleAssignment, StoredUser } from '../domain/auth-models.ts';
import type { AdminAuditEvent, Branch, Company, SeedData, StaffInvitation } from '../domain/models.ts';

export type IdentityRows = Pick<
  SeedData,
  | 'companies'
  | 'branches'
  | 'users'
  | 'roleAssignments'
  | 'sessions'
  | 'recoveryChallenges'
  | 'invitations'
  | 'auditEvents'
>;
const clone = structuredClone;

// One synchronous domain view per transaction. No process-wide identity cache.
export class IdentityRepository {
  private readonly current: () => IdentityRows;
  readonly persistent: boolean;
  constructor(current: () => IdentityRows, persistent = false) {
    this.current = current;
    this.persistent = persistent;
  }
  protected get identity() {
    return this.current();
  }
  private identityId() {
    return randomUUID();
  }
  listBranches() {
    return clone(this.identity.branches);
  }
  getCompany(companyId: string): Company | undefined {
    const company = this.identity.companies.find((item) => item.id === companyId);
    return company ? clone(company) : undefined;
  }

  listCompanies(): Company[] {
    return clone(this.identity.companies);
  }

  updateCompanyStatus(companyId: string, status: Company['status']): Company {
    const company = this.identity.companies.find((item) => item.id === companyId);
    if (!company) throw new Error('Company not found');
    company.status = status;
    return clone(company);
  }

  createAuditEvent(input: Omit<AdminAuditEvent, 'id' | 'createdAt'>): AdminAuditEvent {
    const event: AdminAuditEvent = { id: this.identityId(), createdAt: new Date().toISOString(), ...input };
    this.identity.auditEvents.push(event);
    return clone(event);
  }

  listAuditEvents(): AdminAuditEvent[] {
    return clone(this.identity.auditEvents);
  }

  getBranch(branchId: string): Branch | undefined {
    const branch = this.identity.branches.find((item) => item.id === branchId);
    return branch ? clone(branch) : undefined;
  }

  getBranchesForCompany(companyId: string): Branch[] {
    return clone(this.identity.branches.filter((item) => item.companyId === companyId));
  }

  getUserById(userId: string): StoredUser | undefined {
    const user = this.identity.users.find((item) => item.id === userId);
    return user ? clone(user) : undefined;
  }

  getUserByEmail(email: string): StoredUser | undefined {
    const user = this.identity.users.find((item) => item.email === email);
    return user ? clone(user) : undefined;
  }

  listUsers(): StoredUser[] {
    return clone(this.identity.users);
  }

  createCompany(
    input: Pick<Company, 'name' | 'slug'> & Partial<Omit<Company, 'id' | 'name' | 'slug' | 'createdAt'>>,
  ): Company {
    const company: Company = {
      id: this.identityId(),
      createdAt: new Date().toISOString(),
      status: 'active',
      category: null,
      rut: null,
      phone: null,
      contactEmail: null,
      address: null,
      city: null,
      ...input,
    };
    this.identity.companies.push(company);
    return clone(company);
  }

  updateCompany(
    companyId: string,
    patch: Partial<
      Pick<Company, 'name' | 'category' | 'rut' | 'phone' | 'contactEmail' | 'address' | 'city'>
    >,
  ): Company {
    const company = this.identity.companies.find((item) => item.id === companyId);
    if (!company) throw new Error('Company not found');
    Object.assign(company, patch);
    return clone(company);
  }

  createBranch(
    input: Pick<Branch, 'companyId' | 'name' | 'slug' | 'city'> &
      Partial<Omit<Branch, 'id' | 'companyId' | 'name' | 'slug' | 'city'>>,
  ): Branch {
    const branch: Branch = {
      id: this.identityId(),
      address: '',
      capacity: null,
      status: 'active',
      currency: 'CLP',
      timeZone: 'America/Santiago',
      paymentMethods: [],
      stations: [],
      ...input,
    };
    this.identity.branches.push(branch);
    return clone(branch);
  }

  updateBranch(
    branchId: string,
    patch: Partial<
      Pick<
        Branch,
        | 'name'
        | 'city'
        | 'address'
        | 'capacity'
        | 'status'
        | 'currency'
        | 'timeZone'
        | 'paymentMethods'
        | 'stations'
      >
    >,
  ): Branch {
    const branch = this.identity.branches.find((item) => item.id === branchId);
    if (!branch) throw new Error('Branch not found');
    Object.assign(branch, patch);
    return clone(branch);
  }

  createUser(input: Omit<StoredUser, 'id' | 'createdAt' | 'sessionVersion'>): StoredUser {
    const user: StoredUser = {
      id: this.identityId(),
      createdAt: new Date().toISOString(),
      sessionVersion: 1,
      ...input,
    };
    this.identity.users.push(user);
    return clone(user);
  }

  updateUser(
    userId: string,
    patch: Partial<
      Pick<StoredUser, 'displayName' | 'preferredLocale' | 'passwordHash' | 'emailVerifiedAt' | 'status'>
    >,
  ): StoredUser {
    const user = this.identity.users.find((item) => item.id === userId);
    if (!user) throw new Error('User not found');
    Object.assign(user, patch);
    return clone(user);
  }

  bumpUserSessionVersion(userId: string): StoredUser {
    const user = this.identity.users.find((item) => item.id === userId);
    if (!user) throw new Error('User not found');
    user.sessionVersion += 1;
    return clone(user);
  }

  getRoleAssignmentsForUser(userId: string): RoleAssignment[] {
    return clone(this.identity.roleAssignments.filter((item) => item.userId === userId));
  }

  getRoleAssignment(assignmentId: string): RoleAssignment | undefined {
    const assignment = this.identity.roleAssignments.find((item) => item.id === assignmentId);
    return assignment ? clone(assignment) : undefined;
  }

  createRoleAssignment(input: Omit<RoleAssignment, 'id' | 'createdAt'>): RoleAssignment {
    const assignment: RoleAssignment = {
      id: this.identityId(),
      createdAt: new Date().toISOString(),
      ...input,
    };
    this.identity.roleAssignments.push(assignment);
    return clone(assignment);
  }

  deleteRoleAssignment(assignmentId: string): void {
    const index = this.identity.roleAssignments.findIndex((item) => item.id === assignmentId);
    if (index >= 0) this.identity.roleAssignments.splice(index, 1);
  }

  createSession(input: Omit<AuthSession, 'id'>): AuthSession {
    const session: AuthSession = { id: this.identityId(), ...input };
    this.identity.sessions.push(session);
    return clone(session);
  }

  getSessionByTokenHash(tokenHash: string): AuthSession | undefined {
    const session = this.identity.sessions.find((item) => item.tokenHash === tokenHash);
    return session ? clone(session) : undefined;
  }

  updateSession(
    sessionId: string,
    patch: Partial<Pick<AuthSession, 'activeBranchId' | 'lastSeenAt'>>,
  ): AuthSession {
    const session = this.identity.sessions.find((item) => item.id === sessionId);
    if (!session) throw new Error('Session not found');
    Object.assign(session, patch);
    return clone(session);
  }

  deleteSession(sessionId: string): void {
    const index = this.identity.sessions.findIndex((item) => item.id === sessionId);
    if (index >= 0) this.identity.sessions.splice(index, 1);
  }

  deleteSessionsForUser(userId: string): void {
    this.identity.sessions = this.identity.sessions.filter((item) => item.userId !== userId);
  }

  deleteSessionsForCompany(companyId: string): void {
    const companyUserIds = new Set(
      this.identity.users.filter((user) => user.companyId === companyId).map((user) => user.id),
    );
    this.identity.sessions = this.identity.sessions.filter((session) => !companyUserIds.has(session.userId));
  }

  listSessionsForCompany(companyId: string): AuthSession[] {
    const companyUserIds = new Set(
      this.identity.users.filter((user) => user.companyId === companyId).map((user) => user.id),
    );
    return clone(this.identity.sessions.filter((session) => companyUserIds.has(session.userId)));
  }

  createRecoveryChallenge(input: Omit<RecoveryChallenge, 'id'>): RecoveryChallenge {
    const challenge: RecoveryChallenge = { id: this.identityId(), ...input };
    this.identity.recoveryChallenges.push(challenge);
    return clone(challenge);
  }

  getRecoveryChallenge(challengeId: string): RecoveryChallenge | undefined {
    const challenge = this.identity.recoveryChallenges.find((item) => item.id === challengeId);
    return challenge ? clone(challenge) : undefined;
  }

  updateRecoveryChallenge(
    challengeId: string,
    patch: Partial<Pick<RecoveryChallenge, 'usedAt'>>,
  ): RecoveryChallenge {
    const challenge = this.identity.recoveryChallenges.find((item) => item.id === challengeId);
    if (!challenge) throw new Error('Recovery challenge not found');
    Object.assign(challenge, patch);
    return clone(challenge);
  }

  createInvitation(input: Omit<StaffInvitation, 'id'>): StaffInvitation {
    const invitation: StaffInvitation = { id: this.identityId(), ...input };
    this.identity.invitations.push(invitation);
    return clone(invitation);
  }

  getInvitation(invitationId: string): StaffInvitation | undefined {
    const invitation = this.identity.invitations.find((item) => item.id === invitationId);
    return invitation ? clone(invitation) : undefined;
  }

  getInvitationByTokenHash(tokenHash: string): StaffInvitation | undefined {
    const invitation = this.identity.invitations.find((item) => item.tokenHash === tokenHash);
    return invitation ? clone(invitation) : undefined;
  }

  listInvitationsForCompany(companyId: string): StaffInvitation[] {
    return clone(this.identity.invitations.filter((item) => item.companyId === companyId));
  }

  updateInvitation(
    invitationId: string,
    patch: Partial<Pick<StaffInvitation, 'acceptedAt' | 'revokedAt'>>,
  ): StaffInvitation {
    const invitation = this.identity.invitations.find((item) => item.id === invitationId);
    if (!invitation) throw new Error('Invitation not found');
    Object.assign(invitation, patch);
    return clone(invitation);
  }
}
