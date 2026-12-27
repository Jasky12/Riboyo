import { randomUUID } from 'node:crypto';
import { testSeedData } from '../fixtures/seed.js';
import type { AuthSession, RecoveryChallenge, RoleAssignment, StoredUser } from '../domain/auth-models.ts';
import type { AdminAuditEvent, Branch, Company, CreateProbeInput, DemoState, Menu, MenuCategory, MenuProduct, Probe, ProductModifierGroup, SeedData, StaffInvitation, DiningSector, DiningTable, DiningVisit, DiningOrder } from '../domain/models.ts';

function clone<T>(value: T): T {
  return structuredClone(value);
}

export class MemoryStore {
  readonly accounts=new Map<string,import('../application/accounts.ts').Ledger>();
  private readonly data: SeedData;
  private nextProbeNumber = 1;

  constructor(initialData: SeedData = testSeedData as SeedData) {
    this.data = clone(initialData);
    this.data.orders ??= [];
  }
  listOrders(companyId:string,branchId:string):DiningOrder[]{return clone((this.data.orders??[]).filter(o=>o.companyId===companyId&&o.branchId===branchId));}
  getOrder(id:string):DiningOrder|undefined{const o=this.data.orders?.find(x=>x.id===id);return o?clone(o):undefined;}
  createOrder(input:Omit<DiningOrder,'id'|'createdAt'|'updatedAt'>):DiningOrder{const now=new Date().toISOString();const o={...input,id:this.newId('order'),createdAt:now,updatedAt:now};this.data.orders!.push(o);return clone(o);}
  updateOrder(id:string,patch:Partial<Pick<DiningOrder,'status'|'waiterId'|'lines'>>):DiningOrder{const o=this.data.orders?.find(x=>x.id===id);if(!o)throw new Error('Order not found');Object.assign(o,patch,{updatedAt:new Date().toISOString()});return clone(o);}

  getCompany(companyId: string): Company | undefined {
    const company = this.data.companies.find((item) => item.id === companyId);
    return company ? clone(company) : undefined;
  }

  listCompanies(): Company[] { return clone(this.data.companies); }

  updateCompanyStatus(companyId: string, status: Company['status']): Company {
    const company = this.data.companies.find((item) => item.id === companyId);
    if (!company) throw new Error('Company not found');
    company.status = status;
    return clone(company);
  }

  createAuditEvent(input: Omit<AdminAuditEvent, 'id' | 'createdAt'>): AdminAuditEvent {
    const event: AdminAuditEvent = { id: this.newId('audit'), createdAt: new Date().toISOString(), ...input };
    this.data.auditEvents.push(event);
    return clone(event);
  }

  listAuditEvents(): AdminAuditEvent[] { return clone(this.data.auditEvents); }

  getBranch(branchId: string): Branch | undefined {
    const branch = this.data.branches.find((item) => item.id === branchId);
    return branch ? clone(branch) : undefined;
  }

  getBranchesForCompany(companyId: string): Branch[] {
    return clone(this.data.branches.filter((item) => item.companyId === companyId));
  }

  getState(): DemoState {
    const company = this.data.companies[0];
    if (!company) {
      throw new Error('Seed data must contain a company');
    }
    return {
      company: clone(company),
      branches: clone(this.data.branches),
      probes: clone(this.data.probes),
    };
  }

  createProbe(input: CreateProbeInput): Probe {
    const probe: Probe = {
      id: `probe_${String(this.nextProbeNumber++).padStart(3, '0')}`,
      companyId: input.companyId,
      branchId: input.branchId,
      label: input.label,
      createdAt: new Date().toISOString(),
    };
    this.data.probes.push(probe);
    return clone(probe);
  }

  getUserById(userId: string): StoredUser | undefined {
    const user = this.data.users.find((item) => item.id === userId);
    return user ? clone(user) : undefined;
  }

  getUserByEmail(email: string): StoredUser | undefined {
    const user = this.data.users.find((item) => item.email === email);
    return user ? clone(user) : undefined;
  }

  listUsers(): StoredUser[] {
    return clone(this.data.users);
  }

  createCompany(input: Pick<Company, 'name' | 'slug'> & Partial<Omit<Company, 'id' | 'name' | 'slug' | 'createdAt'>>): Company {
    const company: Company = { id: this.newId('company'), createdAt: new Date().toISOString(), status: 'active', category: null, rut: null, phone: null, contactEmail: null, address: null, city: null, ...input };
    this.data.companies.push(company);
    return clone(company);
  }

