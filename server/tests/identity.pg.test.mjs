import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { setTenantContext } from '../src/db/tenant-context.ts';
import { createApp } from '../src/http/app.ts';
import { createDatabase } from '../src/db/client.ts';
import { settlementScenario } from './settlement-scenario.ts';

test('PostgreSQL identity, tenant roles, revocation and restart', async (t) => {
  const url = new URL(process.env.RIBOYO_TEST_DATABASE_URL);
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/riboyo_test');
  assert.equal(url.username, 'riboyo_test_login');
  assert.equal(process.env.NODE_ENV, 'test');
  const app = createApp();
  const connections = new Set();
  app.locals.pool.on('connect', (client) => connections.add(client.processID));
  app.locals.pool.on('remove', (client) => connections.delete(client.processID));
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
      headers: { cookie, origin: 'http://127.0.0.1', 'content-type': 'application/json' },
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
  const csrfProbe = await fetch(base + '/auth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ displayName: 'CSRF probe', companyName: 'CSRF probe', branchName: 'Main', city: 'Santiago', email: email(), password: randomUUID() }),
  });
  assert.equal(csrfProbe.status, 403);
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
  await api('/owner/menu', undefined, owner.cookie, 403);
  assert.equal(owner.profile.user.preferredLocale, 'ht');
  await api('/auth/session/branch', { branchId: branch.id }, owner.cookie, 200, 'PATCH');
  assert.equal((await api('/owner/menu', undefined, owner.cookie)).branch.id, branch.id);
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
  assert.equal(other.profile.activeBranchId,foreign.id);
  for(const area of ['waiter','station/kitchen','station/bar']){
    await api('/'+area+'/'+branch.id+'/dashboard', undefined, owner.cookie);
    await api('/'+area+'/'+second.id+'/dashboard', undefined, owner.cookie);
    await api('/'+area+'/'+foreign.id+'/dashboard', undefined, owner.cookie,403);
    await api('/'+area+'/'+branch.id+'/dashboard', undefined, staff.cookie,403);
  }
  await api('/owner/branches',{name:'Denied',city:'Santiago'},staff.cookie,403);
  await api('/owner/staff/'+staff.profile.user.id+'/assignments',{assignments},staff.cookie,403,'PATCH');
  await t.test('C04 rejected requests preserve branch, assignments and audit under tenant RLS', async () => {
    const snapshot = async () => {
      const client = await app.locals.pool.connect();
      try {
        await client.query('begin read only');
        await setTenantContext(client,{cid:branch.companyId,bid:branch.id,uid:owner.profile.user.id});
        const branches = (await client.query('select id,name,status from branches where id=$1',[branch.id])).rows;
        const roles = (await client.query('select id,branch_id,role from role_assignments where user_id=$1 order by id',
          [staff.profile.user.id])).rows;
        const events = (await client.query('select id from audit_events where company_id=$1 order by id',[branch.companyId])).rows;
        assert.equal(branches.length, 1);
        assert.ok(roles.length && events.length);
        return { branches, roles, events };
      } finally {
        await client.query('rollback');
        client.release();
      }
    };
    const before = await snapshot();
    const path = '/owner/branches/' + branch.id;
    await api(path, { name: 'Denied' }, '', 401, 'PATCH');
    await api(path, { name: 'Denied' }, staff.cookie, 403, 'PATCH');
    await api(path, { name: 'Denied' }, other.cookie, 404, 'PATCH');
    await api(path, { name: 'Denied', companyId: foreign.companyId }, owner.cookie, 400, 'PATCH');
    await api('/auth/roles', { targetUserId: staff.profile.user.id, role: 'waiter', branchId: branch.id }, staff.cookie, 403);
    assert.deepEqual(await snapshot(), before);
  });
  await t.test('C04 manager can only edit local employee assignments', async () => {
    const hire = async assignments => {
      const { invitation } = await invite(assignments);
      return api('/owner/invitations/accept', { token: invitation.token, displayName: 'C04 QA', password: randomUUID() }, '', 201);
    };
    const manager = await hire([{branchId:branch.id,role:'branch_admin',actions:['read','update']}]);
    const member = await hire([{branchId:branch.id,role:'waiter'},{branchId:second.id,role:'bar'}]);
    const outside = await hire([{branchId:second.id,role:'waiter'}]);
    const path = '/owner/staff/' + member.profile.user.id;
    const patch = { assignments:[{branchId:branch.id,role:'kitchen'}] };
    await api(path+'/status', {status:'disabled'}, manager.cookie, 403, 'PATCH');
    assert.equal(await me(member.cookie), true);
    await api('/owner/staff/'+outside.profile.user.id+'/assignments', patch, manager.cookie, 404, 'PATCH');
    const pending = (await invite([{branchId:branch.id,role:'branch_admin'}])).invitation;
    await api('/owner/invitations/'+pending.id, undefined, manager.cookie, 403, 'DELETE');
    const {staff: edited} = await api(path+'/assignments', patch, manager.cookie, 200, 'PATCH');
    assert.deepEqual(edited.assignments.map(a=>a.branchId),[branch.id]);
    assert.equal(await me(member.cookie), false);
    const state = await api('/owner/dashboard', undefined, owner.cookie);
    assert.ok(state.invitations.some(i=>i.id===pending.id));
    const rolesOf = actor => state.staff.find(s=>s.user.id===actor.profile.user.id).assignments.map(a=>a.role).sort();
    assert.deepEqual(rolesOf(member),['bar','kitchen']);
    assert.deepEqual(rolesOf(outside),['waiter']);
  });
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
  const imageUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const edit = { price: 7600, imageUrl, translations: { ...translations, fr: { name: 'Plat', description: 'Texte' } } };
  await api('/owner/menu/products/' + product.id, edit, owner.cookie, 200, 'PATCH');
  const edited = (await api(menu)).products[0];
  for (const key of Object.keys(edit)) assert.deepEqual(edited[key], edit[key]);
  await api('/owner/menu/products/' + product.id, {price: product.price, imageUrl: product.imageUrl, translations}, owner.cookie, 200, 'PATCH');
  await api('/owner/menu/categories/' + category.id, undefined, owner.cookie, 409, 'DELETE');
  const checkPrivateCarts = async () => {
    const {table: seat}=await api('/owner/tables',{name:'Draft R2',capacity:4,sectorId:sector.id,branchId:branch.id},owner.cookie,201);
    const open='/owner/tables/'+seat.id+'/visits';
    await api(open,{},owner.cookie,201);
    const path='/public/tables/'+seat.qrToken;
    const one=await api(path+'/visit',{name:'One'});
    const two=await api(path+'/visit',{name:'Two'});
    const get=async guest=>api(path+'/cart',undefined,guest.cookie);
    await api(path+'/cart',undefined,'',403);
    const draft=await get(one);
    const lines=[{productId:product.id,quantity:2,optionIds:[product.modifiers[0].options[0].id]}];
    const body={version:draft.version,dinerId:one.dinerId,lines,note:'R2'};
    await api(path+'/cart',body,two.cookie,400,'PUT');
    const saved=await api(path+'/cart',body,one.cookie,200,'PUT');
    assert.deepEqual((await get(two)).lines,[]);
    const observer=await app.locals.pool.connect();
    try {
      await observer.query('begin read only');
      await setTenantContext(observer,{cid:branch.companyId,bid:branch.id});
      const visible=async()=> (await observer.query('select diner_id from cart_drafts')).rows.map(r=>r.diner_id);
      assert.deepEqual(await visible(),[]);
      const guest=createHash('sha256').update(decodeURIComponent(one.cookie.slice(one.cookie.indexOf('=')+1))).digest('hex');
      await setTenantContext(observer,{cid:branch.companyId,bid:branch.id,guest});
      assert.deepEqual(await visible(),[one.dinerId]);
      await setTenantContext(observer,{cid:branch.companyId,bid:second.id,guest});
      assert.deepEqual(await visible(),[]);
      await setTenantContext(observer,{cid:foreign.companyId,bid:foreign.id,guest});
      assert.deepEqual(await visible(),[]);
    } finally {
      await observer.query('rollback');
      observer.release();
    }
    await api(path+'/cart',body,one.cookie,409,'PUT');
    const otherApp=createApp();
    const listener=otherApp.listen(0,'127.0.0.1');
    await new Promise(r=>listener.once('listening',r));
    try {
      const endpoint='http://127.0.0.1:'+listener.address().port+'/api'+path;
      const headers={cookie:one.cookie,origin:'http://127.0.0.1','content-type':'application/json'};
      assert.deepEqual((await (await fetch(endpoint+'/cart',{headers})).json()).lines,lines);
      const submit={cartVersion:saved.version};
      const update=available=>api('/owner/menu/products/'+product.id,{available},owner.cookie,200,'PATCH');
      await update(false);
      await api(path+'/orders',submit,one.cookie,400);
      assert.equal((await get(one)).version,saved.version);
      await update(true);
      const results=await Promise.all([base+path,endpoint].map(url=>fetch(url+'/orders',{method:'POST',headers,body:JSON.stringify(submit)})));
      assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);
      assert.equal((await results.find(r=>r.status===201).json()).total,15400);
      assert.deepEqual((await get(one)).lines,[]);
    } finally {listener.close();await otherApp.locals.close();}
    const {table:closing}=await api('/owner/tables',{name:'Close R2',capacity:2,sectorId:sector.id,branchId:branch.id},owner.cookie,201);
    const visits='/owner/tables/'+closing.id+'/visits';
    const publicPath='/public/tables/'+closing.qrToken;
    await api(visits,{},owner.cookie,201);
    const guest=await api(publicPath+'/visit',{name:'Closing'});
    const before=await api(publicPath+'/cart',undefined,guest.cookie);
    await api(publicPath+'/cart',{...body,dinerId:guest.dinerId,version:before.version},guest.cookie,200,'PUT');
    await api(visits,undefined,owner.cookie,204,'DELETE');
    await api(publicPath+'/cart',undefined,guest.cookie,403);
    await api(visits,{},owner.cookie,201);
    await api(publicPath+'/cart',undefined,guest.cookie,403);
    const nextGuest=await api(publicPath+'/visit',{name:'New'});
    assert.deepEqual((await api(publicPath+'/cart',undefined,nextGuest.cookie)).lines,[]);
  };
  await t.test('duplicate sectors release transaction locks and pool clients', { timeout: 10000 }, async () => {
    const pool = app.locals.pool;
    const observer = createDatabase().pool;
    const probe = setTimeout(async () => {
      try {
        const activity = await observer.query(`
          select a.pid,a.state,a.wait_event,pg_blocking_pids(a.pid) as blockers,
                 l.locktype,l.mode,l.granted
          from pg_stat_activity a left join pg_locks l on l.pid=a.pid
          where a.datname=current_database() and a.usename=current_user
            and a.pid=any($1::int[]) and (not l.granted or l.locktype='advisory'
              or a.state like 'idle in transaction%')`, [[...connections]]);
        console.warn('Sector conflict diagnostics', pool.totalCount, pool.idleCount,
          pool.waitingCount, activity.rows);
      } catch (error) {
        console.warn('Sector diagnostics unavailable', error.code);
      }
    }, 1500);
    try {
      await Promise.all(['SALA', ' sala ', 'Sala'].map((name) =>
        api('/owner/tables/sectors', { name }, owner.cookie, 409)));
    } finally {
      clearTimeout(probe);
      await observer.end();
    }
    assert.equal(pool.waitingCount, 0);
    assert.equal(pool.idleCount, pool.totalCount);
    const snapshot = await api('/owner/tables', undefined, owner.cookie);
    assert.deepEqual(snapshot.sectors.map((s) => s.id), [sector.id]);
    const { rows } = await pool.query(`
      select a.pid, a.state, pg_blocking_pids(a.pid) as blockers,
             count(*) filter (where l.locktype='advisory')::int as advisory
      from pg_stat_activity a left join pg_locks l on l.pid=a.pid
      where a.datname=current_database() and a.usename=current_user
        and a.pid=any($1::int[])
      group by a.pid,a.state`, [[...connections]]);
    assert.ok(rows.length > 0);
    for (const row of rows) {
      assert.deepEqual(row.blockers, []);
      assert.equal(row.advisory, 0);
      assert.ok(!row.state.startsWith('idle in transaction'));
    }
  });
  await api('/owner/tables/' + table.id + '/visits', {}, owner.cookie, 409);
  await api('/owner/tables/sectors/' + sector.id, { name: 'Terraza' }, owner.cookie, 200, 'PATCH');
  await api('/owner/tables/' + table.id, { capacity: 6 }, owner.cookie, 200, 'PATCH');
  const persistedTables = await api('/owner/tables', undefined, owner.cookie);
  assert.equal(persistedTables.sectors[0].name, 'Terraza');
  assert.equal(persistedTables.tables.find(row=>row.id===table.id).capacity, 6);
  await t.test('private carts survive reconnection, validate and convert once',checkPrivateCarts);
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
  await t.test('password work preserves newer concurrent session activity', async () => {
    const identity = app.locals.identity;
    const access = { operation: 'getProfile', ip: 'local', session: session.cookie.split('=')[1] };
    const lastSeen = () => identity.current().sessions[0].lastSeenAt;
    const updated = await identity.run({ ...access, operation: 'changePassword' }, async () => {
      const previous = lastSeen();
      assert.equal(await me(session.cookie), true);
      const current = await identity.run(access, lastSeen);
      assert.ok(Date.parse(current) > Date.parse(previous));
      return current;
    });
    assert.equal(await identity.run(access, lastSeen), updated);
  });
  await t.test('password work releases the pool and rejects stale authorization', async () => {
    const entered = Promise.withResolvers();
    const resume = Promise.withResolvers();
    const identity = app.locals.identity;
    const pending = identity.run({
      operation: 'changePassword', ip: 'local', session: session.cookie.split('=')[1],
    }, async () => {
      entered.resolve();
      await resume.promise;
    });
    await Promise.race([entered.promise, pending]);
    try {
      assert.equal(app.locals.pool.totalCount, app.locals.pool.idleCount);
      await api('/auth/logout', {}, session.cookie);
    } finally {
      resume.resolve();
    }
    await assert.rejects(pending, { status: 409 });
  });
  const beforeRecovery = await api('/auth/login', credentials);
  const recovery = await api('/auth/recovery/request', { email: credentials.email });
  const newPassword = randomUUID();
  await api('/auth/recovery/confirm', { newPassword }, recovery.cookie);
  await api('/auth/recovery/confirm', { newPassword }, recovery.cookie, 400);
  assert.equal(await me(session.cookie), false);
  assert.equal(await me(beforeRecovery.cookie), false);
  const fresh = await api('/auth/login', { ...credentials, password: newPassword });
  const finalPassword = randomUUID();
  const changed = await api(
    '/auth/change-password',
    { currentPassword: newPassword, newPassword: finalPassword },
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
        headers: { origin: 'http://127.0.0.1', 'content-type': 'application/json' },
        body: JSON.stringify(bad),
      })
    ).status,
    429,
  );
  const persistedVisit = await fetch(base + '/public/tables/' + encodeURIComponent(rotated.qrToken) + '/visit', {
    method: 'POST',
    headers: { origin: 'http://127.0.0.1', 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Persistent Guest' }),
  });
  assert.equal(persistedVisit.status, 200);
  const persistedCookie = persistedVisit.headers.getSetCookie().at(-1)?.split(';')[0];
  assert.ok(persistedCookie);
  const secondInstance = await fetch(
    'http://127.0.0.1:' + next.address().port + '/api/public/tables/' + encodeURIComponent(rotated.qrToken) + '/orders',
    { headers: { cookie: persistedCookie } },
  );
  assert.equal(secondInstance.status, 200);
  assert.deepEqual(await secondInstance.json(), []);
  await settlementScenario(
    'http://127.0.0.1:' + next.address().port + '/api',
    branch.id,
    {
      email: credentials.email,
      password: finalPassword,
    },
    { qr: rotated.qrToken, table: table.id, product: product.id },
  );
  const rateOwner = await api('/auth/login', { email: credentials.email, password: finalPassword });
  await api('/auth/session/branch', { branchId: branch.id }, rateOwner.cookie, 200, 'PATCH');
  const rateTable = (await api('/owner/tables', { name: 'QR rate test', capacity: 2, sectorId: sector.id, branchId: branch.id }, rateOwner.cookie, 201)).table;
  await api('/owner/tables/' + rateTable.id + '/visits', {}, rateOwner.cookie, 201);
  const rateMenu = '/public/tables/' + rateTable.qrToken + '/menu';
  for (let attempt = 1; attempt <= 90; attempt++) await api(rateMenu);
  await api(rateMenu, undefined, '', 429);
  const auditClient = await app.locals.pool.connect();
  try {
    await auditClient.query('begin');
    await setTenantContext(auditClient,{cid:branch.companyId,bid:branch.id,uid:owner.profile.user.id});
    const audit = await auditClient.query(
      `select
        (select count(*) from operational_audit where company_id=$1 and branch_id=$2) as audit_count,
        (select count(*) from operational_notifications where company_id=$1 and branch_id=$2) as notification_count,
        (select count(*) from orders o left join dining_visits v on v.id=o.visit_id where o.company_id=$1 and v.id is null) as orphan_orders,
        (select count(*) from payments p left join bills b on b.id=p.bill_id where b.id is null) as orphan_payments,
        (select count(*) from diners d left join dining_visits v on v.id=d.visit_id where v.id is null) as orphan_diners,
        (select count(*) from (select idempotency_key from payments group by idempotency_key having count(*)>1) duplicates) as duplicate_payments`,
      [branch.companyId, branch.id],
    );
    assert.ok(Number(audit.rows[0].audit_count) > 0);
    assert.ok(Number(audit.rows[0].notification_count) > 0);
    assert.equal(Number(audit.rows[0].orphan_orders), 0);
    assert.equal(Number(audit.rows[0].orphan_payments), 0);
    assert.equal(Number(audit.rows[0].orphan_diners), 0);
    assert.equal(Number(audit.rows[0].duplicate_payments), 0);
    await auditClient.query('commit');
  } finally {
    auditClient.release();
  }
});
