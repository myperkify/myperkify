import { loadEnvConfig } from '@next/env';
import { defineConfig } from 'drizzle-kit';

loadEnvConfig(process.cwd());

/** Migrations use DIRECT_URL, Supabase's session pooler (port 5432). */
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/server/db/schema.ts',
  out: './drizzle',
  dbCredentials: { url: process.env.DIRECT_URL ?? '' },
  strict: true,
  verbose: true,
});
