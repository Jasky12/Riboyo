import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { AuthService } from '../src/application/auth.service.ts';
import { MenuManagementService } from '../src/application/menu-management.service.ts';
import { OwnerManagementService } from '../src/application/owner-management.service.ts';
import { MemoryStore } from '../src/store/memory-store.ts';

process.env['NODE_ENV'] = 'test';

function fixture() {
  const store = new MemoryStore();
  const auth = new AuthService(store);
  const owner = auth.registerOwner({ displayName: 'Portal Owner', email: `${randomUUID()}@example.test`, password: `Owner-${randomUUID()}Aa1!`, companyName: 'Portal Company', branchName: 'Centro', city: 'Santiago', preferredLocale: 'es' });
  return { store, auth, ownerService: new OwnerManagementService(auth, store), menu: new MenuManagementService(auth, store), owner };
}

test('shared portal exposes branch_admin dashboard with effective catalog permissions', () => {
  const a = fixture();
  const branchId = a.owner.profile.branches[0].id;
  const email = `${randomUUID()}@example.test`;
  const invitation = a.ownerService.createInvitation(a.owner.sessionToken, { email, assignments: [{ branchId, role: 'branch_admin', actions: ['read'] }] });
  const manager = a.ownerService.acceptInvitation({ token: invitation.token, displayName: 'Branch Manager', password: `Manager-${randomUUID()}Aa1!`, preferredLocale: 'es' });

  const profile = a.auth.getProfile(manager.sessionToken);
  assert.deepEqual(profile?.branchPermissions[branchId], ['read']);
  assert.equal(a.ownerService.dashboard(manager.sessionToken).branches[0].id, branchId);
  assert.throws(() => a.menu.catalog(manager.sessionToken, branchId) && a.menu.createCategory(manager.sessionToken, { branchId, name: 'Entradas' }), { code: 'AUTH_FORBIDDEN' });

  const managerId = manager.profile.user.id;
  a.ownerService.setStaffAssignments(a.owner.sessionToken, managerId, { assignments: [{ branchId, role: 'branch_admin', actions: ['read', 'create'] }] });
  const category = a.menu.createCategory(manager.sessionToken, { branchId, name: 'Entradas' });
  assert.equal(category.name, 'Entradas');
  assert.throws(() => a.menu.updateCategory(manager.sessionToken, category.id, { name: 'Solo owner' }), { code: 'AUTH_FORBIDDEN' });

  a.ownerService.setStaffAssignments(a.owner.sessionToken, managerId, { assignments: [{ branchId, role: 'branch_admin', actions: ['read', 'create', 'update', 'delete'] }] });
  assert.equal(a.menu.updateCategory(manager.sessionToken, category.id, { name: 'Editada por gerente' }).name, 'Editada por gerente');
  a.menu.deleteCategory(manager.sessionToken, category.id);
  assert.throws(() => a.ownerService.setStaffAssignments(manager.sessionToken, managerId, { assignments: [{ branchId, role: 'branch_admin', actions: ['read', 'create', 'update', 'delete'] }] }), { code: 'AUTH_FORBIDDEN' });
});

test('shared portal blocks branch and company cross-access for branch_admin', () => {
  const a = fixture();
  const branchA = a.owner.profile.branches[0].id;
  const branchB = a.ownerService.createBranch(a.owner.sessionToken, { name: 'Providencia', city: 'Santiago' }).id;
  const email = `${randomUUID()}@example.test`;
  const invitation = a.ownerService.createInvitation(a.owner.sessionToken, { email, assignments: [{ branchId: branchA, role: 'branch_admin', actions: ['read', 'create', 'update', 'delete'] }] });
  const manager = a.ownerService.acceptInvitation({ token: invitation.token, displayName: 'Scoped Manager', password: `Manager-${randomUUID()}Aa1!`, preferredLocale: 'es' });
  assert.deepEqual(a.auth.getProfile(manager.sessionToken)?.branches.map((branch) => branch.id), [branchA]);
  assert.throws(() => a.menu.catalog(manager.sessionToken, branchB), { code: 'AUTH_FORBIDDEN' });
});
