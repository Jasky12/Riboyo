import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDatabase } from './client.ts';

const root = dirname(fileURLToPath(import.meta.url));
const versions = ['0000_initial', '0001_tenant_rls', '0002_identity', '0003_identity_guards', '0004_catalog_persistence', '0005_branch_revocation', '0006_operational_persistence', '0007_cart_drafts'];
const { pool } = createDatabase();
try {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query("SET LOCAL search_path = public");
    await client.query("SELECT pg_advisory_xact_lock(hashtext('riboyo.schema_migrations'))");
    const ledger = await client.query("SELECT to_regclass('public.schema_migrations') AS name");
    const applied = new Set<string>();
    if (ledger.rows[0].name) {
      const rows = await client.query('SELECT version FROM schema_migrations');
      for (const row of rows.rows) applied.add(row.version);
    }
    for (const version of versions) {
      if (applied.has(version)) continue;
      const sql = await readFile(join(root, '../../db/migrations', version + '.sql'), 'utf8');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations(version) VALUES ($1)', [version]);
    }
    const issuer = process.env['RIBOYO_ADMIN_ISSUER'];
    if (issuer) {
      if (issuer.length < 32) throw new Error('RIBOYO_ADMIN_ISSUER requires at least 32 characters');
      const { rows: [rights] } = await client.query("select has_table_privilege(current_user,'identity_bootstrap','INSERT') AS writable");
      if (rights.writable)
        await client.query("INSERT INTO identity_bootstrap(issuer_digest) VALUES (digest($1::text,'sha256')) ON CONFLICT DO NOTHING", [issuer]);
    }
    await client.query('COMMIT');
    console.log('Migrations up to date');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
} finally { await pool.end(); }
