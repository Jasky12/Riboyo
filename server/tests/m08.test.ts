process.env.NODE_ENV='test';
import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStore } from '../src/store/memory-store.ts';
import { AuthService } from '../src/application/auth.service.ts';
import { WaiterService } from '../src/application/waiter.service.ts';
import { hashPassword } from '../src/security/password.ts';
import { seedData } from '../src/fixtures/seed.js';
function setup(){
 const store=new MemoryStore(seedData as import('../src/domain/models.ts').SeedData),auth=new AuthService(store),service=new WaiterService(auth,store);
 async function user(email:string,companyId='company_001',branchId='branch_001'){
  const u=store.createUser({email,displayName:email,companyId,status:'active',preferredLocale:'es',emailVerifiedAt:new Date().toISOString(),passwordHash:await hashPassword('Waiter-Valid!123')});
  store.createRoleAssignment({userId:u.id,companyId,branchId,role:'waiter',actions:['read']});
  return {id:u.id,token:(await auth.login({email,password:'Waiter-Valid!123'})).sessionToken};
 }
 return {store,service,user};
}
test('M08 approval assigns table and rejects a second decision',async ()=>{
 const x=setup(),a=await x.user('waiter-a@example.test');
 const order=x.store.getOrder('order_demo_001')!;
 assert.equal(order.status,'PENDING_CONFIRMATION');
 const approved=x.service.decide(a.token,'branch_001',order.id,'approve');
 assert.equal(approved.status,'CONFIRMED');
 assert.equal(x.store.getTable(order.tableId)?.assignedUserId,a.id);
 assert.throws(()=>x.service.decide(a.token,'branch_001',order.id,'approve'),{code:'CONFLICT'});
});
test('M08 rejects cross company access, second waiter and unconfirmed kitchen routing',async ()=>{
 const x=setup(),a=await x.user('waiter-a2@example.test'),b=await x.user('waiter-b2@example.test');
 const pending=x.store.getOrder('order_demo_002')!;
 assert.equal(pending.status,'PENDING_CONFIRMATION');
 assert.throws(()=>x.service.dashboard(a.token,'branch_003'),{code:'AUTH_FORBIDDEN'});
 x.service.decide(a.token,'branch_001',pending.id,'approve');
 const next=x.store.createOrder({...pending,status:'PENDING_CONFIRMATION',waiterId:null} as never);
 assert.throws(()=>x.service.decide(b.token,'branch_001',next.id,'approve'),{code:'AUTH_FORBIDDEN'});
 assert.equal(x.service.decide(a.token,'branch_001',next.id,'reject').status,'REJECTED');
});
test('M09 mixed order, partial delivery and station isolation',async ()=>{
 const {store,service,user}=setup(), w=await user('mixed@example.com'), b='branch_001', id='order_demo_007';
 assert.throws(()=>service.stationDashboard(w.token,b,'kitchen'),{code:'AUTH_FORBIDDEN'});
 for(const role of ['kitchen','bar'] as const) store.createRoleAssignment({userId:w.id,companyId:'company_001',branchId:b,role,actions:['read']});
 store.updateOrder(id,{waiterId:w.id});
 const step=(s:'kitchen'|'bar',a:'start'|'ready')=>service.stationTransition(w.token,b,id,s,a);
 assert.throws(()=>step('bar','ready'));
 assert.throws(()=>service.stationDashboard(w.token,'branch_002','kitchen'));
 assert.throws(()=>service.stationTransition(w.token,b,'order_demo_001','kitchen','start'));
 step('bar','start');step('bar','ready');
 assert.throws(()=>service.serveLines(w.token,b,id,[0]));
 service.serveLines(w.token,b,id,[1]);
 assert.throws(()=>service.serveLines(w.token,b,id,[1]));
 assert.ok(!service.stationDashboard(w.token,b,'bar').orders.some(o=>o.id===id));
 step('kitchen','start');step('kitchen','ready');
 service.ready(w.token,b,id);
 assert.equal(store.getOrder(id)?.status,'DELIVERED');
});
