import assert from 'node:assert/strict';
import { randomBytes, scryptSync } from 'node:crypto';
import test from 'node:test';
import type { AddressInfo } from 'node:net';
import { AuthService } from '../src/application/auth.service.ts';
import { createApp } from '../src/http/app.ts';
import { setHttpOnlyCookie } from '../src/http/cookies.ts';
import { hashPassword, needsPasswordRehash, verifyPassword } from '../src/security/password.ts';
import { MemoryStore } from '../src/store/memory-store.ts';

function randomText(prefix: string): string {
  return `${prefix}-${randomBytes(8).toString('hex')}`;
}

function randomEmail(prefix: string): string {
  return `${prefix}-${randomBytes(8).toString('hex')}@example.test`;
}

function cookieFrom(response: Response, name = 'riboyo_session'): string {
  const raw = response.headers.get('set-cookie') ?? '';
  const match = raw.split(',').find((item) => item.trim().startsWith(`${name}=`));
  assert.ok(match, `expected ${name} cookie`);
  return match.split(';')[0];
}

async function jsonRequest(baseUrl: string, path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${baseUrl}${path}`, {
    ...init,
    headers: { 'content-type': 'application/json', ...(init.headers ?? {}) },
  });
}

async function startApp(): Promise<{ baseUrl: string; close: () => Promise<void> }> {
  const server = createApp({ testMemory: true }).listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve()))),
  };
}

test('owner registration, session cookies, branch context, profile and tenant isolation work together', async () => {
  const app = await startApp();
  const password = randomText('password');
  const ownerA = { displayName: randomText('Owner A'), email: randomEmail('owner-a'), password, companyName: randomText('Company A'), branchName: randomText('Branch A'), city: 'Santiago' };
  const ownerB = { displayName: randomText('Owner B'), email: randomEmail('owner-b'), password: randomText('password'), companyName: randomText('Company B'), branchName: randomText('Branch B'), city: 'Valparaíso' };

  try {
    const registerA = await jsonRequest(app.baseUrl, '/api/auth/register', { method: 'POST', body: JSON.stringify(ownerA) });
    assert.equal(registerA.status, 201);
    const cookieA = cookieFrom(registerA);
    const profileA = (await registerA.json()).profile;
    assert.equal(profileA.user.email, ownerA.email.toLowerCase());
    assert.deepEqual(profileA.permissions.includes('roles:manage'), true);
    assert.equal(profileA.branches.length, 1);

    const meA = await jsonRequest(app.baseUrl, '/api/auth/me', { headers: { cookie: cookieA } });
    assert.equal((await meA.json()).profile.user.id, profileA.user.id);

    const branchSwitch = await jsonRequest(app.baseUrl, '/api/auth/session/branch', {
      method: 'PATCH',
      headers: { cookie: cookieA },
      body: JSON.stringify({ branchId: profileA.branches[0].id }),
    });
    assert.equal(branchSwitch.status, 200);
    assert.equal((await branchSwitch.json()).profile.activeBranchId, profileA.branches[0].id);

    const foreignBranch = await jsonRequest(app.baseUrl, '/api/auth/session/branch', {
      method: 'PATCH',
      headers: { cookie: cookieA },
      body: JSON.stringify({ branchId: 'branch_001' }),
    });
    assert.equal(foreignBranch.status, 403);

    const registerB = await jsonRequest(app.baseUrl, '/api/auth/register', { method: 'POST', body: JSON.stringify(ownerB) });
    assert.equal(registerB.status, 201);
    const profileB = (await registerB.json()).profile;
    const cookieB = cookieFrom(registerB);

    const usersA = await jsonRequest(app.baseUrl, '/api/auth/users', { headers: { cookie: cookieA } });
    const usersAJson = await usersA.json();
    assert.equal(usersAJson.users.length, 1);
    assert.equal(usersAJson.users[0].id, profileA.user.id);

    const crossTenant = await jsonRequest(app.baseUrl, `/api/auth/users/${profileB.user.id}`, { headers: { cookie: cookieA } });
    assert.equal(crossTenant.status, 404);

    const updateProfile = await jsonRequest(app.baseUrl, '/api/auth/profile', {
      method: 'PATCH',
      headers: { cookie: cookieB },
      body: JSON.stringify({ displayName: ownerB.displayName + ' updated', preferredLocale: 'en' }),
    });
    assert.equal(updateProfile.status, 200);
    assert.equal((await updateProfile.json()).profile.user.preferredLocale, 'en');

    const logout = await jsonRequest(app.baseUrl, '/api/auth/logout', { method: 'POST', headers: { cookie: cookieB } });
    assert.equal(logout.status, 200);
    const afterLogout = await jsonRequest(app.baseUrl, '/api/auth/me', { headers: { cookie: cookieB } });
    assert.equal((await afterLogout.json()).authenticated, false);
  } finally {
    await app.close();
  }
});

function configureSimulation(t: import('node:test').TestContext, mode?: string) {
  const keys = ['NODE_ENV', 'RIBOYO_TEST_SUPER_ADMIN', 'RIBOYO_TEST_ADMIN_EMAIL', 'RIBOYO_TEST_ADMIN_PASSWORD'];
  for (const key of keys) {
    const previous = process.env[key];
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
    delete process.env[key];
  }
  if (mode) process.env['NODE_ENV'] = mode;
}

for (const mode of ['production', 'staging', undefined, 'test', 'development']) {
  test('simulation policy for ' + (mode ?? 'unset environment'), async t => {
    configureSimulation(t, mode);
    const email = randomEmail('qa');
    const password = randomText('admin');
    process.env['RIBOYO_TEST_SUPER_ADMIN'] = '1';
    process.env['RIBOYO_TEST_ADMIN_EMAIL'] = email;
    process.env['RIBOYO_TEST_ADMIN_PASSWORD'] = password;
    const enabled = mode === 'test' || mode === 'development';
    const app = await startApp();
    try {
      const post = (path: string, body: object) => jsonRequest(app.baseUrl, '/api/auth/' + path, {
        method: 'POST', body: JSON.stringify(body),
      });
      const login = await post('login', { email, password });
      assert.equal(login.status, enabled ? 200 : 401);
      if (enabled) {
        const overview = await jsonRequest(app.baseUrl, '/api/admin/overview', { headers: { cookie: cookieFrom(login) } });
        assert.equal(overview.status, 200);
      }
      const owner = randomEmail('owner');
      const registration = await post('register', { email: owner, password, displayName: 'Owner QA',
        companyName: 'Local QA', branchName: 'Central', city: 'Santiago' });
      assert.equal(registration.status, 201);
      const request = await post('recovery/request', { email: owner });
      assert.equal(request.status, enabled ? 200 : 404);
      assert.equal(request.headers.has('set-cookie'), enabled);
      const confirm = await post('recovery/confirm', { newPassword: randomText('new') });
      assert.equal(confirm.status, enabled ? 400 : 404);
      if (!enabled) assert.equal((await post('login', { email: owner, password })).status, 200);
    } finally { await app.close(); }
  });
}

test('test admin has no fallback credentials and requires explicit opt-in', async t => {
  configureSimulation(t, 'development');
  assert.doesNotThrow(() => createApp({ testMemory: true }));
  process.env['RIBOYO_TEST_SUPER_ADMIN'] = '1';
  assert.throws(() => createApp({ testMemory: true }), /Test admin requires/);
  process.env['RIBOYO_TEST_ADMIN_EMAIL'] = randomEmail('qa');
  assert.throws(() => createApp({ testMemory: true }), /Test admin requires/);
  process.env['RIBOYO_TEST_ADMIN_PASSWORD'] = 'short';
  assert.throws(() => createApp({ testMemory: true }));
});

test('production refuses even an outstanding simulated challenge', async t => {
  configureSimulation(t, 'development');
  const service = new AuthService(new MemoryStore());
  const email = randomEmail('owner');
  const owner = await service.registerOwner({ email, password: randomText('password'), displayName: 'QA Owner',
    companyName: 'QA Restaurant', branchName: 'Main', city: 'Santiago' });
  const challenge = service.requestRecovery({ email }).recoveryCookie;
  assert.ok(challenge);
  process.env['NODE_ENV'] = 'production';
  await assert.rejects(() => service.confirmRecovery(challenge, { newPassword: randomText('changed') }), { code: 'RECOVERY_DISABLED' });
  assert.ok(service.getProfile(owner.sessionToken));
});

test('recovery uses a one-use browser-bound challenge and revokes previous sessions', async t => {
  configureSimulation(t, 'test');
  const app = await startApp();
  const oldPassword = randomText('old-password');
  const newPassword = randomText('new-password');
  const owner = { displayName: randomText('Recovery Owner'), email: randomEmail('recovery'), password: oldPassword, companyName: randomText('Recovery Company'), branchName: randomText('Recovery Branch'), city: 'Santiago' };
  try {
    const register = await jsonRequest(app.baseUrl, '/api/auth/register', { method: 'POST', body: JSON.stringify(owner) });
    const oldCookie = cookieFrom(register);
    const request = await jsonRequest(app.baseUrl, '/api/auth/recovery/request', { method: 'POST', body: JSON.stringify({ email: owner.email }) });
    assert.equal(request.status, 200);
    const requestBody = await request.clone().json() as { accepted: boolean; code?: string };
    assert.equal(requestBody.accepted, true);
    assert.equal('code' in requestBody, false);
    const unknownRequest = await jsonRequest(app.baseUrl, '/api/auth/recovery/request', { method: 'POST', body: JSON.stringify({ email: randomEmail('unknown') }) });
    assert.equal(unknownRequest.status, request.status);
    assert.deepEqual(await unknownRequest.json(), requestBody);
    assert.equal(unknownRequest.headers.get('set-cookie'), null);
    const recoveryCookie = cookieFrom(request, 'riboyo_recovery');
    const confirm = await jsonRequest(app.baseUrl, '/api/auth/recovery/confirm', {
      method: 'POST',
      headers: { cookie: recoveryCookie },
      body: JSON.stringify({ newPassword }),
    });
    assert.equal(confirm.status, 200);
    const confirmBody = await confirm.clone().json() as { accepted: boolean; code?: string };
    assert.equal(confirmBody.accepted, true);
    assert.equal('code' in confirmBody, false);

    const revoked = await jsonRequest(app.baseUrl, '/api/auth/me', { headers: { cookie: oldCookie } });
    assert.equal((await revoked.json()).authenticated, false);
    const oldLogin = await jsonRequest(app.baseUrl, '/api/auth/login', { method: 'POST', body: JSON.stringify({ email: owner.email, password: oldPassword }) });
    assert.equal(oldLogin.status, 401);
    const newLogin = await jsonRequest(app.baseUrl, '/api/auth/login', { method: 'POST', body: JSON.stringify({ email: owner.email, password: newPassword }) });
    assert.equal(newLogin.status, 200);

    const reused = await jsonRequest(app.baseUrl, '/api/auth/recovery/confirm', {
      method: 'POST',
      headers: { cookie: recoveryCookie },
      body: JSON.stringify({ newPassword: randomText('unused-password') }),
    });
    assert.equal(reused.status, 400);
    const invalid = await jsonRequest(app.baseUrl, '/api/auth/recovery/confirm', {
      method: 'POST',
      headers: { cookie: 'riboyo_recovery=unknown.invalid-token' },
      body: JSON.stringify({ newPassword: randomText('unused-password') }),
    });
    assert.equal(invalid.status, 400);
  } finally {
    await app.close();
  }
});

test('role authorization denies self-escalation and revokes parallel sessions', async () => {
  const store = new MemoryStore();
  const service = new AuthService(store);
  const ownerPassword = randomText('owner-password');
  const owner = await service.registerOwner({
    displayName: randomText('Owner'),
    email: randomEmail('owner'),
    password: ownerPassword,
    companyName: randomText('Company'),
    branchName: randomText('Branch'),
    city: 'Santiago',
  });
  const employeePassword = randomText('employee-password');
  const employee = store.createUser({
    email: randomEmail('employee'),
    displayName: randomText('Employee'),
    companyId: owner.profile.user.companyId,
    status: 'active',
    preferredLocale: 'es',
    emailVerifiedAt: new Date().toISOString(),
    passwordHash: await hashPassword(employeePassword),
  });

  const secondBranch = store.createBranch({
    companyId: owner.profile.user.companyId as string,
    name: randomText('Second Branch'),
    slug: randomText('second-branch'),
    city: 'Concepción',
  });
  const switched = service.switchBranch(owner.sessionToken, secondBranch.id);
  assert.equal(switched.activeBranchId, secondBranch.id);

  const assignment = service.assignRole(owner.sessionToken, { targetUserId: employee.id, role: 'waiter', branchId: owner.profile.branches[0].id });
  assert.equal(assignment.role, 'waiter');
  const employeeSession = (await service.login({ email: employee.email, password: employeePassword })).sessionToken;
  assert.ok(service.getProfile(employeeSession)?.permissions.includes('branch:read'));
  assert.throws(() => service.assignRole(owner.sessionToken, { targetUserId: owner.profile.user.id, role: 'branch_admin', branchId: owner.profile.branches[0].id }), /own privileges/);
  service.revokeRole(owner.sessionToken, assignment.id);
  const restricted = service.getProfile(employeeSession);
  assert.ok(restricted);
  assert.equal(restricted.permissions.includes('branch:read'), false);
  assert.equal(restricted.activeBranchId, null);
  assert.equal(restricted.branches.length, 0);
  assert.throws(() => service.switchBranch(employeeSession, owner.profile.branches[0].id));

  const secondSession = (await service.login({ email: owner.profile.user.email, password: ownerPassword })).sessionToken;
  const changed = await service.changePassword(owner.sessionToken, { currentPassword: ownerPassword, newPassword: randomText('changed-password') });
  assert.ok(changed.sessionToken);
  assert.equal(service.getProfile(secondSession), null);
});

test('sessions expire after inactivity and production clears cookies securely', async t => {
  configureSimulation(t, 'test');
  const store = new MemoryStore();
  const service = new AuthService(store);
  const owner = await service.registerOwner({ displayName: randomText('Owner'), email: randomEmail('idle'), password: randomText('idle-password'), companyName: randomText('Company'), branchName: randomText('Branch'), city: 'Santiago' });
  // Age the persisted session directly in this isolated unit fixture.
  const sessions = store.listSessionsForCompany(owner.profile.user.companyId as string);
  assert.equal(sessions.length, 1);
  store.updateSession(sessions[0].id, { lastSeenAt: new Date(Date.now() - 241 * 60 * 1000).toISOString() });
  assert.equal(service.getProfile(owner.sessionToken), null);
  process.env['NODE_ENV'] = 'production';
  const headers: string[] = [];
  setHttpOnlyCookie({ append: (_name: string, value: string) => headers.push(value) } as never, 'riboyo_session', 'opaque', 60);
  assert.match(headers[0], /HttpOnly/);
  assert.match(headers[0], /SameSite=Lax/);
  assert.match(headers[0], /Secure/);
});

test('password hashes are versioned, compatible and upgraded after valid login', async () => {
  const salt = randomBytes(16);
  const legacy = ['scrypt', 16384, 8, 1, salt.toString('base64url'), scryptSync('Legacy-password-123!', salt, 64, { N: 16384, r: 8, p: 1, maxmem: 256 * 1024 * 1024 }).toString('base64url')].join('$');
  assert.equal(await verifyPassword('Legacy-password-123!', legacy), true);
  assert.equal(needsPasswordRehash(legacy), true);
  const current = await hashPassword('Current-password-123!');
  assert.match(current, /^scrypt\$v2\$131072\$8\$1\$/);
  assert.equal(needsPasswordRehash(current), false);
  const store = new MemoryStore();
  const auth = new AuthService(store);
  const owner = await auth.registerOwner({ displayName: 'Legacy', email: randomEmail('legacy'), password: 'Legacy-password-123!', companyName: 'Legacy Company', branchName: 'Main', city: 'Santiago' });
  store.updateUser(owner.profile.user.id, { passwordHash: legacy });
  await auth.login({ email: owner.profile.user.email, password: 'Legacy-password-123!' });
  assert.equal(needsPasswordRehash(store.getUserById(owner.profile.user.id)!.passwordHash), false);
});

test('async scrypt bounds admission, expires queued work and returns capacity', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const derive = () => hashPassword(randomText('queue'));
  const active = [derive(), derive()];
  const queued = Array.from({length: 8}, () => assert.rejects(derive(), {status: 429, code: 'AUTH_RATE_LIMITED'}));
  await assert.rejects(derive(), {status: 429});
  t.mock.timers.tick(10_001);
  await Promise.all(queued);
  await Promise.all(active);
  assert.equal(needsPasswordRehash(await derive()), false);
});

test('unsafe requests reject non-private origins', async () => {
  const app = await startApp();
  try {
    const response = await jsonRequest(app.baseUrl, '/api/auth/logout', { method: 'POST', headers: { origin: 'https://attacker.example' } });
    assert.equal(response.status, 403);
  } finally {
    await app.close();
  }
});
