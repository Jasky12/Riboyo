import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { AddressInfo } from 'node:net';
import { AuthService } from '../src/application/auth.service.ts';
import { OwnerManagementService, type OwnerDashboard } from '../src/application/owner-management.service.ts';
import type { AuthProfile } from '../src/domain/auth-models.ts';
import { MemoryStore } from '../src/store/memory-store.ts';
import { createApp } from '../src/http/app.ts';

const previousNodeEnv = process.env['NODE_ENV'];
process.env['NODE_ENV'] = 'test';
test.after(() => {
  if (previousNodeEnv === undefined) delete process.env['NODE_ENV'];
  else process.env['NODE_ENV'] = previousNodeEnv;
});

async function fixture(prefix: string) {
  const store = new MemoryStore();
  const auth = new AuthService(store);
  const owner = await auth.registerOwner({ displayName: `${prefix} Owner`, email: `${randomUUID()}@example.test`, password: `test-${randomUUID()}`, companyName: `${prefix} Company`, branchName: `${prefix} Main`, city: 'Santiago' });
  return { store, auth, ownerService: new OwnerManagementService(auth, store), owner };
}

test('M03 updates only the authenticated company and persists branch configuration', async () => {
  const a = await fixture('A');
  const b = await fixture('B');
  const companyA = a.owner.profile.user.companyId as string;
  const branchA = a.owner.profile.branches[0].id;
  const branchB = b.owner.profile.branches[0].id;

  const updatedCompany = a.ownerService.updateCompany(a.owner.sessionToken, { name: 'A Restaurant', rut: '76.543.210-9', phone: '+56 9 1234 5678', contactEmail: 'contact@example.test', category: 'Chilena', city: 'Santiago' });
  assert.equal(updatedCompany.name, 'A Restaurant');
  assert.equal(updatedCompany.rut, '76.543.210-9');
  assert.throws(() => a.ownerService.updateBranch(a.owner.sessionToken, branchB, { name: 'Foreign branch' }), { code: 'RESOURCE_NOT_FOUND' });

  const branch = a.ownerService.updateBranch(a.owner.sessionToken, branchA, {
    address: 'Av. Central 120', capacity: 42, currency: 'CLP', timeZone: 'America/Santiago',
    paymentMethods: ['cash', 'debit_card'],
    stations: [{ name: 'Cocina', kind: 'kitchen', active: true }, { name: 'Bebidas sin alcohol', kind: 'bar', active: true }],
  });
  assert.equal(branch.address, 'Av. Central 120');
  assert.deepEqual(branch.paymentMethods, ['cash', 'debit_card']);
  assert.deepEqual(branch.stations.map((station) => station.kind), ['kitchen', 'bar']);
  assert.throws(() => a.ownerService.updateBranch(a.owner.sessionToken, branchA, { paymentMethods: [{ type: 'credit_card', bankAccount: 'must-not-be-accepted' }] }), { code: 'INVALID_FIELD' });
  assert.equal(a.ownerService.dashboard(a.owner.sessionToken).company.id, companyA);
  assert.equal(b.ownerService.dashboard(b.owner.sessionToken).company.id, b.owner.profile.user.companyId);
  assert.notEqual(a.ownerService.dashboard(a.owner.sessionToken).company.id, b.ownerService.dashboard(b.owner.sessionToken).company.id);
});

test('M03 invitation acceptance binds the invited employee to one company and assigned branches', async () => {
  const a = await fixture('Invite A');
  const b = await fixture('Invite B');
  const branchId = a.owner.profile.branches[0].id;
  const email = `${randomUUID()}@example.test`;
  const invite = a.ownerService.createInvitation(a.owner.sessionToken, { email, assignments: [{ branchId, role: 'waiter' }, { branchId, role: 'kitchen' }] });
  assert.ok(invite.token);
  assert.equal('tokenHash' in invite, false);
  assert.throws(() => b.ownerService.revokeInvitation(b.owner.sessionToken, invite.id), { code: 'RESOURCE_NOT_FOUND' });
  assert.throws(() => a.ownerService.createInvitation(a.owner.sessionToken, { email: `${randomUUID()}@example.test`, assignments: [{ branchId: b.owner.profile.branches[0].id, role: 'bar' }] }), { code: 'RESOURCE_NOT_FOUND' });

  const result = await a.ownerService.acceptInvitation({ token: invite.token, displayName: 'QA Staff', password: `staff-${randomUUID()}`, preferredLocale: 'es' });
  assert.equal(result.profile.user.companyId, a.owner.profile.user.companyId);
  assert.deepEqual(result.profile.roles.map((role) => role.role).sort(), ['kitchen', 'waiter']);
  assert.deepEqual(result.profile.branches.map((branch) => branch.id), [branchId]);
  await assert.rejects(() => a.ownerService.acceptInvitation({ token: invite.token, displayName: 'Second use', password: `staff-${randomUUID()}` }), { code: 'RESOURCE_NOT_FOUND' });
  assert.equal(a.ownerService.dashboard(a.owner.sessionToken).summary.activeStaff, 1);
  assert.equal(a.ownerService.dashboard(a.owner.sessionToken, branchId).staff[0].user.email, email);
});

