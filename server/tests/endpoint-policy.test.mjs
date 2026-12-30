import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { createApp } from '../src/http/app.ts';
import { endpointGate, endpoints, needsSession } from '../src/http/endpoint-policy.ts';
import { execute } from '../src/http/execute.ts';
import { errorHandler } from '../src/http/error-handler.ts';
import { ROLE_CODES } from '../src/domain/auth-models.ts';
import { roleHasPermission } from '../src/domain/permissions.ts';

const email = () => randomUUID() + '@example.test';
const admin = { email: email(), password: randomUUID() };

test('C04 Express inventory and HTTP authorization matrix', async t => {
  // This file runs in its own test process. All principals and resources are ephemeral.
  process.env.NODE_ENV = 'test';
  process.env.RIBOYO_TEST_SUPER_ADMIN = '1';
  process.env.RIBOYO_TEST_ADMIN_EMAIL = admin.email;
  process.env.RIBOYO_TEST_ADMIN_PASSWORD = admin.password;
  const app = createApp({ testMemory: true });
  const routers = app.router.stack.filter(layer => layer.handle.stack);
  const routes = routers.slice(1).flatMap(layer => layer.handle.stack)
    .filter(layer => layer.route)
    .flatMap(({route}) => Object.keys(route.methods).map(method => method + ' ' + route.path));
  const declared = endpoints.map(([method,path]) => method + ' ' + path);
  assert.deepEqual(routes.sort(), declared.sort());
  assert.equal(new Set(routes).size, routes.length);
  // The two app-level product parsers share the same paths as their router handlers.
  for (const {route} of app.router.stack.filter(layer => layer.route)) {
    for (const method of Object.keys(route.methods)) assert.ok(declared.includes(method+' '+route.path.slice(4)));
  }
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.address().port;
  process.env.RIBOYO_ALLOWED_ORIGINS = origin;
  t.after(() => delete process.env.RIBOYO_ALLOWED_ORIGINS);
  // Exercise permitted decisions without committing 100 business operations.
  // The isolated listener uses the same session store, middleware and execution guard.
  const boundary = express();
  boundary.locals.auth = app.locals.auth;
  boundary.locals.testMemory = true;
  boundary.use('/api',endpointGate());
  const handlers = express.Router();
  for (const [method,path,operation,policy] of endpoints) {
    if (needsSession(policy)) handlers[method](path,async (req,res) => {
      await execute(req,operation,()=>res.sendStatus(204));
    });
  }
  boundary.use('/api',handlers);
  boundary.use(errorHandler);
  const listener = boundary.listen(0,'127.0.0.1');
  await once(listener,'listening');
  t.after(()=>listener.close());
  const decisionOrigin = 'http://127.0.0.1:' + listener.address().port;
  const request = async (method, path, cookie = '', data, status = 200, host = origin) => {
    const response = await fetch(host + '/api' + path, { method,
      headers: { origin, cookie, 'content-type':'application/json', 'x-riboyo-technical':'1' },
      body: data === undefined ? undefined : JSON.stringify(data) });
    const json = method !== 'HEAD' && response.headers.get('content-type')?.includes('json') ? await response.json() : {};
    assert.equal(response.status, status, [method,path.split('/')[1],response.status,json.error?.code].join(' '));
    return { ...json, cookie: response.headers.getSetCookie().at(-1)?.split(';')[0] };
  };
  const actors = {};
  actors.super_admin = await request('POST','/auth/login','',admin);
  actors.owner = await request('POST','/auth/register','',{email:email(),password:randomUUID(),
    displayName:'QA',companyName:'C04 QA',branchName:'Centro',city:'Santiago'},201);
  const {cookie,profile} = actors.owner, branch = profile.activeBranchId;
  const hire = async assignments => {
    const {invitation} = await request('POST','/owner/invitations',cookie,{email:email(),assignments},201);
    return request('POST','/owner/invitations/accept','',{
      token:invitation.token,displayName:'QA Staff',password:randomUUID()},201);
  };
  for (const role of ROLE_CODES) {
    if (!actors[role]) actors[role] = await hire([{branchId:branch,role,actions:['read']}]);
  }
  const operational = ['waiter','kitchen','bar'];
  function allowed(role, policy, station) {
    switch (policy) {
      case 'global': return role === 'super_admin';
      case 'technical': case 'owner': case 'staff:create': case 'staff:update':
      case 'create': case 'update': case 'delete': return role === 'owner';
      case 'portal': case 'read': return role === 'owner' || role === 'branch_admin';
      case 'waiter': return role === 'owner' || role === 'waiter';
      case 'station': return role === 'owner' || role === station;
      case 'notifications': return role === 'owner' || operational.includes(role);
      default: return roleHasPermission(role,policy);
    }
  }
  let grants=0, refused=0, anonymous=0;
  for (const [method, path, , policy] of endpoints) {
    const verb = method.toUpperCase();
    const issue = (station, credential, status, host) => request(verb,
      path.replace(':station',station).replace(':branchId',branch).replace(/:\w+/g,'qa'),
      credential,method==='get'?undefined:{},status,host);
    if (!needsSession(policy)) {
      if (policy === 'qr' || policy === 'diner') await issue('', '', 404);
      continue;
    }
    for (const station of policy === 'station' ? ['kitchen','bar'] : ['']) {
      await issue(station,'',401);
      anonymous++;
      for (const role of ROLE_CODES) {
        const actor=actors[role];
        if (allowed(role,policy,station)) {
          await issue(station,actor.cookie,204,decisionOrigin);
          grants++;
        } else {
          await issue(station,actor.cookie,403);
          refused++;
        }
      }
    }
  }
  t.diagnostic(JSON.stringify({ endpoints:routes.length,grants,refused,anonymous }));
  await request('GET','/admin/overview',actors.super_admin.cookie);
  const state=await request('GET','/demo/state',cookie);
  assert.equal(state.company.id,profile.user.companyId);
  assert.deepEqual(state.branches.map(b=>b.id),[branch]);
  await request('GET','/owner/dashboard',actors.branch_admin.cookie);
  const sector = (await request('POST','/owner/tables/sectors',cookie,{branchId:branch,name:'QA Sector'},201)).sector;
  await request('PATCH','/owner/tables/sectors/'+sector.id,cookie,{branchId:branch,name:'QA Updated'});
  await request('GET','/waiter/'+branch+'/dashboard',actors.waiter.cookie);
  for(const station of ['kitchen','bar']) await request('GET','/station/'+station+'/'+branch+'/dashboard',actors[station].cookie);
  await request('HEAD','/owner/dashboard',cookie,undefined,404);
  await request('PUT','/owner/company',cookie,{name:'Denied'},404);
  await request('GET','/station/unknown/'+branch+'/dashboard',cookie,undefined,404);
  await request('GET','/owner/dashboard','riboyo_session=%',undefined,401);
  await request('PATCH','/auth/profile',cookie,{role:'owner'},400);
  await request('GET','/owner/menu?branchId=A&branchId=B',cookie,undefined,400);
  await request('GET','/waiter/'+branch+'/dashboard?branchId=other',cookie,undefined,400);
  const second=(await request('POST','/owner/branches',cookie,{name:'Sur',city:'Santiago'},201)).branch.id;
  const manager=await hire([{branchId:branch,role:'branch_admin',actions:['read','update']}]);
  const across=await hire([{branchId:branch,role:'waiter'},{branchId:second,role:'bar'}]);
  const outside=await hire([{branchId:second,role:'bar'}]);
  const target='/owner/staff/'+across.profile.user.id;
  await request('PATCH',target+'/status',manager.cookie,{status:'disabled'},403);
  await request('PATCH','/owner/staff/'+outside.profile.user.id+'/assignments',manager.cookie,
    {assignments:[{branchId:branch,role:'bar'}]},404);
  const result=await request('PATCH',target+'/assignments',manager.cookie,{assignments:[{branchId:branch,role:'kitchen'}]});
  assert.deepEqual(result.staff.assignments.map(a=>a.branchId),[branch]);
  const after=await request('GET','/owner/dashboard',cookie);
  assert.equal(after.company.name,'C04 QA');
  const person=after.staff.find(item=>item.user.id===across.profile.user.id);
  assert.equal(person.user.status,'active');
  assert.deepEqual(person.assignments.map(a=>a.role).sort(),['bar','kitchen']);
  assert.deepEqual(after.staff.find(item=>item.user.id===outside.profile.user.id).assignments.map(a=>a.branchId),[second]);
});
