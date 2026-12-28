import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { AsyncLocalStorage } from 'node:async_hooks';
import { drizzle } from 'drizzle-orm/node-postgres';
import { sql } from 'drizzle-orm';
import type { PoolClient } from 'pg';
import type { MemoryStore } from '../store/memory-store.ts';
import type { OperationalRepository } from './operational.repository.ts';
import type { SeedData } from '../domain/models.ts';
import { ledger } from '../application/accounts.ts';
import { AppError } from '../domain/errors.ts';

const relations = {
  menus: 'menus',
  categories: 'menu_categories',
  products: 'menu_products',
  sectors: 'sectors',
  tables: 'dining_tables',
  visits: 'dining_visits',
} as const;
type Key = keyof typeof relations;
type Order = NonNullable<SeedData['orders']>[number];
export type Operational = Pick<SeedData, Key> & { orders: Order[] };
const keys = Object.keys(relations) as Key[];
const snake = (key: string) => key.replace(/[A-Z]/g, (x) => '_' + x.toLowerCase());
const camel = (key: string) => key.replace(/_(.)/g, (_, x) => x.toUpperCase());

function encode(key: Key, item: Operational[Key][number]) {
  const row: Record<string, unknown> = Object.fromEntries(
    Object.entries(item).map(([k, v]) => [snake(k), v]),
  );
  if (key === 'products') row.available_days ??= [1, 2, 3, 4, 5, 6, 7];
  if (key === 'sectors')
    row.normalized_name = String(row.name).normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
  if (key === 'tables') {
    row.table_code = row.name;
    delete row.name;
    delete row.active_visit_id;
    row.qr_token_hash = createHash('sha256').update(String(row.qr_token)).digest('hex');
  }
  if (key === 'visits') row.status = row.ended_at ? 'closed' : 'active';
  return row;
}

async function read(c: PoolClient) {
  const db = drizzle(c);
  const data = {} as Operational;
  for (const key of keys) {
    const condition =
      key === 'visits'
        ? sql`AND status='active' AND ended_at IS NULL AND token IS NOT NULL`
        : key === 'tables'
          ? sql`AND qr_token IS NOT NULL`
          : sql.empty();
    const result = await db.execute(sql`SELECT * FROM ${sql.identifier(relations[key])}
      WHERE branch_id=riboyo_branch_context() AND company_id=riboyo_company_context() ${condition}
      ORDER BY ${sql.identifier(key === 'tables' ? 'table_code' : key === 'visits' ? 'started_at' : 'created_at')}, id`);
    Object.assign(data, {
      [key]: result.rows.map((raw) => {
        const row = Object.fromEntries(
          Object.entries(raw).map(([k, v]) => [camel(k), v instanceof Date ? v.toISOString() : v]),
        );
        if (key === 'tables') {
          row.name = row.tableCode;
          delete row.tableCode;
          delete row.qrTokenHash;
        }
        if (key === 'visits') delete row.status;
        delete row.normalizedName;
        return row;
      }),
    });
  }
  for (const table of data.tables)
    table.activeVisitId = data.visits.find((v) => v.tableId === table.id)?.id ?? null;
  const orders = await c.query(`
    SELECT o.*, d.nickname AS diner_nickname
    FROM orders o LEFT JOIN diners d ON d.id=o.diner_id
    WHERE o.branch_id=riboyo_branch_context() AND o.company_id=riboyo_company_context()
    ORDER BY o.created_at,o.id`);
  data.orders = orders.rows.map((row) => ({
    id: row.id,
    companyId: row.company_id,
    branchId: row.branch_id,
    tableId: data.visits.find((v) => v.id === row.visit_id)?.tableId ?? '',
    visitId: row.visit_id,
    dinerId: row.diner_id ?? undefined,
    dinerName: row.diner_name ?? row.diner_nickname ?? undefined,
    status: String(row.status).toUpperCase() as Order['status'],
    source: row.source,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at ?? row.created_at).toISOString(),
    waiterId: row.waiter_id,
    note: row.note ?? '',
    total: Number(row.total_minor),
    lines: row.lines ?? [],
  }));
  return data;
}

