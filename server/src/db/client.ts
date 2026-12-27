import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';

const { Pool } = pg;

export function createDatabase(databaseUrl = process.env['DATABASE_URL']) {
  if (!databaseUrl) throw new Error('DATABASE_URL is required for PostgreSQL mode');
  const pool = new Pool({ connectionString: databaseUrl, max: Number(process.env['DB_POOL_MAX'] ?? 10) });
  return { pool, db: drizzle(pool) };
}
