import { Router, type Request } from 'express';
import { WaiterService } from '../application/waiter.service.ts';
import { TableManagementService } from '../application/table-management.service.ts';
import { readCookie, SESSION_COOKIE } from './cookies.ts';
export function createWaiterRouter(service:WaiterService,tables:TableManagementService){
 const r=Router(),token=(q:Request)=>readCookie(q,SESSION_COOKIE);
 const station=(q:Request):'kitchen'|'bar'=>{if(q.params.station!=='kitchen'&&q.params.station!=='bar')throw new Error('Invalid station');return q.params.station;};
 r.get('/waiter/:branchId/dashboard',(q,s)=>s.json(service.dashboard(token(q),q.params.branchId)));
 r.post('/waiter/:branchId/orders',(q,s)=>s.status(201).json(service.create(token(q),q.params.branchId,q.body,'waiter')));
 r.post('/waiter/:branchId/orders/:id/decision',(q,s)=>s.json(service.decide(token(q),q.params.branchId,q.params.id,q.body?.decision)));
 r.post('/waiter/:branchId/orders/:id/deliver',(q,s)=>s.json(service.ready(token(q),q.params.branchId,q.params.id)));
 r.post('/waiter/:branchId/tables/:id/transfer',(q,s)=>s.json(service.transfer(token(q),q.params.branchId,q.params.id,q.body?.toUserId)));
 r.get('/station/:station/:branchId/dashboard',(q,s)=>s.json(service.stationDashboard(token(q),q.params.branchId,station(q))));
 r.post('/station/:station/:branchId/orders/:id/transition',(q,s)=>s.json(service.stationTransition(token(q),q.params.branchId,q.params.id,station(q),q.body?.action)));
 r.post('/waiter/:branchId/orders/:id/serve-lines',(q,s)=>s.json(service.serveLines(token(q),q.params.branchId,q.params.id,q.body?.lineIndexes)));
 r.get('/public/tables/:qr/orders',(q,s)=>s.json(service.guestOrders(q.params.qr,readCookie(q,'rb_guest'),tables)));
 r.post('/public/tables/:qr/orders',(q,s)=>s.status(201).json(service.createGuest(q.params.qr,readCookie(q,'rb_guest'),q.body,tables)));
 r.post('/waiter/:branchId/tables/:id/bill',(q,s)=>s.json(service.bill(token(q),q.params.branchId,q.params.id,q.body)));
 r.get('/public/tables/:qr/bill',(q,s)=>s.json(service.guestBill(q.params.qr,readCookie(q,'rb_guest'),tables)));
 r.post('/public/tables/:qr/bill',(q,s)=>s.json(service.guestBill(q.params.qr,readCookie(q,'rb_guest'),tables,q.body??{})));
 return r;
}