async function loadLedgers(c: PoolClient, store: MemoryStore, data: Operational) {
  for (const visit of data.visits) {
    const book = ledger(store, visit.id) as any;
    book.tokens ??= new Map();
    const diners = await c.query('select id,nickname from diners where visit_id=$1', [visit.id]);
    for (const diner of diners.rows) book.names.set(diner.id, diner.nickname);
    const requests = await c.query('select id,diner_id,mode,method,shares from bill_requests where visit_id=$1', [visit.id]);
    const request = requests.rows[0];
    if (request) {
      book.request = { id: request.id, by: request.diner_id, mode: request.mode, method: request.method, shares: request.shares };
    }
    const payments = await c.query('select p.id,p.diner_id,p.amount_minor,p.paid_at,p.idempotency_key from payments p join bills b on b.id=p.bill_id where b.visit_id=$1 order by p.paid_at,p.id', [visit.id]);
    book.payments = payments.rows.map((payment, index) => ({
      id: payment.id,
      idempotencyKey: payment.idempotency_key,
      amount: Number(payment.amount_minor),
      allocations: payment.diner_id ? { [payment.diner_id]: Number(payment.amount_minor) } : {},
      at: new Date(payment.paid_at).toISOString(),
      waiter: '',
      sequence: index,
    }));
    book.sequence = book.payments.length;
  }
}

const dbStatus = (status: string) => status.toLowerCase();

async function persistOrders(c: PoolClient, before: Order[], after: Order[]) {
  const previous = new Map(before.map((x) => [x.id, x] as const));
  for (const order of after) {
    const old = previous.get(order.id);
    if (old && isDeepStrictEqual(old, order)) continue;
    const exists = await c.query('select 1 from orders where id=$1', [order.id]);
    const values = [
      order.id, order.companyId, order.branchId, order.visitId, order.dinerId ?? null,
      dbStatus(order.status), order.total, order.id, order.source, order.waiterId,
      order.dinerName ?? null, order.note, JSON.stringify(order.lines), order.createdAt, order.updatedAt,
    ];
    if (!exists.rowCount) {
      await c.query(`insert into orders
        (id,company_id,branch_id,visit_id,diner_id,status,currency_code,total_minor,idempotency_key,source,waiter_id,diner_name,note,lines,created_at,updated_at)
        values($1,$2,$3,$4,$5,$6,'CLP',$7,$8,$9,$10,$11,$12,$13::jsonb,$14,$15)`, values);
    } else {
      await c.query(`update orders set diner_id=$2,status=$3,total_minor=$4,source=$5,waiter_id=$6,diner_name=$7,note=$8,lines=$9::jsonb,updated_at=$10 where id=$1`, [
        order.id, order.dinerId ?? null, dbStatus(order.status), order.total, order.source,
        order.waiterId, order.dinerName ?? null, order.note, JSON.stringify(order.lines), order.updatedAt,
      ]);
    }
  }
  const ids = new Set(after.map((x) => x.id));
  for (const old of before) if (!ids.has(old.id)) await c.query('delete from orders where id=$1', [old.id]);
}

async function persistLedgers(c: PoolClient, store: MemoryStore, data: Operational) {
  for (const visit of data.visits) {
    const book = store.accounts.get(visit.id) as any;
    if (!book) continue;
    for (const [id, nickname] of book.names as Map<string, string>) {
      if (id === 'table') continue;
      const token = book.tokens.get(id);
      await c.query(`insert into diners(id,visit_id,nickname,token_hash) values($1::uuid,$2::uuid,$3,encode(digest(coalesce($4,$1::text),'sha256'),'hex'))
        on conflict (id) do update set nickname=excluded.nickname`, [id, visit.id, nickname, token ?? null]);
    }
    const total = (data.orders ?? []).filter((o) => o.visitId === visit.id && ['CONFIRMED','PREPARING','READY','DELIVERED','SERVED'].includes(o.status)).reduce((n, o) => n + o.total, 0);
    const paid = (book.payments ?? []).reduce((n: number, p: any) => n + p.amount, 0);
    const status = paid >= total && total > 0 ? 'paid' : paid > 0 ? 'partially_paid' : 'open';
    const bill = await c.query(`insert into bills(visit_id,currency_code,status,total_minor,paid_minor) values($1,'CLP',$2,$3,$4)
      on conflict (visit_id) do update set status=excluded.status,total_minor=excluded.total_minor,paid_minor=excluded.paid_minor returning id`, [visit.id, status, total, paid]);
    const billId = bill.rows[0].id;
    for (const [index, payment] of (book.payments ?? []).entries()) {
      if (payment.id) continue;
      const idempotency = payment.idempotencyKey ?? `visit:${visit.id}:payment:${payment.id ?? index}`;
      const inserted = await c.query(`insert into payments(bill_id,diner_id,amount_minor,method,idempotency_key,paid_at) values($1,$2,$3,'cash',$4,$5)
        on conflict (idempotency_key) do nothing returning id`, [billId, Object.keys(payment.allocations ?? {})[0] ?? null, payment.amount, idempotency, payment.at]);
      if (!inserted.rowCount) {
        const duplicate = new Error('Duplicate payment idempotency key');
        (duplicate as { code?: string }).code = '23505';
        throw duplicate;
      }
    }
    if (book.request) await c.query(`insert into bill_requests(id,visit_id,diner_id,mode,method,shares) values($1,$2,$3,$4,$5,$6)
      on conflict (visit_id) do update set diner_id=excluded.diner_id,mode=excluded.mode,method=excluded.method,shares=excluded.shares`, [book.request.id, visit.id, book.request.by, book.request.mode, book.request.method, JSON.stringify(book.request.shares)]);
    else await c.query('delete from bill_requests where visit_id=$1', [visit.id]);
  }
}

