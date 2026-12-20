import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { fileURLToPath } from 'node:url';
import type { Db } from './index.ts';

export const runMigrations = (db: Db) =>
  migrate(db, { migrationsFolder: fileURLToPath(new URL('../migrations', import.meta.url)) });