test('M03 roles cannot grant Owner, employees can be deactivated without deleting history, and sessions are revoked', async () => {
  const a = await fixture('Access');
  const branchId = a.owner.profile.branches[0].id;
  const email = `${randomUUID()}@example.test`;
  const invite = a.ownerService.createInvitation(a.owner.sessionToken, { email, assignments: [{ branchId, role: 'waiter' }] });
  const employee = await a.ownerService.acceptInvitation({ token: invite.token, displayName: 'Staff', password: `staff-${randomUUID()}` });
  const employeeId = employee.profile.user.id;
  const session = employee.sessionToken;

  assert.throws(() => a.ownerService.setStaffAssignments(a.owner.sessionToken, employeeId, { assignments: [{ branchId, role: 'owner' }] }), { code: 'PRIVILEGE_ESCALATION_DENIED' });
  assert.throws(() => a.ownerService.setStaffAssignments(a.owner.sessionToken, a.owner.profile.user.id, { assignments: [] }), { code: 'PRIVILEGE_ESCALATION_DENIED' });
  a.ownerService.setStaffAssignments(a.owner.sessionToken, employeeId, { assignments: [{ branchId, role: 'bar' }] });
  assert.deepEqual(a.ownerService.dashboard(a.owner.sessionToken).staff[0].assignments.map((item) => item.role), ['bar']);

  const disabled = a.ownerService.setStaffStatus(a.owner.sessionToken, employeeId, 'disabled');
  assert.equal(disabled.status, 'disabled');
  assert.equal(a.auth.getProfile(session), null);
  assert.equal(a.store.getUserById(employeeId)?.status, 'disabled');
  assert.ok(a.store.getRoleAssignmentsForUser(employeeId).length > 0);
  assert.equal(a.ownerService.dashboard(a.owner.sessionToken).summary.activeStaff, 0);
  assert.equal(a.store.listAuditEvents().some((event) => event.action === 'staff.deactivated'), true);
});

test('M03 branch status and dashboard counters use stored records, not invented metrics', async () => {
  const a = await fixture('Metrics');
  const branchId = a.owner.profile.branches[0].id;
  const before = a.ownerService.dashboard(a.owner.sessionToken);
  assert.deepEqual(before.summary, { activeBranches: 1, activeStaff: 0, pendingInvitations: 0, totalBranches: 1 });
  a.ownerService.createBranch(a.owner.sessionToken, { name: 'North', city: 'Valparaíso', capacity: 8 });
  const afterCreate = a.ownerService.dashboard(a.owner.sessionToken);
  assert.equal(afterCreate.summary.totalBranches, 2);
  assert.equal(afterCreate.summary.activeBranches, 2);
  a.ownerService.updateBranch(a.owner.sessionToken, branchId, { status: 'maintenance' });
  const afterUpdate = a.ownerService.dashboard(a.owner.sessionToken);
  assert.equal(afterUpdate.summary.activeBranches, 1);
  assert.equal(afterUpdate.summary.totalBranches, 2);
  assert.equal(afterUpdate.branches.find((branch) => branch.id === branchId)?.status, 'maintenance');
});

test('M03 HTTP routes expose only the signed-in Owner company and complete invite acceptance', async () => {
  const server = createApp({ testMemory: true }).listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const request = (path: string, body?: unknown, cookie?: string, method = body ? 'POST' : 'GET') => fetch(`${baseUrl}/api${path}`, {
    method,
    headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  try {
    const credentials = { displayName: 'HTTP Owner', email: `${randomUUID()}@example.test`, password: `Owner-${randomUUID()}Aa1!`, companyName: 'HTTP Company', branchName: 'HTTP Main', city: 'Santiago', preferredLocale: 'es' };
    const ownerResponse = await request('/auth/register', credentials);
    assert.equal(ownerResponse.status, 201);
    const ownerCookie = ownerResponse.headers.get('set-cookie')?.split(';')[0];
    assert.ok(ownerCookie);
    const dashboardResponse = await request('/owner/dashboard', undefined, ownerCookie);
    assert.equal(dashboardResponse.status, 200);
    const dashboard = await dashboardResponse.json() as OwnerDashboard;
    assert.equal(dashboard.company.name, 'HTTP Company');
    assert.equal(dashboard.summary.activeBranches, 1);
    assert.equal(dashboard.staff.length, 0);

    const branchResponse = await request('/owner/branches', { name: 'HTTP North', city: 'Valparaíso', currency: 'CLP', timeZone: 'America/Santiago' }, ownerCookie);
    assert.equal(branchResponse.status, 201);
    const refreshed = await request('/owner/dashboard', undefined, ownerCookie);
    assert.equal((await refreshed.json() as OwnerDashboard).summary.totalBranches, 2);

    const inviteResponse = await request('/owner/invitations', { email: `${randomUUID()}@example.test`, assignments: [{ branchId: dashboard.branches[0].id, role: 'bar' }] }, ownerCookie);
    assert.equal(inviteResponse.status, 201);
    const invite = (await inviteResponse.json() as { invitation: { token: string; tokenHash?: string } }).invitation;
    assert.ok(invite.token);
    assert.equal('tokenHash' in invite, false);
    const accepted = await request('/owner/invitations/accept', { token: invite.token, displayName: 'HTTP Staff', password: `Staff-${randomUUID()}Aa1!`, preferredLocale: 'es' });
    assert.equal(accepted.status, 201);
    const employee = await accepted.json() as { profile: AuthProfile };
    assert.equal(employee.profile.user.companyId, dashboard.company.id);
    const replay = await request('/owner/invitations/accept', { token: invite.token, displayName: 'Replay', password: `Replay-${randomUUID()}Aa1!`, preferredLocale: 'es' });
    assert.equal(replay.status, 404);

    const other = await request('/auth/register', { ...credentials, email: `${randomUUID()}@example.test`, companyName: 'Foreign Company' });
    assert.equal(other.status, 201);
    const otherCookie = other.headers.get('set-cookie')?.split(';')[0];
    assert.ok(otherCookie);
    const foreignWrite = await request(`/owner/branches/${dashboard.branches[0].id}`, { name: 'Stolen branch' }, otherCookie, 'PATCH');
    assert.equal(foreignWrite.status, 404);
    const forbidden = await request('/owner/dashboard', undefined, undefined);
    assert.equal(forbidden.status, 401);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