  updateCompany(companyId: string, patch: Partial<Pick<Company, 'name' | 'category' | 'rut' | 'phone' | 'contactEmail' | 'address' | 'city'>>): Company {
    const company = this.data.companies.find((item) => item.id === companyId);
    if (!company) throw new Error('Company not found');
    Object.assign(company, patch);
    return clone(company);
  }

  createBranch(input: Pick<Branch, 'companyId' | 'name' | 'slug' | 'city'> & Partial<Omit<Branch, 'id' | 'companyId' | 'name' | 'slug' | 'city'>>): Branch {
    const branch: Branch = { id: this.newId('branch'), address: '', capacity: null, status: 'active', currency: 'CLP', timeZone: 'America/Santiago', paymentMethods: [], stations: [], ...input };
    this.data.branches.push(branch);
    return clone(branch);
  }

  updateBranch(branchId: string, patch: Partial<Pick<Branch, 'name' | 'city' | 'address' | 'capacity' | 'status' | 'currency' | 'timeZone' | 'paymentMethods' | 'stations'>>): Branch {
    const branch = this.data.branches.find((item) => item.id === branchId);
    if (!branch) throw new Error('Branch not found');
    Object.assign(branch, patch);
    return clone(branch);
  }

  createUser(input: Omit<StoredUser, 'id' | 'createdAt' | 'sessionVersion'>): StoredUser {
    const user: StoredUser = {
      id: this.newId('user'),
      createdAt: new Date().toISOString(),
      sessionVersion: 1,
      ...input,
    };
    this.data.users.push(user);
    return clone(user);
  }

  updateUser(userId: string, patch: Partial<Pick<StoredUser, 'displayName' | 'preferredLocale' | 'passwordHash' | 'emailVerifiedAt' | 'status'>>): StoredUser {
    const user = this.data.users.find((item) => item.id === userId);
    if (!user) throw new Error('User not found');
    Object.assign(user, patch);
    return clone(user);
  }

  bumpUserSessionVersion(userId: string): StoredUser {
    const user = this.data.users.find((item) => item.id === userId);
    if (!user) throw new Error('User not found');
    user.sessionVersion += 1;
    return clone(user);
  }

  getRoleAssignmentsForUser(userId: string): RoleAssignment[] {
    return clone(this.data.roleAssignments.filter((item) => item.userId === userId));
  }

  getRoleAssignment(assignmentId: string): RoleAssignment | undefined {
    const assignment = this.data.roleAssignments.find((item) => item.id === assignmentId);
    return assignment ? clone(assignment) : undefined;
  }

  createRoleAssignment(input: Omit<RoleAssignment, 'id' | 'createdAt'>): RoleAssignment {
    const assignment: RoleAssignment = {
      id: this.newId('assignment'),
      createdAt: new Date().toISOString(),
      ...input,
    };
    this.data.roleAssignments.push(assignment);
    return clone(assignment);
  }

  deleteRoleAssignment(assignmentId: string): void {
    const index = this.data.roleAssignments.findIndex((item) => item.id === assignmentId);
    if (index >= 0) this.data.roleAssignments.splice(index, 1);
  }

  createSession(input: Omit<AuthSession, 'id'>): AuthSession {
    const session: AuthSession = { id: this.newId('session'), ...input };
    this.data.sessions.push(session);
    return clone(session);
  }

  getSessionByTokenHash(tokenHash: string): AuthSession | undefined {
    const session = this.data.sessions.find((item) => item.tokenHash === tokenHash);
    return session ? clone(session) : undefined;
  }

  updateSession(sessionId: string, patch: Partial<Pick<AuthSession, 'activeBranchId' | 'lastSeenAt'>>): AuthSession {
    const session = this.data.sessions.find((item) => item.id === sessionId);
    if (!session) throw new Error('Session not found');
    Object.assign(session, patch);
    return clone(session);
  }

  deleteSession(sessionId: string): void {
    const index = this.data.sessions.findIndex((item) => item.id === sessionId);
    if (index >= 0) this.data.sessions.splice(index, 1);
  }

  deleteSessionsForUser(userId: string): void {
    this.data.sessions = this.data.sessions.filter((item) => item.userId !== userId);
  }

  deleteSessionsForCompany(companyId: string): void {
    const companyUserIds = new Set(this.data.users.filter((user) => user.companyId === companyId).map((user) => user.id));
    this.data.sessions = this.data.sessions.filter((session) => !companyUserIds.has(session.userId));
  }

