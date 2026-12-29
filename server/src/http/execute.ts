import type { Request } from 'express';
import type { PostgresIdentity } from '../repositories/postgres-identity.ts';
import { readCookie, RECOVERY_COOKIE } from './cookies.ts';
import { authorize, requestScope } from './endpoint-policy.ts';

export async function execute<T>(req: Request, operation: string, work: () => T | Promise<T>): Promise<T> {
  const locals = req.app.locals;
  const scope = requestScope(req, operation);
  const checked = () => {
    authorize(locals.auth, req, scope);
    return work();
  };
  if (locals.testMemory === true) return await checked();
  const repository: PostgresIdentity = locals.identity;
  const email = req.body?.email;
  const invitation = req.body?.token;
  const qr = req.params['qr'];
  return repository.run(
    {
      operation,
      ip: req.ip ?? 'unknown',
      targetCompany: typeof req.params['companyId'] === 'string' ? req.params['companyId'] : undefined,
      session: scope.session,
      recovery: readCookie(req, RECOVERY_COOKIE),
      email: typeof email === 'string' ? email.trim().toLowerCase() : undefined,
      invitation: typeof invitation === 'string' ? invitation.trim() : undefined,
      qr: typeof qr === 'string' ? qr : undefined,
      dinerSession: typeof qr === 'string' ? readCookie(req, 'rb_guest') : undefined,
      operational: req.res?.locals.operational === true,
      branch: scope.branch,
    },
    checked,
  );
}
