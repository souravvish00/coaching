import { Pool } from 'pg';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const pool = new Pool({ connectionString: process.env.DATABASE_URL });
export const many = async (sql: string, p: any[] = []): Promise<any[]> => (await pool.query(sql, p)).rows;
export const one = async (sql: string, p: any[] = []): Promise<any> => (await many(sql, p))[0];
export const migrate = () => pool.query(readFileSync(join(__dirname, 'schema.sql'), 'utf8'));
