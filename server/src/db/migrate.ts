import { createHash } from 'node:crypto';
import pg from 'pg';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { databaseUrlForEnvironment } from './client.ts';
import { issuerForEnvironment } from './issuer.ts';

const root = dirname(fileURLToPath(import.meta.url));
const versions = ['0000_initial', '0001_tenant_rls', '0002_identity', '0003_identity_guards', '0004_catalog_persistence', '0005_branch_revocation', '0006_operational_persistence', '0007_cart_drafts', '0008_tenant_integrity', '0009_scope_consistency'];

const localOwner = process.argv.includes('--local-owner');
const checkOnly = process.argv.includes('--check-only');
let stage = 'configuration';
let rollback = 'not_started';

class MigrationError extends Error {}

async function connection() {
  const target = databaseUrlForEnvironment();
  if (!localOwner) return new pg.Client({ connectionString: target });
  if (!['test','development'].includes(process.env['NODE_ENV'] ?? '') || process.stdin.isTTY)
    throw new MigrationError('INVALID_LOCAL_MODE');
  const local = new URL(target);
  stage = 'stdin';
  const chunks: Buffer[] = [];
  for await (const part of process.stdin) chunks.push(part);
  const password = Buffer.concat(chunks).toString('utf8').replace(/[\r\n]+$/, '');
  if (!password) throw new MigrationError('MISSING_PASSWORD');
  // Literal passwords must not be interpreted as URL percent escapes.
  return new pg.Client({ host: local.hostname, port: Number(local.port),
    database: local.pathname.slice(1), user: 'postgres', password, connectionTimeoutMillis: 10000 });
}

async function verifyIssuer(client: pg.Client, initialize: boolean) {
  const issuer = issuerForEnvironment();
  if (!issuer || issuer.length < 32) throw new MigrationError('ISSUER_MISSING_OR_SHORT');
  if (checkOnly && !localOwner) {
    await client.query("SELECT set_config('app.issuer',$1,true) IS NOT NULL", [issuer]);
    const result = await client.query('SELECT public.riboyo_issuer() AS matches');
    if (!result.rows[0]?.matches) throw new MigrationError('ISSUER_UNVERIFIED');
    return 'match';
  }
  const digest = createHash('sha256').update(issuer).digest();
  if (initialize) {
    await client.query('INSERT INTO public.identity_bootstrap(issuer_digest) VALUES ($1) ON CONFLICT DO NOTHING', [digest]);
  }
  const result = await client.query('SELECT issuer_digest=$1 AS matches FROM public.identity_bootstrap', [digest]);
  if (!result.rows.length && !initialize) return 'empty';
  if (result.rows.length !== 1 || !result.rows[0].matches) throw new MigrationError('ISSUER_MISMATCH');
  return 'match';
}

async function run() {
  const client = await connection();
  try {
    stage = 'connect';
    await client.connect();
    stage = 'ledger';
    await client.query(checkOnly ? 'BEGIN READ ONLY' : 'BEGIN');
    rollback = 'pending';
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query("SET LOCAL search_path = public");
    if (!checkOnly) await client.query("SELECT pg_advisory_xact_lock(hashtext('riboyo.schema_migrations'))");
    const ledger = await client.query("SELECT to_regclass('public.schema_migrations') AS name");
    const applied = new Set<string>();
    if (ledger.rows[0].name) {
      const rows = await client.query('SELECT version FROM schema_migrations');
      for (const row of rows.rows) applied.add(row.version);
    }
    const pending = versions.filter(v => !applied.has(v));
    if (localOwner || checkOnly) {
      stage = 'issuer';
      const state = applied.has('0003_identity_guards') ? await verifyIssuer(client, false) : 'not_created';
      console.log(`RIBOYO_CHECK applied=${applied.size} pending=${pending.length} issuer=${state}`);
      if (state !== 'match' && applied.has('0008_tenant_integrity')) throw new MigrationError('ISSUER_NOT_PROVISIONED');
    }
    if (!checkOnly) for (const version of pending) {
      stage = version;
      if (version === '0008_tenant_integrity') await verifyIssuer(client, true);
      const sql = await readFile(join(root, '../../db/migrations', version + '.sql'), 'utf8');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations(version) VALUES ($1)', [version]);
    }
    stage = 'commit';
    await client.query('COMMIT');
    rollback = 'not_needed';
    console.log(checkOnly ? 'RIBOYO_OK read_only' : 'RIBOYO_OK migrated');
  } catch (error) {
    if (rollback === 'pending') {
      rollback = 'unconfirmed';
      try {
        const result = await client.query('ROLLBACK');
        if (result.command === 'ROLLBACK' && stage !== 'commit') rollback = 'confirmed';
      } catch { /* Preserve the first failure. */ }
    }
    throw error;
  } finally { await client.end(); }
}

try {
  await run();
} catch (error) {
  const detail = error as {code?: string, position?: string};
  const code = error instanceof MigrationError ? error.message :
    /^[A-Z0-9_]{3,40}$/.test(detail.code ?? '') ? detail.code : 'RUNNER_ERROR';
  const position = /^\d+$/.test(detail.position ?? '') ? detail.position : 'na';
  console.error(`RIBOYO_ERROR stage=${stage} code=${code} position=${position} rollback=${rollback}`);
  process.exitCode = 1;
}
