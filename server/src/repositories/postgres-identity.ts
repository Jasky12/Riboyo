import { issuerForEnvironment } from '../db/issuer.ts';
import type { PostgresOperationalRepository } from './postgres-operational.ts';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { drizzle } from 'drizzle-orm/node-postgres';
import { sql } from 'drizzle-orm';
import type { Pool, PoolClient } from 'pg';
import { AppError } from '../domain/errors.ts';
import type { IdentityRows } from './identity.repository.ts';
import { setTenantContext } from '../db/tenant-context.ts';

export interface Access {
  operation: string;
  session?: string;
  recovery?: string;
  email?: string;
  invitation?: string;
  ip: string;
  qr?: string;
  dinerSession?: string;
  operational?: boolean;
  branch?: unknown;
  guest?: { companyId: string; branchId: string; assignedUserId?: string | null };
  targetCompany?: string;
}
const hash = (s = '') => createHash('sha256').update(s).digest('hex');
const SESSION_IDLE_MS = 4 * 60 * 60 * 1000;
const tables = {
  companies: 'companies',
  branches: 'branches',
  users: 'users',
  roleAssignments: 'role_assignments',
  recoveryChallenges: 'recovery_challenges',
  invitations: 'invitations',
  sessions: 'auth_sessions',
  auditEvents: 'audit_events',
} as const;
type Key = keyof IdentityRows;
const keys = Object.keys(tables) as Key[];
const aliases: Record<string, string> = {
  preferredLocale: 'locale',
  currency: 'currency_code',
  activeBranchId: 'branch_id',
};
const column = (k: string) => aliases[k] ?? k.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase());
const field = (table: Key, k: string) =>
  k === 'locale'
    ? 'preferredLocale'
    : k === 'currency_code'
      ? 'currency'
      : table === 'sessions' && k === 'branch_id'
        ? 'activeBranchId'
        : k.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
type Principal = { uid: string | null; cid: string | null; bid: string | null; roles: string[] };

async function resolve(c: PoolClient, a: Access): Promise<Principal> {
  const { operation: op } = a;
  const [kind, proof] =
    op === 'registerOwner' || a.guest
      ? ['none', '']
      : op === 'login' || op === 'requestRecovery'
        ? ['email', a.email ?? '']
        : op === 'confirmRecovery'
          ? ['recovery', hash(a.recovery?.split('.')[1])]
          : op === 'acceptInvitation'
            ? ['invite', hash(a.invitation)]
            : ['session', hash(a.session)];
  const lookup = async () =>
    (await c.query<Principal>('select * from riboyo_identity($1,$2)', [kind, proof])).rows[0];
  let p: Principal | undefined = await lookup();
  if (p?.uid && kind === 'session' && a.session) {
    await context(c, p, proof, p.bid);
    const session = (await c.query<{ last_seen_at: string }>(
      'select last_seen_at from auth_sessions where token_hash=$1 and revoked_at is null',
      [proof],
    )).rows[0];
    if (!session || Date.parse(session.last_seen_at) + SESSION_IDLE_MS <= Date.now()) p = undefined;
  }
  // Serialize writes for this company, then revalidate after any concurrent revocation.
  const lock =
    p?.cid ??
    (p?.roles.includes('super_admin') && a.operation === 'setCompanyStatus' ? a.targetCompany : undefined) ??
    p?.uid ??
    a.guest?.companyId;
  if (lock) {
    await c.query('select pg_advisory_xact_lock(hashtextextended($1,0))', [lock]);
    p = await lookup();
  }
  return p ?? { uid: null, cid: a.guest?.companyId ?? null, bid: a.guest?.branchId ?? null, roles: [] };
}

async function context(c: PoolClient, p: Principal, session: string, branch: string | null, guest = '') {
  await setTenantContext(c, { ...p, session, bid: branch, guest });
}

