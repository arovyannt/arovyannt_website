import path from 'node:path';
import { migrate as migrateNodePg } from 'drizzle-orm/node-postgres/migrator';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import { createPgDatabase, createPgliteDatabase } from './client';
import { getAdminRuntimeEnv } from './env';

const migrationsFolder = path.resolve(import.meta.dirname, '../drizzle');

async function main() {
  const env = getAdminRuntimeEnv();
  if (env.dbDriver === 'pglite') {
    const handle = await createPgliteDatabase(env.pgliteDataDir);
    try {
      await migratePglite(handle.db as Parameters<typeof migratePglite>[0], { migrationsFolder });
      process.stdout.write('Migrations applied cleanly to PGlite database.\n');
    } finally {
      await handle.close();
    }
    return;
  }

  if (!env.migrationUrl) {
    throw new Error('DATABASE_MIGRATION_URL (or DATABASE_URL) is required for migrations.');
  }

  const handle = await createPgDatabase(env.migrationUrl);
  try {
    await migrateNodePg(handle.db as Parameters<typeof migrateNodePg>[0], { migrationsFolder });
    process.stdout.write('Migrations applied cleanly to PostgreSQL database.\n');
  } finally {
    await handle.close();
  }
}

void main().catch((err: unknown) => {
  console.error('Migration failed:', err instanceof Error ? err.message : 'Unknown error');
  process.exit(1);
});