  listSessionsForCompany(companyId: string): AuthSession[] {
    const companyUserIds = new Set(this.data.users.filter((user) => user.companyId === companyId).map((user) => user.id));
    return clone(this.data.sessions.filter((session) => companyUserIds.has(session.userId)));
  }

  createRecoveryChallenge(input: Omit<RecoveryChallenge, 'id'>): RecoveryChallenge {
    const challenge: RecoveryChallenge = { id: this.newId('recovery'), ...input };
    this.data.recoveryChallenges.push(challenge);
    return clone(challenge);
  }

  getRecoveryChallenge(challengeId: string): RecoveryChallenge | undefined {
    const challenge = this.data.recoveryChallenges.find((item) => item.id === challengeId);
    return challenge ? clone(challenge) : undefined;
  }

  updateRecoveryChallenge(challengeId: string, patch: Partial<Pick<RecoveryChallenge, 'usedAt'>>): RecoveryChallenge {
    const challenge = this.data.recoveryChallenges.find((item) => item.id === challengeId);
    if (!challenge) throw new Error('Recovery challenge not found');
    Object.assign(challenge, patch);
    return clone(challenge);
  }

  createInvitation(input: Omit<StaffInvitation, 'id'>): StaffInvitation {
    const invitation: StaffInvitation = { id: this.newId('invite'), ...input };
    this.data.invitations.push(invitation);
    return clone(invitation);
  }

  getInvitation(invitationId: string): StaffInvitation | undefined {
    const invitation = this.data.invitations.find((item) => item.id === invitationId);
    return invitation ? clone(invitation) : undefined;
  }

  getInvitationByTokenHash(tokenHash: string): StaffInvitation | undefined {
    const invitation = this.data.invitations.find((item) => item.tokenHash === tokenHash);
    return invitation ? clone(invitation) : undefined;
  }

  listInvitationsForCompany(companyId: string): StaffInvitation[] {
    return clone(this.data.invitations.filter((item) => item.companyId === companyId));
  }

  updateInvitation(invitationId: string, patch: Partial<Pick<StaffInvitation, 'acceptedAt' | 'revokedAt'>>): StaffInvitation {
    const invitation = this.data.invitations.find((item) => item.id === invitationId);
    if (!invitation) throw new Error('Invitation not found');
    Object.assign(invitation, patch);
    return clone(invitation);
  }

  listMenusForBranch(companyId: string, branchId: string): Menu[] { return clone(this.data.menus.filter((item) => item.companyId === companyId && item.branchId === branchId)); }
  getMenu(menuId: string): Menu | undefined { const item = this.data.menus.find((menu) => menu.id === menuId); return item ? clone(item) : undefined; }
  createMenu(input: Omit<Menu, 'id' | 'createdAt' | 'updatedAt'>): Menu {
    const now = new Date().toISOString();
    const item: Menu = { id: this.newId('menu'), createdAt: now, updatedAt: now, ...input };
    this.data.menus.push(item);
    return clone(item);
  }
  updateMenu(menuId: string, patch: Partial<Pick<Menu, 'name' | 'description' | 'published'>>): Menu {
    const item = this.data.menus.find((menu) => menu.id === menuId);
    if (!item) throw new Error('Menu not found');
    Object.assign(item, patch, { updatedAt: new Date().toISOString() });
    return clone(item);
  }
  deleteMenu(menuId: string): void { const index = this.data.menus.findIndex((menu) => menu.id === menuId); if (index >= 0) this.data.menus.splice(index, 1); }

  listCategoriesForBranch(companyId: string, branchId: string): MenuCategory[] { return clone(this.data.categories.filter((item) => item.companyId === companyId && item.branchId === branchId).sort((a, b) => a.sortOrder - b.sortOrder)); }
  getCategory(categoryId: string): MenuCategory | undefined { const item = this.data.categories.find((category) => category.id === categoryId); return item ? clone(item) : undefined; }
  createCategory(input: Omit<MenuCategory, 'id' | 'createdAt' | 'updatedAt'>): MenuCategory {
    const now = new Date().toISOString();
    const item: MenuCategory = { id: this.newId('category'), createdAt: now, updatedAt: now, ...input };
    this.data.categories.push(item);
    return clone(item);
  }
  updateCategory(categoryId: string, patch: Partial<Pick<MenuCategory, 'name' | 'icon' | 'sortOrder' | 'visible'>>): MenuCategory {
    const item = this.data.categories.find((category) => category.id === categoryId);
    if (!item) throw new Error('Category not found');
    Object.assign(item, patch, { updatedAt: new Date().toISOString() });
    return clone(item);
  }
  deleteCategory(categoryId: string): void { const index = this.data.categories.findIndex((category) => category.id === categoryId); if (index >= 0) this.data.categories.splice(index, 1); }

