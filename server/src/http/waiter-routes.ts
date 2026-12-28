import { execute } from './execute.ts';
import { Router, type Request } from 'express';
import { WaiterService } from '../application/waiter.service.ts';
import { TableManagementService } from '../application/table-management.service.ts';
import { readCookie, SESSION_COOKIE } from './cookies.ts';
import { AppError } from '../domain/errors.ts';
export function createWaiterRouter(service: WaiterService, tables: TableManagementService) {
  const r = Router(),
    token = (q: Request) => readCookie(q, SESSION_COOKIE);
  const station = (q: Request): 'kitchen' | 'bar' => {
    if (q.params.station !== 'kitchen' && q.params.station !== 'bar') throw new Error('Invalid station');
    return q.params.station;
  };
  const operational = (q: Request) => {
    const repository = q.app.locals.operational;
    if (!repository) throw new Error('Operational repository required');
    return repository;
  };
  const staffPrincipal = (q: Request, branchId: string) => {
    const rows = q.app.locals.identity?.current?.();
    const user = rows?.users?.[0];
    const allowed = rows?.roleAssignments?.some((assignment: any) =>
      assignment.userId === user?.id &&
      assignment.branchId === branchId &&
      ['owner', 'waiter', 'kitchen', 'bar'].includes(assignment.role),
    );
    if (!user?.companyId || !allowed) throw new AppError('AUTH_FORBIDDEN', 403, 'Operational access required');
    return user;
  };
  r.get('/waiter/:branchId/dashboard', async (q, s) =>
    s.json(await execute(q, 'dashboard', () => service.dashboard(token(q), q.params.branchId))),
  );
  r.post('/waiter/:branchId/orders', async (q, s) =>
    s
      .status(201)
      .json(await execute(q, 'create', () => service.create(token(q), q.params.branchId, q.body, 'waiter'))),
  );
  r.post('/waiter/:branchId/orders/:id/decision', async (q, s) =>
    s.json(
      await execute(q, 'decide', () =>
        service.decide(token(q), q.params.branchId, q.params.id, q.body?.decision),
      ),
    ),
  );
  r.post('/waiter/:branchId/orders/:id/deliver', async (q, s) =>
    s.json(await execute(q, 'ready', () => service.ready(token(q), q.params.branchId, q.params.id))),
  );
  r.post('/waiter/:branchId/tables/:id/transfer', async (q, s) =>
    s.json(
      await execute(q, 'transfer', () =>
        service.transfer(token(q), q.params.branchId, q.params.id, q.body?.toUserId),
      ),
    ),
  );
  r.get('/station/:station/:branchId/dashboard', async (q, s) =>
    s.json(
      await execute(q, 'stationDashboard', () =>
        service.stationDashboard(token(q), q.params.branchId, station(q)),
      ),
    ),
  );
  r.post('/station/:station/:branchId/orders/:id/transition', async (q, s) =>
    s.json(
      await execute(q, 'stationTransition', () =>
        service.stationTransition(token(q), q.params.branchId, q.params.id, station(q), q.body?.action),
      ),
    ),
  );
  r.post('/waiter/:branchId/orders/:id/serve-lines', async (q, s) =>
    s.json(
      await execute(q, 'serveLines', () =>
        service.serveLines(token(q), q.params.branchId, q.params.id, q.body?.lineIndexes),
      ),
    ),
  );
  r.get('/public/tables/:qr/orders', async (q, s) =>
    s.json(
      await execute(q, 'guestOrders', () =>
        service.guestOrders(q.params.qr, readCookie(q, 'rb_guest'), tables),
      ),
    ),
  );
  for (const method of ['get','put'] as const) {
    r[method]('/public/tables/:qr/cart', async (q:Request,s:import('express').Response) => {
      const qr=String(q.params.qr), session=readCookie(q,'rb_guest');
      const result=await execute(q,'guestCart',async()=>{
        const {scope,change}=await service.cartContext(qr,session,tables,method==='put'?q.body??{}:undefined);
        return operational(q).cart(scope,session,change);
      });
      s.set('Cache-Control','no-store').json(result);
    });
  }
  r.post('/public/tables/:qr/orders', async (q, s) =>
    s
      .status(201)
      .json(
        await execute(q, 'createGuest', async () => {
          const session=readCookie(q,'rb_guest');
          if(q.body?.cartVersion===undefined)return service.createGuest(q.params.qr,session,q.body,tables);
          const {scope}=await service.cartContext(q.params.qr,session,tables);
          const repo=operational(q);
          const draft=await repo.cart(scope,session);
          if(draft.version!==q.body.cartVersion||!draft.lines.length)
            throw new AppError('CONFLICT',409,'Cart changed');
          const order=await service.createGuest(q.params.qr,session,draft,tables);
          const empty=await repo.cart(scope,session,{version:draft.version,lines:[],note:''});
          return {...order,cartVersion:empty.version};
        }),
      ),
  );
  r.post('/public/tables/:qr/calls', async (q, s) =>
    s.status(201).json(await execute(q, 'serviceCall', async () => {
      const context = await tables.serviceCallContext(q.params.qr, readCookie(q, 'rb_guest'));
      return operational(q).createCall({ ...context, kind: typeof q.body?.kind === 'string' ? q.body.kind : 'waiter', payload: q.body?.payload });
    })),
  );
  r.get('/waiter/:branchId/calls', async (q, s) =>
    s.json(await execute(q, 'serviceCalls', async () => {
      const user = staffPrincipal(q, q.params.branchId);
      return { calls: await operational(q).listCalls(user.companyId, q.params.branchId, typeof q.query.status === 'string' ? q.query.status : undefined) };
    })),
  );
  r.patch('/waiter/:branchId/calls/:id/resolve', async (q, s) =>
    s.json(await execute(q, 'resolveCall', async () => {
      const user = staffPrincipal(q, q.params.branchId);
      return operational(q).resolveCall(user.companyId, q.params.branchId, q.params.id);
    })),
  );
  r.get('/waiter/:branchId/notifications', async (q, s) =>
    s.json(await execute(q, 'notifications', async () => {
      const user = staffPrincipal(q, q.params.branchId);
      return { notifications: await operational(q).listNotifications(user.companyId, q.params.branchId, user.id) };
    })),
  );
  r.patch('/waiter/:branchId/notifications/:id/read', async (q, s) =>
    s.json(await execute(q, 'notificationRead', async () => {
      const user = staffPrincipal(q, q.params.branchId);
      return operational(q).markNotification(user.companyId, q.params.branchId, q.params.id);
    })),
  );
  r.post('/waiter/:branchId/tables/:id/bill', async (q, s) =>
    s.json(await execute(q, 'bill', () => service.bill(token(q), q.params.branchId, q.params.id, q.body))),
  );
  r.get('/public/tables/:qr/bill', async (q, s) =>
    s.json(
      await execute(q, 'guestBill', () => service.guestBill(q.params.qr, readCookie(q, 'rb_guest'), tables)),
    ),
  );
  r.post('/public/tables/:qr/bill', async (q, s) =>
    s.json(
      await execute(q, 'guestBill', () =>
        service.guestBill(q.params.qr, readCookie(q, 'rb_guest'), tables, q.body ?? {}),
      ),
    ),
  );
  return r;
}