async function load(c: PoolClient, p: Principal, a: Access): Promise<IdentityRows> {
  const rows: IdentityRows = {
    companies: [],
    branches: [],
    users: [],
    roleAssignments: [],
    sessions: [],
    recoveryChallenges: [],
    invitations: [],
    auditEvents: [],
  };
  if (!p.uid && !p.cid) return rows;
  const op = a.operation;
  const admin = p.roles.includes('super_admin') && !!a.session && !['login', 'requestRecovery'].includes(op);
  const directory = [
    'dashboard',
    'listUsers',
    'getUser',
    'setStaffStatus',
    'setStaffAssignments',
    'assignRole',
    'revokeRole',
    'adminOverview',
    'listAdminCompanies',
    'setCompanyStatus',
    'transfer',
    'stationDashboard',
    'createInvitation',
    'updateTable',
    'remove',
    'revokeQr',
    'startVisit',
    'endVisit',
  ].includes(op);
  async function read<K extends Key>(table: K, query: string, params: unknown[] = []) {
    const result = await c.query(query, params);
    rows[table] = result.rows.map((row) =>
      Object.fromEntries(
        Object.entries(row).map(([k, v]) => [field(table, k), v instanceof Date ? v.toISOString() : v]),
      ),
    ) as unknown as IdentityRows[K];
  }
  if (p.cid || admin) {
    await read('companies', 'select * from companies where $1::boolean or id=$2 order by created_at', [admin,p.cid]);
    await read(
      'branches',
      'select id,company_id,name,slug,city,address,capacity,status,currency_code,time_zone,payment_methods,stations from branches where $1::boolean or company_id=$2 order by created_at,id',
      [admin,p.cid],
    );
  }
  if (a.guest) {
    if (a.guest.assignedUserId) {
      await read('users', 'select id,status,company_id from users where id=$1', [a.guest.assignedUserId]);
      await read('roleAssignments', 'select * from role_assignments where user_id=$1', [
        a.guest.assignedUserId,
      ]);
    }
    return rows;
  }
  if (p.uid) {
    await read(
      'users',
      `select id,email,display_name,company_id,status,locale,email_verified_at,session_version,created_at,
  case when id=$1 and $2 then password_hash else '' end as password_hash from users where id=$1 or ($3 and ($4 or company_id=$5))`,
      [p.uid, ['login', 'changePassword'].includes(op), directory, admin, p.cid],
    );
    await read(
      'roleAssignments',
      'select * from role_assignments where user_id=$1 or ($2 and ($3 or company_id=$4)) order by created_at,id',
      [p.uid, directory, admin, p.cid],
    );
    if (a.session)
      await read(
        'sessions',
        'select id,user_id,token_hash,session_version,branch_id,created_at,last_seen_at,expires_at from auth_sessions where user_id=$1 and token_hash=$2 and revoked_at is null',
        [p.uid, hash(a.session)],
      );
    if (op === 'confirmRecovery')
      await read(
        'recoveryChallenges',
        'select * from recovery_challenges where token_hash=$1 and used_at is null',
        [hash(a.recovery?.split('.')[1])],
      );
    if (['dashboard', 'adminOverview'].includes(op) && (admin || p.roles.includes('owner')))
      await read(
        'auditEvents',
        'select * from (select * from audit_events where $1::boolean or company_id=$2 order by created_at desc limit 10) e order by created_at',
        [admin,p.cid],
      );
  }
  if (op === 'acceptInvitation')
    await read('invitations', 'select * from invitations where token_hash=$1', [hash(a.invitation)]);
  else if (['createInvitation', 'revokeInvitation', 'dashboard'].includes(op))
    await read(
      'invitations',
      'select * from invitations where company_id=$1 and accepted_at is null and revoked_at is null and expires_at>now()',
      [p.cid],
    );
  return rows;
}

// Only changed columns are persisted. Redacted fields must never be written back.
async function flush(c: PoolClient, before: IdentityRows, after: IdentityRows) {
  const db = drizzle(c);
  for (const key of keys) {
    const table = sql.identifier(tables[key]);
    const previous = new Map<string, { id: string }>(before[key].map((row) => [row.id, row] as const));
    const retained = new Set(after[key].map((row) => row.id));
    for (const id of previous.keys())
      if (!retained.has(id)) {
        if (key === 'roleAssignments') await db.execute(sql`delete from role_assignments where id=${id}`);
        else if (key === 'sessions')
          await db.execute(sql`update auth_sessions set revoked_at=now() where id=${id}`);
        else throw new Error('Unsupported identity deletion');
      }
    for (const row of after[key]) {
      const prior = previous.get(row.id);
      const entries = Object.entries(row).filter(
        ([k, v]) => !prior || !isDeepStrictEqual(Reflect.get(prior, k), v),
      );
      if (!entries.length) continue;
      const value = (k: string, v: unknown) =>
        ['stations', 'assignments'].includes(k) ? sql`${JSON.stringify(v)}::jsonb` : sql`${sql.param(v)}`;
      const statement = prior
        ? sql`update ${table} set ${sql.join(
            entries.map(([k, v]) => sql`${sql.identifier(column(k))}=${value(k, v)}`),
            sql`, `,
          )} where id=${row.id}`
        : sql`insert into ${table} (${sql.join(
            entries.map(([k]) => sql.identifier(column(k))),
            sql`, `,
          )}) values (${sql.join(
            entries.map(([k, v]) => value(k, v)),
            sql`, `,
          )})`;
      const result = await db.execute(statement);
      if (result.rowCount !== 1) throw new AppError('CONFLICT', 409, 'Identity changed');
    }
  }
}

