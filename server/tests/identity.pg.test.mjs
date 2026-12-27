import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/http/app.ts';
import { settlementScenario } from './settlement-scenario.ts';

test('PostgreSQL identity, tenant roles, revocation and restart', async (t) => {
  const url = new URL(process.env.RIBOYO_TEST_DATABASE_URL);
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
    assert.equal(
      res.status,
      status,
      path.replace(/tables\/[^/]+/, 'tables/[redacted]') + ' ' + res.status + ' ' + (data.error?.code ?? ''),
    );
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
  await api('/owner/menu/menus', { name: 'Carta', published: true }, owner.cookie, 201);
  const { category } = await api('/owner/menu/categories', { name: 'Carta' }, owner.cookie, 201);
  const locales = ['es', 'en', 'fr', 'ht', 'pt', 'it'];
  const translations = Object.fromEntries(
    locales.map((code) => [code, { name: 'Plato ' + code, description: 'Texto ' + code }]),
  );
  const { product } = await api(
    '/owner/menu/products',
    {
      name: 'Plato',
      description: 'Descripción',
      price: 7500,
      published: true,
      categoryId: category.id,
      allergens: ['Leche'],
      translations,
      imageUrl: '/mesa-riboyo.png',
      modifiers: [{ name: 'Salsa', min: 0, max: 1, options: [{ name: 'Ají', price: 200 }] }],
    },
    owner.cookie,
    201,
  );
  const menu = '/public/tables/' + table.qrToken + '/menu';
  const published = (await api(menu)).products[0];
  assert.deepEqual(published.translations, translations);
  assert.deepEqual(published.allergens, ['leche']);
  assert.equal(published.imageUrl, product.imageUrl);
  assert.deepEqual(published.modifiers, product.modifiers);
  await api('/owner/menu/categories/' + category.id, undefined, owner.cookie, 409, 'DELETE');
  await api('/owner/tables/sectors', { name: 'SALA' }, owner.cookie, 409);
  await api('/owner/tables/' + table.id + '/visits', {}, owner.cookie, 409);
  await api('/owner/tables/sectors/' + sector.id, { name: 'Terraza' }, owner.cookie, 200, 'PATCH');
  await api('/owner/tables/' + table.id, { capacity: 6 }, owner.cookie, 200, 'PATCH');
  const persistedTables = await api('/owner/tables', undefined, owner.cookie);
  assert.equal(persistedTables.sectors[0].name, 'Terraza');
  assert.equal(persistedTables.tables[0].capacity, 6);
  await api('/owner/menu/categories/' + category.id, { visible: false }, owner.cookie, 200, 'PATCH');
  assert.equal((await api(menu)).products.length, 0);
  await api('/owner/menu/categories/' + category.id, { visible: true }, owner.cookie, 200, 'PATCH');
  await api('/owner/menu/products/' + product.id, { available: false }, owner.cookie, 200, 'PATCH');
  assert.equal((await api(menu)).products.length, 0);
  await api('/owner/menu/products/' + product.id, { available: true }, owner.cookie, 200, 'PATCH');
  await api('/owner/menu/products/' + product.id, { price: 1 }, other.cookie, 404, 'PATCH');
  assert.equal((await api('/owner/menu?branchId=' + second.id, undefined, owner.cookie)).products.length, 0);
  const rotated = (await api('/owner/tables/' + table.id + '/qr/revoke', {}, owner.cookie)).table;
  await api(menu, undefined, '', 404);
  await api('/public/tables/' + rotated.qrToken + '/menu');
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
  const control = await api('/auth/login', credentials);
  const changeBranch = (status) =>
    api('/owner/branches/' + branch.id, { status }, control.cookie, 200, 'PATCH');
  await changeBranch('inactive');
  await api('/public/tables/' + rotated.qrToken + '/menu', undefined, '', 404);
  assert.equal(await me(waiter.cookie), false);
  await changeBranch('active');
  assert.equal(await me(waiter.cookie), false, 'revoked branch session must stay revoked');
  const restored = await loginStaff();
  await api('/waiter/' + branch.id + '/dashboard', undefined, restored.cookie);
  await api(path + '/status', { status: 'disabled' }, control.cookie, 200, 'PATCH');
  assert.equal(await me(restored.cookie), false);
  await api(path + '/status', { status: 'active' }, control.cookie, 200, 'PATCH');
  // Company suspension is covered by the Super Admin unit suite. This
  // PostgreSQL integration owns only its temporary company and must not depend
  // on a demo Super Admin account or credentials from another environment.
  assert.equal(await me(owner.cookie), false, 'reactivation never restores revoked sessions');
  assert(await me(other.cookie), 'an unrelated test company remains isolated and active');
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
  await settlementScenario(
    'http://127.0.0.1:' + next.address().port + '/api',
    branch.id,
    {
      email: invitation.email,
      password: accept.password,
    },
    { qr: rotated.qrToken, table: table.id, product: product.id },
  );
});
