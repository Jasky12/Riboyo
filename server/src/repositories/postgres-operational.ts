import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { drizzle } from 'drizzle-orm/node-postgres';
import { sql } from 'drizzle-orm';
import type { PoolClient } from 'pg';
import type { MemoryStore } from '../store/memory-store.ts';
import type { SeedData } from '../domain/models.ts';

const relations = {
  menus: 'menus',
  categories: 'menu_categories',
  products: 'menu_products',
  sectors: 'sectors',
  tables: 'dining_tables',
  visits: 'dining_visits',
} as const;
type Key = keyof typeof relations;
export type Operational = Pick<SeedData, Key>;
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
  return data;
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
}

// Only the M07-M10 runtime is shared between requests. Catalog and QR rows live
// for one transaction, under the same tenant lock as authorization and audit.
export class PostgresOperationalRepository {
  private readonly store: MemoryStore;
  constructor(store: MemoryStore) {
    this.store = store;
  }
  async run<T>(client: PoolClient, work: () => T | Promise<T>) {
    const before = await read(client);
    const data = { ...this.store.runtime, ...structuredClone(before) };
    const result = await this.store.transaction.run(data, work);
    await persist(client, before, data);
    return result;
  }
}
