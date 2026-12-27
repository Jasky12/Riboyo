import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/http/app.ts';
import { settlementScenario } from './settlement-scenario.ts';

test('PostgreSQL identity, tenant roles, revocation and restart', async (t) => {
  const url = new URL(process.env.DATABASE_URL);
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/riboyo_test');
  assert.equal(url.username, 'riboyo_test_login');
  assert.equal(process.env.NODE_ENV, 'test');
  const app = createApp();
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  t.after(async () => {
    server.close();
    await app.locals.close();
  });
  const base = 'http://127.0.0.1:' + server.address().port + '/api';
  const api = async (path, body, cookie = '', status = 200, method = body ? 'POST' : 'GET') => {
    const res = await fetch(base + path, {
      method,
      headers: { cookie, 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = res.status === 204 ? {} : await res.json();
    assert.equal(res.status, status, path + ' ' + res.status + ' ' + (data.error?.code ?? ''));
    return { ...data, cookie: res.headers.getSetCookie().at(-1)?.split(';')[0] };
  };
  const email = () => 'b03-' + randomUUID() + '@example.test';
  const credentials = { email: email(), password: randomUUID() };
  const register = (cred) =>
    api(
      '/auth/register',
      {
        displayName: 'Identity test',
        companyName: 'B03 ' + cred.email.slice(4, 12),
        branchName: 'Centro',
        city: 'Santiago',
        ...cred,
      },
      '',
      201,
    );
  const a = await register(credentials),
    other = await register({ email: email(), password: randomUUID() });
  const [branch] = a.profile.branches,
    foreign = other.profile.branches[0];
  const me = async (c) => (await api('/auth/me', undefined, c)).authenticated;
  assert(await me(a.cookie));
  await api('/auth/profile', { preferredLocale: 'ht' }, a.cookie, 200, 'PATCH');
  await api('/auth/profile', { companyId: foreign.companyId }, a.cookie, 400, 'PATCH');
  await api('/auth/session/branch', { branchId: foreign.id }, a.cookie, 403, 'PATCH');
  await api('/admin/overview', undefined, a.cookie, 403);
  await api('/owner/branches/' + foreign.id, { name: 'wrong' }, a.cookie, 404, 'PATCH');
  const { branch: second } = await api('/owner/branches', { name: 'Sur', city: 'Santiago' }, a.cookie, 201);
  await api(
    '/owner/branches/' + second.id,
    { paymentMethods: ['cash'], stations: [{ name: 'Bar', kind: 'bar', active: true }] },
    a.cookie,
    200,
    'PATCH',
  );
  const owner = await api('/auth/login', credentials);
  assert.equal(owner.profile.activeBranchId, null);
  assert.equal(owner.profile.user.preferredLocale, 'ht');
  await api('/auth/session/branch', { branchId: branch.id }, owner.cookie, 200, 'PATCH');
  const assignments = [
    { branchId: branch.id, role: 'branch_admin', actions: ['read'] },
    { branchId: second.id, role: 'waiter' },
  ];
  const invite = (assignments, status = 201) =>
    api('/owner/invitations', { email: email(), assignments }, a.cookie, status);
  await invite([{ branchId: foreign.id, role: 'waiter' }], 404);
  await invite([{ branchId: branch.id, role: 'super_admin' }], 403);
  const { invitation } = await invite(assignments);
  const accept = { displayName: 'Staff', password: randomUUID(), token: invitation.token };
  const staff = await api('/owner/invitations/accept', accept, '', 201);
  await api('/owner/invitations/accept', accept, '', 404);
  const canceled = (await invite(assignments)).invitation;
  await api('/owner/invitations/' + canceled.id, undefined, a.cookie, 204, 'DELETE');
  await api('/owner/invitations/accept', { ...accept, token: canceled.token }, '', 404);
  const dashboard = await api('/owner/dashboard', undefined, staff.cookie);
  assert.deepEqual(
    dashboard.branches.map((b) => b.id),
    [branch.id],
  );
  await api('/owner/dashboard?branchId=' + second.id, undefined, staff.cookie, 404);
  await api('/owner/menu?branchId=' + branch.id, undefined, staff.cookie);
  await api('/owner/menu?branchId=' + second.id, undefined, staff.cookie, 403);
  await api('/owner/menu/menus', { branchId: branch.id, name: 'Read only' }, staff.cookie, 403);
  const { sector } = await api(
    '/owner/tables/sectors',
    { name: 'Sala', branchId: branch.id },
    owner.cookie,
    201,
  );
  const { table } = await api(
    '/owner/tables',
    { name: 'Mesa', capacity: 4, sectorId: sector.id, branchId: branch.id },
    owner.cookie,
    201,
  );
  await api('/owner/tables/' + table.id + '/visits', {}, owner.cookie, 201);
  await api('/public/tables/' + table.qrToken + '/visit', { name: 'Guest' });
  await api('/owner/company', { name: 'wrong' }, staff.cookie, 403, 'PATCH');
  await api('/auth/roles', { targetUserId: staff.profile.user.id, role: 'owner' }, a.cookie, 403);
  const path = '/owner/staff/' + staff.profile.user.id;
  await api(
    path + '/assignments',
    { assignments: [{ branchId: branch.id, role: 'waiter' }] },
    a.cookie,
    200,
    'PATCH',
  );
  assert.equal(await me(staff.cookie), false);
  const loginStaff = () => api('/auth/login', { email: invitation.email, password: accept.password });
  const waiter = await loginStaff();
  await api('/waiter/' + branch.id + '/dashboard', undefined, waiter.cookie);
  await api('/waiter/' + second.id + '/dashboard', undefined, waiter.cookie, 403);
  await api(path + '/status', { status: 'disabled' }, a.cookie, 200, 'PATCH');
  assert.equal(await me(waiter.cookie), false);
  await api(path + '/status', { status: 'active' }, a.cookie, 200, 'PATCH');
  const admin = await api('/auth/login', {
    email: 'admin.b03@example.test',
    password: process.env.RIBOYO_DEMO_SECRET,
  });
  assert.deepEqual(admin.profile.branches, []);
  await api('/owner/dashboard', undefined, admin.cookie, 403);
  const status = (s) =>
    api('/admin/companies/' + branch.companyId + '/status', { status: s }, admin.cookie, 200, 'PATCH');
  await status('suspended');
  assert.equal(await me(owner.cookie), false);
  assert(await me(other.cookie));
  await api('/auth/login', credentials, '', 401);
  await status('active');
  assert.equal(await me(a.cookie), false);
  const session = await api('/auth/login', credentials);
  const recovery = await api('/auth/recovery/request', { email: credentials.email });
  const newPassword = randomUUID();
  await api('/auth/recovery/confirm', { newPassword }, recovery.cookie);
  await api('/auth/recovery/confirm', { newPassword }, recovery.cookie, 400);
  assert.equal(await me(session.cookie), false);
  const fresh = await api('/auth/login', { ...credentials, password: newPassword });
  const changed = await api(
    '/auth/change-password',
    { currentPassword: newPassword, newPassword: randomUUID() },
    fresh.cookie,
  );
  assert.equal(await me(fresh.cookie), false);
  assert(await me(changed.cookie));
  await api('/auth/logout', {}, changed.cookie);
  assert.equal(await me(changed.cookie), false);
  const bad = { email: email(), password: randomUUID() };
  for (let i = 0; i < 5; i++) await api('/auth/login', bad, '', 401);
  await api('/auth/login', bad, '', 429);
  process.env.RIBOYO_DEMO_DATA = '1';
  process.env.RIBOYO_DEMO_LINKS = JSON.stringify({
    company_001: branch.companyId,
    branch_001: branch.id,
    user_demo_waiter: staff.profile.user.id,
  });
  const restarted = createApp();
  const next = restarted.listen(0, '127.0.0.1');
  await new Promise((r) => next.once('listening', r));
  t.after(async () => {
    next.close();
    await restarted.locals.close();
  });
  const endpoint = 'http://127.0.0.1:' + next.address().port + '/api/auth/';
  const response = await fetch(endpoint + 'me', { headers: { cookie: other.cookie } });
  assert.equal((await response.json()).authenticated, true);
  assert.equal(
    (
      await fetch(endpoint + 'login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(bad),
      })
    ).status,
    429,
  );
  await settlementScenario('http://127.0.0.1:' + next.address().port + '/api', branch.id, {
    email: invitation.email,
    password: accept.password,
  });
});
