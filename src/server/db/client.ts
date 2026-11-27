import 'server-only';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

/**
 * One connection pool per server instance. DATABASE_URL is Supabase's transaction pooler
 * (port 6543), which does not support prepared statements, hence `prepare: false`.
 */
function connect() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set. See docs/09-accounts-setup.md.');
  const client = postgres(url, { prepare: false, max: 5, ssl: 'require' });
  return drizzle(client, { schema, casing: 'snake_case' });
}

export type Database = ReturnType<typeof connect>;

declare global {
  // Survives hot reloads in development, so they don't open a new pool each time.
  var __mpDb: Database | undefined;
}

export function getDatabase(): Database {
  globalThis.__mpDb ??= connect();
  return globalThis.__mpDb;
}