  listProductsForBranch(companyId: string, branchId: string): MenuProduct[] { return clone(this.data.products.filter((item) => item.companyId === companyId && item.branchId === branchId)); }
  getProduct(productId: string): MenuProduct | undefined { const item = this.data.products.find((product) => product.id === productId); return item ? clone(item) : undefined; }
  createProduct(input: Omit<MenuProduct, 'id' | 'createdAt' | 'updatedAt'>): MenuProduct {
    const now = new Date().toISOString();
    const item: MenuProduct = { id: this.newId('product'), createdAt: now, updatedAt: now, ...input };
    this.data.products.push(item);
    return clone(item);
  }
  updateProduct(productId: string, patch: Partial<Omit<MenuProduct, 'id' | 'companyId' | 'branchId' | 'createdAt' | 'updatedAt'>>): MenuProduct {
    const item = this.data.products.find((product) => product.id === productId);
    if (!item) throw new Error('Product not found');
    Object.assign(item, patch, { updatedAt: new Date().toISOString() });
    return clone(item);
  }
  deleteProduct(productId: string): void { const index = this.data.products.findIndex((product) => product.id === productId); if (index >= 0) this.data.products.splice(index, 1); }

  listSectors(companyId: string, branchId: string): DiningSector[] { return clone(this.data.sectors.filter(x => x.companyId === companyId && x.branchId === branchId)); }
  getSector(id: string): DiningSector | undefined { const x=this.data.sectors.find(v=>v.id===id); return x?clone(x):undefined; }
  createSector(input: Omit<DiningSector,'id'|'createdAt'>): DiningSector { const x={...input,id:this.newId('sector'),createdAt:new Date().toISOString()}; this.data.sectors.push(x); return clone(x); }
  renameSector(id:string,name:string){const s=this.data.sectors.find(s=>s.id===id)!;s.name=name;return clone(s)}
  deleteSector(id:string):void{this.data.sectors=this.data.sectors.filter(x=>x.id!==id);}
  listTables(companyId:string, branchId:string):DiningTable[]{return clone(this.data.tables.filter(x=>x.companyId===companyId&&x.branchId===branchId));}
  getTable(id:string):DiningTable|undefined{const x=this.data.tables.find(v=>v.id===id);return x?clone(x):undefined;}
  findTableByQr(qrToken:string):DiningTable|undefined{const x=this.data.tables.find(v=>v.qrToken===qrToken);return x?clone(x):undefined;}
  createTable(input:Omit<DiningTable,'id'>):DiningTable{const x={...input,id:this.newId('table')};this.data.tables.push(x);return clone(x);}
  updateTable(id:string,patch:Partial<Pick<DiningTable,'name'|'sectorId'|'capacity'|'status'|'assignedUserId'|'qrToken'|'qrRevokedAt'|'activeVisitId'>>):DiningTable{const x=this.data.tables.find(v=>v.id===id);if(!x)throw new Error('Table not found');Object.assign(x,patch);return clone(x);}
  deleteTable(id:string):void{this.data.tables=this.data.tables.filter(x=>x.id!==id);}
  listVisits(companyId:string,branchId:string):DiningVisit[]{return clone(this.data.visits.filter(x=>x.companyId===companyId&&x.branchId===branchId));}
  createVisit(input:Omit<DiningVisit,'id'>):DiningVisit{const x={...input,id:this.newId('visit')};this.data.visits.push(x);return clone(x);}
  updateVisit(id:string,patch:Partial<Pick<DiningVisit,'endedAt'|'expiresAt'>>):DiningVisit{const x=this.data.visits.find(v=>v.id===id);if(!x)throw new Error('Visit not found');Object.assign(x,patch);return clone(x);}

  getModifierGroups(productId: string): ProductModifierGroup[] { return clone(this.data.products.find((product) => product.id === productId)?.modifiers ?? []); }

  private newId(prefix: string): string {
    return `${prefix}_${randomUUID().replaceAll('-', '').slice(0, 16)}`;
  }
}
