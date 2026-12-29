import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { AuthService } from '../src/application/auth.service.ts';
import { MenuManagementService } from '../src/application/menu-management.service.ts';
import { OwnerManagementService } from '../src/application/owner-management.service.ts';
import { MemoryStore } from '../src/store/memory-store.ts';
import { WaiterService } from '../src/application/waiter.service.ts';

process.env['NODE_ENV'] = 'test';

async function fixture() {
  const store = new MemoryStore();
  const auth = new AuthService(store);
  const owner = await auth.registerOwner({ displayName: 'Portal Owner', email: `${randomUUID()}@example.test`, password: `Owner-${randomUUID()}Aa1!`, companyName: 'Portal Company', branchName: 'Centro', city: 'Santiago', preferredLocale: 'es' });
  return { store, auth, ownerService: new OwnerManagementService(auth, store), menu: new MenuManagementService(auth, store), owner };
}

test('C02 operations accumulate within a branch and disappear on revocation', async () => {
  const {store,auth,ownerService,owner}= await fixture();
  const service=new WaiterService(auth,store);
  const first=owner.profile.branches[0].id;
  const second=ownerService.createBranch(owner.sessionToken,{name:'Sur',city:'Santiago'}).id;
  const assignments=[
    {branchId:first,role:'branch_admin'},
    {branchId:first,role:'kitchen'},
    {branchId:second,role:'bar'},
    {branchId:second,role:'waiter'},
  ];
  const invitation=ownerService.createInvitation(owner.sessionToken,{email:randomUUID()+'@example.test',assignments});
  const staff=await ownerService.acceptInvitation({token:invitation.token,displayName:'Equipo',password:randomUUID()+'Aa1!',preferredLocale:'es'});
  const token=staff.sessionToken;
  assert.deepEqual(staff.profile.branchPermissions,{[first]:['read']});
  assert.deepEqual(staff.profile.operations,{[first]:['kitchen'],[second]:['waiter','bar']});
  assert.deepEqual(auth.getProfile(owner.sessionToken)?.operations[second],['waiter','kitchen','bar']);
  assert.throws(()=>service.dashboard(token,first),{code:'AUTH_FORBIDDEN'});
  assert.throws(()=>service.stationDashboard(token,second,'kitchen'),{code:'AUTH_FORBIDDEN'});
  assert.throws(()=>service.stationDashboard(token,first,'bar'),{code:'AUTH_FORBIDDEN'});
  service.stationDashboard(token,first,'kitchen');
  service.dashboard(token,second);
  const id=staff.profile.user.id;
  ownerService.updateBranch(owner.sessionToken,second,{status:'inactive'});
  ownerService.setStaffAssignments(owner.sessionToken,id,{assignments:assignments.slice(0,2)});
  assert.throws(()=>service.dashboard(token,second),{code:'AUTH_FORBIDDEN'});
  assert.equal(store.getRoleAssignmentsForUser(id).filter(r=>r.branchId===second).length,2);
  ownerService.updateBranch(owner.sessionToken,second,{status:'active'});
  ownerService.setStaffAssignments(owner.sessionToken,id,{assignments:[]});
  assert.throws(()=>service.dashboard(token,second),{code:'AUTH_FORBIDDEN'});
  assert.ok(ownerService.dashboard(owner.sessionToken).staff.some(s=>s.user.id===id && !s.assignments.length));
});

test('shared portal exposes branch_admin dashboard with effective catalog permissions', async () => {
  const a = await fixture();
  const branchId = a.owner.profile.branches[0].id;
  const email = `${randomUUID()}@example.test`;
  const invitation = a.ownerService.createInvitation(a.owner.sessionToken, { email, assignments: [{ branchId, role: 'branch_admin', actions: ['read'] }] });
  const manager = await a.ownerService.acceptInvitation({ token: invitation.token, displayName: 'Branch Manager', password: `Manager-${randomUUID()}Aa1!`, preferredLocale: 'es' });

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

test('shared portal blocks branch and company cross-access for branch_admin', async () => {
  const a = await fixture();
  const branchA = a.owner.profile.branches[0].id;
  const branchB = a.ownerService.createBranch(a.owner.sessionToken, { name: 'Providencia', city: 'Santiago' }).id;
  const email = `${randomUUID()}@example.test`;
  const invitation = a.ownerService.createInvitation(a.owner.sessionToken, { email, assignments: [{ branchId: branchA, role: 'branch_admin', actions: ['read', 'create', 'update', 'delete'] }] });
  const manager = await a.ownerService.acceptInvitation({ token: invitation.token, displayName: 'Scoped Manager', password: `Manager-${randomUUID()}Aa1!`, preferredLocale: 'es' });
  assert.deepEqual(a.auth.getProfile(manager.sessionToken)?.branches.map((branch) => branch.id), [branchA]);
  assert.throws(() => a.menu.catalog(manager.sessionToken, branchB), { code: 'AUTH_FORBIDDEN' });
});

test('branch manager delegates operational staff only within authorized branches', async () => {
  const a = await fixture();
  const branchId = a.owner.profile.branches[0].id;
  const otherBranchId = a.ownerService.createBranch(a.owner.sessionToken, { name: 'Sur', city: 'Santiago' }).id;
  const managerInvite = a.ownerService.createInvitation(a.owner.sessionToken, {
    email: `${randomUUID()}@example.test`,
    assignments: [{ branchId, role: 'branch_admin', actions: ['read', 'create', 'update'] }],
  });
  const manager = await a.ownerService.acceptInvitation({ token: managerInvite.token, displayName: 'Gerente', password: `Manager-${randomUUID()}Aa1!`, preferredLocale: 'es' });

  const employeeInvite = a.ownerService.createInvitation(manager.sessionToken, {
    email: `${randomUUID()}@example.test`,
    assignments: [{ branchId, role: 'waiter', actions: ['read'] }],
  });
  const employee = await a.ownerService.acceptInvitation({ token: employeeInvite.token, displayName: 'Garzón', password: `Employee-${randomUUID()}Aa1!`, preferredLocale: 'es' });
  assert.equal(a.ownerService.dashboard(manager.sessionToken, branchId).staff.some((person) => person.user.id === employee.profile.user.id), true);
  a.ownerService.setStaffStatus(manager.sessionToken, employee.profile.user.id, 'disabled');
  assert.equal(a.auth.getProfile(employee.sessionToken), null);
  assert.throws(() => a.ownerService.createInvitation(manager.sessionToken, {
    email: `${randomUUID()}@example.test`, assignments: [{ branchId: otherBranchId, role: 'bar', actions: ['read'] }],
  }), { code: 'AUTH_FORBIDDEN' });
  assert.throws(() => a.ownerService.createInvitation(manager.sessionToken, {
    email: `${randomUUID()}@example.test`, assignments: [{ branchId, role: 'branch_admin', actions: ['read'] }],
  }), { code: 'PRIVILEGE_ESCALATION_DENIED' });
  assert.throws(() => a.ownerService.setStaffAssignments(manager.sessionToken, manager.profile.user.id, { assignments: [] }), { code: 'AUTH_FORBIDDEN' });
});
