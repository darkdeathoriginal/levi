import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema.ts';

export * from './domains.ts';
export * from './github.ts';
export * from './jobs.ts';
export * from './queries.ts';
export * from './schema.ts';
export * from './visits.ts';

export type Db = NodePgDatabase<typeof schema>;

export function connect(url: string): { db: Db; pool: pg.Pool } {
  const pool = new pg.Pool({ connectionString: url, max: 10 });
  // Without a listener, losing an idle connection would end the process.
  pool.on('error', (error) => console.error('Database connection lost:', error.message));
  return { db: drizzle(pool, { schema }), pool };
}
