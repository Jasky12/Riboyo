import { execute } from './execute.ts';
import { Router, type RequestHandler } from 'express';
import { TableManagementService } from '../application/table-management.service.ts';
import { readCookie, SESSION_COOKIE } from './cookies.ts';

export function createPublicTableRouter(service: TableManagementService) {
  const r = Router(),
    limits = new Map<string, { until: number; count: number }>();
  const publicTable: RequestHandler = async (q, s) => {
    const now = Date.now(),
      ip = q.ip ?? 'local';
    for (const [k, v] of limits) if (v.until <= now) limits.delete(k);
    const limit = limits.get(ip) ?? { until: now + 60000, count: 0 };
    limits.set(ip, limit);
    if (++limit.count > 90) return s.sendStatus(429);
    if (typeof q.params.qr !== 'string') return s.sendStatus(404);
    if (q.route.path === '/public/tables/:qr/menu') {
      return s
        .set('Cache-Control', 'no-store')
        .json(await execute(q, 'publicMenu', () => service.publicMenu(q.params.qr as string)));
    }
    const path = `/api/public/tables/${encodeURIComponent(q.params.qr)}`;
    const { session, ...data } = await execute(q, 'guest', () =>
      service.guestPersistent(q.params.qr as string, readCookie(q, 'rb_guest'), q.method === 'POST', q.body?.name),
    );
    if (session)
      s.cookie('rb_guest', session, {
        path,
        httpOnly: true,
        sameSite: 'strict',
        secure: q.secure,
        maxAge: 1800000,
      });
    return s.set('Cache-Control', 'no-store').json(data);
  };
  r.get('/public/tables/:qr/menu', publicTable);
  r.get('/public/tables/:qr/visit', publicTable);
  r.post('/public/tables/:qr/visit', publicTable);
  return r;
}
export function createTableRouter(service: TableManagementService): Router {
  const r = Router();
  r.patch('/owner/tables/sectors/:id', async (q, s) =>
    s.json(
      await execute(q, 'createSector', () =>
        service.createSector(readCookie(q, SESSION_COOKIE), q.body, q.params.id),
      ),
    ),
  );
  for (const sector of [true, false])
    r.delete(sector ? '/owner/tables/sectors/:id' : '/owner/tables/:id', async (q, s) => {
      await execute(q, 'remove', () => service.remove(readCookie(q, SESSION_COOKIE), q.params.id, sector));
      s.sendStatus(204);
    });
  r.get('/owner/tables', async (q, s) =>
    s.json(
      await execute(q, 'dashboard', () =>
        service.dashboard(
          readCookie(q, SESSION_COOKIE),
          typeof q.query['branchId'] === 'string' ? q.query['branchId'] : undefined,
        ),
      ),
    ),
  );
  r.post('/owner/tables/sectors', async (q, s) =>
    s.status(201).json({
      sector: await execute(q, 'createSector', () =>
        service.createSector(readCookie(q, SESSION_COOKIE), q.body),
      ),
    }),
  );
  r.post('/owner/tables', async (q, s) =>
    s.status(201).json({
      table: await execute(q, 'createTable', () =>
        service.createTable(readCookie(q, SESSION_COOKIE), q.body),
      ),
    }),
  );
  r.patch('/owner/tables/:id', async (q, s) =>
    s.json({
      table: await execute(q, 'updateTable', () =>
        service.updateTable(readCookie(q, SESSION_COOKIE), q.params['id'], q.body),
      ),
    }),
  );
  r.post('/owner/tables/:id/qr/revoke', async (q, s) =>
    s.json({
      table: await execute(q, 'revokeQr', () =>
        service.revokeQr(readCookie(q, SESSION_COOKIE), q.params['id']),
      ),
    }),
  );
  r.post('/owner/tables/:id/visits', async (q, s) =>
    s.status(201).json({
      visit: await execute(q, 'startVisit', () =>
        service.startVisit(readCookie(q, SESSION_COOKIE), q.params['id']),
      ),
    }),
  );
  r.delete('/owner/tables/:id/visits', async (q, s) => {
    await execute(q, 'endVisit', () => service.endVisit(readCookie(q, SESSION_COOKIE), q.params['id']));
    s.status(204).send();
  });
  return r;
}
