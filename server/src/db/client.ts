import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';

const { Pool } = pg;

export function databaseUrlForEnvironment(): string {
  const environment = process.env['NODE_ENV'];
  const key = environment === 'production'
    ? 'DATABASE_URL'
    : environment === 'test'
      ? 'RIBOYO_TEST_DATABASE_URL'
      : 'RIBOYO_DEV_DATABASE_URL';
  const databaseUrl = process.env[key];
  if (!databaseUrl) throw new Error(`${key} is required for ${environment ?? 'development'} PostgreSQL mode`);
  const parsed = new URL(databaseUrl);
  const expectedDatabase = environment === 'production' ? undefined : environment === 'test' ? 'riboyo_test' : 'riboyo_dev';
  const expectedUser = environment === 'production' ? undefined : environment === 'test' ? 'riboyo_test_login' : 'riboyo_dev_login';
  const port = environment === 'test' && process.env['RIBOYO_TEST_ISOLATED'] === '1' ? '55432' : '5432';
  if (expectedDatabase && (parsed.hostname !== '127.0.0.1' || parsed.port !== port || parsed.search || parsed.pathname !== `/${expectedDatabase}` || decodeURIComponent(parsed.username) !== expectedUser)) {
    throw new Error(`${key} must target the approved local ${expectedDatabase}/${expectedUser} connection`);
  }
  return databaseUrl;
}

export function createDatabase(databaseUrl = databaseUrlForEnvironment()) {
  if (!databaseUrl) throw new Error('PostgreSQL connection URL is required');
  const pool = new Pool({ connectionString: databaseUrl, max: Number(process.env['DB_POOL_MAX'] ?? 10) });
  return { pool, db: drizzle(pool) };
}
