import type { Request } from 'express';
import type { PostgresIdentity } from '../repositories/postgres-identity.ts';
import { readCookie, SESSION_COOKIE, RECOVERY_COOKIE } from './cookies.ts';

export async function execute<T>(req: Request, operation: string, work: () => T | Promise<T>): Promise<T> {
  const locals = req.app.locals;
  if (locals.testMemory === true) return await work();
  const repository: PostgresIdentity = locals.identity;
  const email = req.body?.email;
  const invitation = req.body?.token;
  const qr = req.params['qr'];
  return repository.run(
    {
      operation,
      ip: req.ip ?? 'unknown',
      targetCompany: typeof req.params['companyId'] === 'string' ? req.params['companyId'] : undefined,
      session: readCookie(req, SESSION_COOKIE),
      recovery: readCookie(req, RECOVERY_COOKIE),
      email: typeof email === 'string' ? email.trim().toLowerCase() : undefined,
      invitation: typeof invitation === 'string' ? invitation.trim() : undefined,
      qr: typeof qr === 'string' ? qr : undefined,
      operational: req.res?.locals.operational === true,
      branch: req.params['branchId'] ?? req.query['branchId'] ?? req.body?.branchId,
    },
    work,
  );
}
