import test from 'node:test';
import { settlementScenario } from './settlement-scenario.ts';
import { createApp } from '../src/http/app.ts';
import { once } from 'node:events';

test('M10 • two diners, private history, concurrent requests, payments and closure', async (t) => {
  process.env.NODE_ENV = 'development';
  process.env.RIBOYO_DEMO_DATA = '1';
  const {seedData} = await import('../src/fixtures/seed.js');
  const assignments = seedData.roleAssignments;
  const waiter = assignments.find(r=>r.id==='role_demo_waiter')!;
  assignments.push({...waiter,id:'test_m10_kitchen',role:'kitchen'});
  const app = createApp({testMemory:true});
  assignments.pop();
  const server = app.listen(0,'127.0.0.1');
  t.after(() => {
    server.close();
  });
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw Error();
  const url = 'http://127.0.0.1:' + address.port + '/api';
  await settlementScenario(url, 'branch_001', {
    email: 'mesero.demo@riboyo.local',
    password: 'Riboyo-Garzon-2026!',
  });
});
