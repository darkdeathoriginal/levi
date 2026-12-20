import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import * as schema from './schema.ts';

export * from './queries.ts';
export * from './schema.ts';

export type Db = NodePgDatabase<typeof schema>;

export function connect(url: string): { db: Db; pool: pg.Pool } {
  const pool = new pg.Pool({ connectionString: url, max: 10 });
  // Without a listener, losing an idle connection would end the process.
  pool.on('error', (error) => console.error('Database connection lost:', error.message));
  return { db: drizzle(pool, { schema }), pool };
}

export const runMigrations = (db: Db) =>
  migrate(db, { migrationsFolder: fileURLToPath(new URL('../migrations', import.meta.url)) });