export async function persist(c: PoolClient, before: Operational, data: Operational) {
  for (const key of keys) {
    const relation = relations[key];
    const previous = new Map(before[key].map((x) => [x.id, x] as const));
    for (const item of data[key]) {
      const old = previous.get(item.id);
      if (isDeepStrictEqual(old, item)) continue;
      const row = encode(key, item);
      const fields = Object.keys(row).filter((k) => /^[a-z_]+$/.test(k));
      const columns = fields.join(',');
      const source = 'jsonb_populate_record(null::' + relation + ',$1::jsonb)';
      if (!old) {
        await c.query(`insert into ${relation} (${columns}) select ${columns} from ${source}`, [
          JSON.stringify(row),
        ]);
      } else {
        const writable = fields.filter((k) => !['id', 'branch_id', 'company_id'].includes(k)).join(',');
        await c.query(
          `update ${relation} set (${writable})=(select ${writable} from ${source}) where id=$2`,
          [JSON.stringify(row), item.id],
        );
      }
    }
  }
  for (const key of [...keys].reverse()) {
    const ids = new Set(data[key].map((x) => x.id));
    for (const item of before[key])
      if (!ids.has(item.id)) await c.query('delete from ' + relations[key] + ' where id=$1', [item.id]);
  }
  await persistOrders(c, before.orders ?? [], data.orders ?? []);
  const runtimeStore = (c as any).__riboyoStore as MemoryStore | undefined;
  if (runtimeStore) await persistLedgers(c, runtimeStore, data);
  for (const order of data.orders ?? []) {
    const old = (before.orders ?? []).find((item) => item.id === order.id);
    if (old && isDeepStrictEqual(old, order)) continue;
    const action = old ? 'order.updated' : 'order.created';
    await c.query(`insert into operational_audit(company_id,branch_id,actor_user_id,visit_id,entity_type,entity_id,action,payload)
      values($1,$2,nullif(current_setting('app.user_id',true),'')::uuid,$3,'order',$4,$5,$6::jsonb)`, [order.companyId, order.branchId, order.visitId, order.id, action, JSON.stringify({ status: order.status, total: order.total })]);
    await c.query(`insert into operational_notifications(company_id,branch_id,user_id,visit_id,kind,payload)
      values($1,$2,$3,$4,$5,$6::jsonb)`, [order.companyId, order.branchId, order.waiterId ?? null, order.visitId, action, JSON.stringify({ orderId: order.id, status: order.status })]);
  }
  for (const visit of data.visits) {
    const old = before.visits.find((item) => item.id === visit.id);
    if (!old || old.endedAt === visit.endedAt || !visit.endedAt) continue;
    await c.query(`insert into operational_audit(company_id,branch_id,actor_user_id,visit_id,entity_type,entity_id,action)
      values($1,$2,nullif(current_setting('app.user_id',true),'')::uuid,$3,'visit',$3,'visit.closed')`, [visit.companyId, visit.branchId, visit.id]);
  }
}