async function rate(c: PoolClient, a: Access) {
  const login = a.operation === 'login';
  const publicQr = [
    'publicMenu', 'guest', 'guestOrders', 'createGuest', 'guestCart', 'serviceCall', 'guestBill',
  ].includes(a.operation);
  if (
    !login &&
    !publicQr &&
    !['changePassword', 'registerOwner', 'requestRecovery', 'confirmRecovery', 'acceptInvitation'].includes(a.operation)
  )
    return;
  const key = hash(
    a.ip + '|' +
      (login
        ? (a.email ?? '')
        : publicQr
          ? `${a.operation}|${a.qr ?? ''}|${a.dinerSession ? hash(a.dinerSession) : ''}`
          : a.operation === 'changePassword'
            ? hash(a.session)
            : ''),
  );
  await setTenantContext(c, {rate:key});
  const { rows } = await c.query(
    `insert into rate_limit_buckets as b(scope,key_hash,window_start,hits,max_hits)
 values($1,$2,date_bin('5 minutes',now(),timestamptz '2000-01-01 UTC'),1,$3)
 on conflict(scope,key_hash,window_start) do update set hits=b.hits+1,updated_at=now(),
 blocked_until=case when b.hits+1>=b.max_hits then now()+interval '5 minutes' end
 returning updated_at::text as stamp,hits,max_hits,exists(select from rate_limit_buckets where key_hash=$2 and scope=$1 and blocked_until>now()) as blocked`,
    [a.operation, key, login ? 5 : publicQr ? 90 : 40],
  );
  if (rows[0].blocked || rows[0].hits > rows[0].max_hits)
    throw new AppError('AUTH_RATE_LIMITED', 429, 'Too many attempts. Try again later');
  return { key, stamp: rows[0].stamp as string };
}

export class PostgresIdentity {
  private readonly scope = new AsyncLocalStorage<IdentityRows>();
  operational?: PostgresOperationalRepository;
  private readonly pool: Pool;
  constructor(pool: Pool) {
    this.pool = pool;
  }
  current = () => {
    const rows = this.scope.getStore();
    if (!rows) throw new Error('Identity transaction required');
    return rows;
  };
  async run<T>(a: Access, work: () => T | Promise<T>): Promise<T> {
    if (!['registerOwner', 'login', 'changePassword', 'confirmRecovery', 'acceptInvitation'].includes(a.operation))
      return this.transaction(a, work);

    // Reserve rate capacity before crypto. The read transaction releases both
    // the tenant lock and the pool client before any password work starts.
    const { snapshot, ticket } = await this.transaction(a, ticket => ({
      snapshot: structuredClone(this.current()), ticket,
    }), 'read');
    const pending = structuredClone(snapshot);
    const result = await this.scope.run(pending, work);

    return this.transaction(a, () => {
      const fresh = this.current();
      // A concurrent touch alone is harmless. All other changes (including
      // consumed proofs, role changes and credential versions) invalidate this result.
      for (const session of snapshot.sessions) {
        const current = fresh.sessions.find(s => s.id === session.id);
        if (!current) continue;
        session.lastSeenAt = current.lastSeenAt;
        const retained = pending.sessions.find(s => s.id === session.id);
        if (retained && Date.parse(retained.lastSeenAt) < Date.parse(current.lastSeenAt))
          retained.lastSeenAt = current.lastSeenAt;
      }
      if (!isDeepStrictEqual(snapshot, fresh))
        throw new AppError('CONFLICT', 409, 'Identity changed during authentication');
      Object.assign(fresh, pending);
      return result;
    }, 'write', ticket);
  }

