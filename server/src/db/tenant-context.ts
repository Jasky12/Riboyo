import { createHash, createHmac } from 'node:crypto';
import type { PoolClient } from 'pg';
import { issuerForEnvironment } from './issuer.ts';

interface Scope {
  uid?: string | null;
  cid?: string | null;
  bid?: string | null;
  roles?: readonly string[];
  session?: string;
  guest?: string;
  rate?: string;
}

// Call only with server-resolved values inside an explicit transaction.
// The database verifies the exact fields, database, backend and transaction.
export async function setTenantContext(c: PoolClient, scope: Scope) {
  const issuer = issuerForEnvironment();
  if (!issuer || issuer.length < 32) throw new Error('Missing scope issuer');
  const { rows: [row] } = await c.query(
    "select current_database() as db, pg_backend_pid() as pid, txid_current()::text as xid",
  );
  const values = [scope.uid ?? '', scope.cid ?? '', scope.bid ?? '', JSON.stringify(scope.roles ?? []),
    scope.session ?? '', scope.guest ?? '', scope.rate ?? ''];
  if (values.some(value => typeof value !== 'string' || value.includes('|'))) throw new Error('Invalid scope');
  const key = createHash('sha256').update(issuer).digest();
  const mac = createHmac('sha256', key)
    .update(['riboyo-v1', row.db, row.pid, row.xid, ...values].join('|')).digest('hex');
  await c.query(`select set_config('app.user_id',$1,true),set_config('app.company_id',$2,true),
    set_config('app.branch_id',$3,true),set_config('app.role_codes',$4,true),
    set_config('app.session_hash',$5,true),set_config('app.guest_hash',$6,true),
    set_config('app.rate_key',$7,true),set_config('app.scope_mac',$8,true)`, [...values, mac]);
}