// Only the M07-M10 runtime is shared between requests. Catalog and QR rows live
// for one transaction, under the same tenant lock as authorization and audit.
export class PostgresOperationalRepository {
  private readonly store: MemoryStore;
  private readonly clients = new AsyncLocalStorage<PoolClient>();
  constructor(store: MemoryStore) {
    this.store = store;
  }
  serviceFacade(): OperationalRepository {
    const store = this.store;
    return new Proxy({} as OperationalRepository, {
      get(_target, property: string | symbol) {
        if (typeof property === 'symbol') return undefined;
        if (!store.hasOperationalContext()) throw new Error('PostgreSQL operational transaction required');
        const value = (store as any)[property];
        return typeof value === 'function' ? value.bind(store) : value;
      },
    });
  }
  private client() {
    const client = this.clients.getStore();
    if (!client) throw new Error('Operational repository transaction required');
    return client;
  }
  async cart(scope:{companyId:string;branchId:string;visitId:string;dinerId:string},session:string,
    change?:{version:string;lines:unknown[];note:string}) {
    const c=this.client();
    await c.query("select set_config('app.guest_hash',$1,true)",[createHash('sha256').update(session).digest('hex')]);
    if(!change){
      await c.query(`insert into cart_drafts(company_id,branch_id,visit_id,diner_id)
        values($1,$2,$3,$4) on conflict(diner_id) do nothing`,
        [scope.companyId,scope.branchId,scope.visitId,scope.dinerId]);
    }
    const result=change
      ? await c.query(`update cart_drafts set lines=$1::jsonb,note=$2,version=gen_random_uuid(),updated_at=now()
          where diner_id=$3 and version::text=$4 returning lines,note,version`,
          [JSON.stringify(change.lines),change.note,scope.dinerId,change.version])
      : await c.query('select lines,note,version from cart_drafts where diner_id=$1 for update',[scope.dinerId]);
    if(!result.rowCount)throw new AppError('CONFLICT',409,'Cart changed');
    return {...result.rows[0],dinerId:scope.dinerId};
  }
  async resolveGuest(qr: string, session: string) {
    const c = this.client();
    const result = await c.query(`select d.id as diner_id,d.nickname,v.id as visit_id,v.expires_at,t.id as table_id,
      t.branch_id,t.company_id from diners d join dining_visits v on v.id=d.visit_id
      join dining_tables t on t.id=v.table_id where d.token_hash=encode(digest($1,'sha256'),'hex')
      and t.qr_token_hash=encode(digest($2,'sha256'),'hex') and t.qr_token=$2
      and v.status='active' and v.ended_at is null and v.expires_at>now()`, [session, qr]);
    return result.rows[0] ?? null;
  }
  async createCall(input: { companyId: string; branchId: string; tableId: string; visitId: string; kind: string; payload?: unknown }) {
    const c = this.client();
    const result = await c.query(`insert into service_calls(company_id,branch_id,table_id,visit_id,kind,payload)
      values($1,$2,$3,$4,$5,$6::jsonb) returning *`, [input.companyId, input.branchId, input.tableId, input.visitId, input.kind, JSON.stringify(input.payload ?? {})]);
    return result.rows[0];
  }
  async listCalls(companyId: string, branchId: string, status?: string) {
    const c = this.client();
    const result = await c.query('select * from service_calls where company_id=$1 and branch_id=$2 and ($3::text is null or status=$3) order by created_at desc', [companyId, branchId, status ?? null]);
    return result.rows;
  }
  async resolveCall(companyId: string, branchId: string, id: string) {
    const c = this.client();
    const result = await c.query(`update service_calls set status='resolved',resolved_at=now()
      where id=$1 and company_id=$2 and branch_id=$3 and status='open' returning *`, [id, companyId, branchId]);
    if (!result.rowCount) throw Object.assign(new Error('Call not found or already resolved'), { code: 'ENOENT' });
    return result.rows[0];
  }
  async listNotifications(companyId: string, branchId: string, userId?: string) {
    const c = this.client();
    const result = await c.query(`select * from operational_notifications where company_id=$1 and branch_id=$2
      and ($3::uuid is null or user_id=$3 or user_id is null) order by created_at desc limit 100`, [companyId, branchId, userId ?? null]);
    return result.rows;
  }
  async markNotification(companyId: string, branchId: string, id: string, userId: string) {
    const c = this.client();
    const result = await c.query(`update operational_notifications set read_at=now()
      where id=$1 and company_id=$2 and branch_id=$3 and (user_id is null or user_id=$4) returning *`, [id, companyId, branchId, userId]);
    if (!result.rowCount) throw Object.assign(new Error('Notification not found'), { code: 'ENOENT' });
    return result.rows[0];
  }
  async run<T>(client: PoolClient, work: () => T | Promise<T>) {
    return this.clients.run(client, async () => {
      await client.query('select pg_advisory_xact_lock(hashtextextended($1,0))', [String((await client.query('select riboyo_branch_context() branch')).rows[0].branch ?? '')]);
      await client.query('select id from dining_visits where company_id=riboyo_company_context() and branch_id=riboyo_branch_context() and status=\'active\' and ended_at is null for update');
      const before = await read(client);
      const data = structuredClone(before);
      (client as any).__riboyoStore = this.store;
      const accounts = new Map<string, import('../application/accounts.ts').Ledger>();
      try {
        return await this.store.runOperationalTransaction(data, accounts, async () => {
          await loadLedgers(client, this.store, data);
          const result = await work();
          await persist(client, before, data);
          return result;
        });
      } catch (error) {
        throw error;
      }
    });
  }
}