  private async transaction<T>(
    a: Access, work: (ticket?: Awaited<ReturnType<typeof rate>>) => T | Promise<T>,
    phase?: 'read' | 'write', ticket?: Awaited<ReturnType<typeof rate>>,
  ): Promise<T> {
    const c = await this.pool.connect();
    let committed = false;
    let discard = false;
    try {
      await c.query('BEGIN');
      await c.query("SET LOCAL statement_timeout='10s'");
      const access = await c.query(
        "select rolsuper or rolbypassrls or not pg_has_role('riboyo_app','USAGE') or pg_has_role((select relowner from pg_class where oid='public.users'::regclass), 'USAGE') as invalid from pg_roles where rolname=current_user",
      );
      if (access.rows[0].invalid)
        throw new AppError('DATABASE_ROLE_INVALID', 503, 'Application role required');
      const limitKey = phase === 'write' ? undefined : await rate(c, a);
      if (!limitKey) await setTenantContext(c, {});
      if (a.qr !== undefined) {
        a.guest = (await c.query('select * from riboyo_qr_scope($1)', [a.qr])).rows[0];
        if (!a.guest) throw new AppError('RESOURCE_NOT_FOUND', 404, 'Unavailable');
      }
      const p = await resolve(c, a);
      if (p.uid && ['adminOverview','listAdminCompanies','setCompanyStatus'].includes(a.operation)
          && (p.cid || !p.roles.includes('super_admin'))) {
        throw new AppError('AUTH_FORBIDDEN', 403, 'Super Admin access is required');
      }
      if (p.uid && !p.cid && ['login', 'changePassword'].includes(a.operation)) {
        const issuer = issuerForEnvironment();
        if (!issuer || issuer.length < 32)
          throw new AppError('DATABASE_UNAVAILABLE', 503, 'Global session issuer is not configured');
        await c.query("select set_config('app.issuer',$1,true)", [issuer]);
      }
      const proof =
        ['login', 'registerOwner', 'acceptInvitation', 'requestRecovery', 'confirmRecovery'].includes(
          a.operation,
        ) || a.guest
          ? ''
          : hash(a.session);
      // The identity directory spans authorized branches. Operational scope is restored below.
      await context(c, p, proof, a.guest ? p.bid : null);
      const rows = await load(c, p, a);
      if (a.operation.startsWith('technical') && !rows.companies.length)
        throw new AppError('AUTH_UNAUTHENTICATED', 401, 'Authentication is required');
      const before = structuredClone(rows);
      await context(c, p, proof, p.bid);
      let result: T;
      try {
        const invoke = () => this.scope.run(rows, work, limitKey);
        if (a.operational && p.cid) {
          if (!this.operational)
            throw new AppError('DATABASE_UNAVAILABLE', 503, 'Operational repository required');
          const requested = a.guest ? p.bid : a.branch || p.bid;
          const branch = rows.branches.find((b) => b.id === requested && b.companyId === p.cid);
          if (
            !branch ||
            branch.status !== 'active' ||
            (!a.guest &&
              !rows.roleAssignments.some(
                (r) => r.userId === p.uid && (r.role === 'owner' || r.branchId === branch.id),
              ))
          )
            throw new AppError('AUTH_FORBIDDEN', 403, 'Branch access denied');
          const roles = rows.roleAssignments.filter(r => r.userId === p.uid && r.companyId === p.cid &&
            (r.role === 'owner' || r.branchId === branch.id)).map(r => r.role);
          await context(c, { ...p, roles: a.guest ? [] : roles }, proof, branch.id,
            a.guest && a.dinerSession ? hash(a.dinerSession) : '');
          result = await this.operational.run(c, invoke);
        } else result = await invoke();
      } catch (e) {
        if (limitKey && e instanceof AppError) {
          await c.query('COMMIT');
          committed = true;
        }
        throw e;
      }
      if (phase === 'read') {
        await c.query('COMMIT');
        return result;
      }
      if (a.operation === 'registerOwner') p.cid = rows.companies[0].id;
      await context(c, p, proof, null);
      await flush(c, before, rows);
      if (ticket && a.operation === 'login') {
        // Do not clear failures reserved after this attempt.
        const { key, stamp } = ticket;
        await setTenantContext(c, {rate:key});
        await c.query(
          "update rate_limit_buckets set hits=0,blocked_until=null where scope='login' and key_hash=$1 and updated_at=$2::timestamptz",
          [key, stamp],
        );
      }
      await c.query('COMMIT');
      return result;
    } catch (error) {
      if (!committed) {
        try {
          await c.query('ROLLBACK');
        } catch {
          discard = true;
          throw new AppError('DATABASE_UNAVAILABLE', 503, 'Transaction cleanup failed');
        }
      }
      if (error instanceof AppError) throw error;
      const cause = error instanceof Error ? (error.cause ?? error) : error;
      const code = (cause as { code?: string })?.code;
      if (code === '23503') throw new AppError('CONFLICT', 409, 'Resource is in use');
      if (code === '23505') {
        throw new AppError(
          a.operation === 'registerOwner' ? 'ACCOUNT_ALREADY_EXISTS' : 'CONFLICT',
          409,
          'Account or resource already exists',
        );
      }
      console.error('Identity transaction failed', a.operation, code);
      throw new AppError('DATABASE_UNAVAILABLE', 503, 'Identity service unavailable');
    } finally {
      try {
        if (!discard) await c.query('DISCARD ALL');
      } catch {
        discard = true;
      }
      c.release(discard);
    }
  }
}
