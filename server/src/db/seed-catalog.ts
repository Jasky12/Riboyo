import { randomUUID } from 'node:crypto';
import { createDatabase } from './client.ts';
import { setTenantContext } from './tenant-context.ts';
import { seedData } from '../fixtures/seed.js';
import { persist, type Operational } from '../repositories/postgres-operational.ts';

const url = new URL(process.env.RIBOYO_DEV_DATABASE_URL!);
if (
  url.hostname !== '127.0.0.1' ||
  url.pathname !== '/riboyo_dev' ||
  url.username !== 'riboyo_dev_login' ||
  process.env.NODE_ENV !== 'development'
)
  throw new Error('Local development only');
const links = JSON.parse(process.env.RIBOYO_DEMO_LINKS!);
const { menus, categories, products, sectors, tables, visits } = seedData;
const fixtures = { menus, categories, products, sectors, tables, visits };
const { pool } = createDatabase();
const c = await pool.connect();
try {
  await c.query('begin');
  await c.query("select pg_advisory_xact_lock(hashtextextended($1,0))", [links.company_001]);
  await setTenantContext(c, {cid:links.company_001,bid:links.branch_001});
  const existing = await c.query(
    'select id from menus union all select id from menu_categories union all select id from sectors union all select id from dining_tables',
  );
  if (existing.rowCount) throw new Error('Branch already populated. Import skipped.');
  const manager = await c.query(
    "select user_id from role_assignments where role='branch_admin' and branch_id=$1",
    [links.branch_001],
  );
  links.user_demo_manager = manager.rows[0]?.user_id ?? null;
  for (const list of Object.values(fixtures)) for (const item of list) links[item.id] = randomUUID();
  const data: Operational = JSON.parse(
    JSON.stringify(fixtures, (_, v) => (typeof v === 'string' && Object.hasOwn(links, v) ? links[v] : v)),
  );
  await persist(c, { menus: [], categories: [], products: [], sectors: [], tables: [], visits: [], orders: [] }, data);
  await c.query('commit');
  console.log('Imported', data.products.length, 'products and', data.tables.length, 'tables');
} catch (error) {
  await c.query('rollback');
  console.error('Import rolled back', (error as { code?: string }).code ?? 'check branch');
  process.exitCode = 1;
} finally {
  c.release();
  await pool.end();
}
