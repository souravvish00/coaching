import { Pool } from 'pg';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export const pool = new Pool({ connectionString: process.env.DATABASE_URL });
export const many = async (sql: string, p: any[] = []): Promise<any[]> => (await pool.query(sql, p)).rows;
export const one = async (sql: string, p: any[] = []): Promise<any> => (await many(sql, p))[0];

export type Q = { many: typeof many; one: typeof one };
/** Runs fn in one database transaction. */
export async function tx<T>(fn: (q: Q) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  const q: Q = {
    many: async (sql, p = []) => (await client.query(sql, p)).rows,
    one: async (sql, p = []) => (await client.query(sql, p)).rows[0],
  };
  try {
    await client.query('BEGIN');
    const out = await fn(q);
    await client.query('COMMIT');
    return out;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

/** Applies server/migrations/*.sql once each, in name order. Safe to run on every start. */
export async function migrate() {
  await tx(async (q) => {
    await q.many('SELECT pg_advisory_xact_lock(727274)');
    await q.many('CREATE TABLE IF NOT EXISTS schema_migrations(name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    const done = new Set((await q.many('SELECT name FROM schema_migrations')).map((r) => r.name));
    const dir = join(__dirname, 'migrations');
    for (const name of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
      if (done.has(name)) continue;
      await q.many(readFileSync(join(dir, name), 'utf8'));
      await q.many('INSERT INTO schema_migrations(name) VALUES($1)', [name]);
      console.error(`Applied migration ${name}`);
    }
  });
}
