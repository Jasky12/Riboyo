import { execute } from './execute.ts';
import { Router, type Request } from 'express';
import { WaiterService } from '../application/waiter.service.ts';
import { TableManagementService } from '../application/table-management.service.ts';
import { readCookie, SESSION_COOKIE } from './cookies.ts';
export function createWaiterRouter(service: WaiterService, tables: TableManagementService) {
  const r = Router(),
    token = (q: Request) => readCookie(q, SESSION_COOKIE);
  const station = (q: Request): 'kitchen' | 'bar' => {
    if (q.params.station !== 'kitchen' && q.params.station !== 'bar') throw new Error('Invalid station');
    return q.params.station;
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
  r.post('/public/tables/:qr/orders', async (q, s) =>
    s
      .status(201)
      .json(
        await execute(q, 'createGuest', () =>
          service.createGuest(q.params.qr, readCookie(q, 'rb_guest'), q.body, tables),
        ),
      ),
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
