import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { AuthService } from '../src/application/auth.service.ts';
import { hashPassword } from '../src/security/password.ts';
import { MemoryStore } from '../src/store/memory-store.ts';

test('M02 global company operations require Super Admin and record status audit', async () => {
  const store = new MemoryStore();
  const auth = new AuthService(store);
  const password = randomUUID();
  const user = store.createUser({ email: randomUUID() + '@example.test', displayName: 'Super Admin', companyId: null, status: 'active', preferredLocale: 'es', emailVerifiedAt: new Date().toISOString(), passwordHash: await hashPassword(password) });
  store.createRoleAssignment({ userId: user.id, companyId: null, branchId: null, role: 'super_admin' });
  const session = (await auth.login({ email: user.email, password })).sessionToken;

  const companies = auth.listAdminCompanies(session, 'Demo Food');
  assert.equal(companies.length, 1);
  assert.equal(companies[0].status, 'active');
  assert.equal(auth.listAdminCompanies(session, companies[0].id).length, 1);
  const updated = auth.setCompanyStatus(session, companies[0].id, 'suspended');
  assert.equal(updated.status, 'suspended');
  const suspended = auth.adminOverview(session);
  assert.equal(suspended.activeCompanies, 1);
  assert.equal(suspended.suspendedCompanies, 1);
  assert.equal(store.listAuditEvents()[0].action, 'company.suspended');
  assert.equal(store.listSessionsForCompany(companies[0].id).length, 0);

  const restored = auth.setCompanyStatus(session, companies[0].id, 'active');
  assert.equal(restored.status, 'active');
  const active = auth.adminOverview(session);
  assert.equal(active.activeCompanies, 2);
  assert.equal(active.suspendedCompanies, 0);
  assert.deepEqual(active.recentAudit.map((event) => event.action), ['company.activated', 'company.suspended']);
});

test('M02 overview reflects companies registered through the M01 owner flow', async () => {
  const store = new MemoryStore();
  const auth = new AuthService(store);
  const password = randomUUID();
  const user = store.createUser({ email: randomUUID() + '@example.test', displayName: 'Super Admin', companyId: null, status: 'active', preferredLocale: 'es', emailVerifiedAt: new Date().toISOString(), passwordHash: await hashPassword(password) });
  store.createRoleAssignment({ userId: user.id, companyId: null, branchId: null, role: 'super_admin' });
  const session = (await auth.login({ email: user.email, password })).sessionToken;
  const before = auth.adminOverview(session);

  const credentials = { email: 'owner-m02@example.test', password: randomUUID() };
  const owner = await auth.registerOwner({ ...credentials, displayName: 'Fictional Owner', companyName: 'Fictional Restaurant', branchName: 'Main Branch', city: 'Santiago' });

  const after = auth.adminOverview(session);
  assert.equal(after.companies, before.companies + 1);
  assert.equal(after.activeCompanies, before.activeCompanies + 1);
  assert.equal(after.branches, before.branches + 1);
  assert.equal(after.users, before.users + 1);
  const registeredCompany = auth.listAdminCompanies(session, 'fictional-restaurant');
  assert.equal(registeredCompany.length, 1);
  assert.equal(registeredCompany[0].ownerCount, 1);
  assert.deepEqual(registeredCompany[0].owners, [{ displayName: 'Fictional Owner', createdAt: registeredCompany[0].owners[0].createdAt }]);
  assert.equal('email' in registeredCompany[0].owners[0], false);
  assert.equal('id' in registeredCompany[0].owners[0], false);
  const id = registeredCompany[0].id;
  assert.ok(auth.getProfile(owner.sessionToken));
  auth.setCompanyStatus(session, id, 'suspended');
  assert.equal(auth.getProfile(owner.sessionToken), null);
  await assert.rejects(() => auth.login(credentials));
  auth.setCompanyStatus(session, id, 'active');
  assert.equal(auth.getProfile(owner.sessionToken), null);
  assert.ok((await auth.login(credentials)).sessionToken);
});

test('M02 rejects owner sessions from global operations', async () => {
  const store = new MemoryStore();
  const auth = new AuthService(store);
  const password = randomUUID();
  const result = await auth.registerOwner({ displayName: 'Owner', email: 'owner@example.test', password, companyName: 'Owner Company', branchName: 'Main', city: 'Santiago' });
  assert.throws(() => auth.adminOverview(result.sessionToken), (error: { code?: string }) => error.code === 'AUTH_FORBIDDEN');
  assert.throws(() => auth.listAdminCompanies(result.sessionToken), { code: 'AUTH_FORBIDDEN' });
  assert.throws(() => auth.setCompanyStatus(result.sessionToken, 'company_001', 'suspended'), { code: 'AUTH_FORBIDDEN' });
  assert.equal(store.listAuditEvents().length, 0);
});
