import { createPgDatabase, createPgliteDatabase } from './client';
import { getAdminRuntimeEnv } from './env';
import { seedDatabase } from './seed';

async function main() {
  const env = getAdminRuntimeEnv();
  const includeSyntheticAllowlist = process.env.SEED_SYNTHETIC_DIRECTORS === 'true';

  if (env.dbDriver === 'pglite') {
    const handle = await createPgliteDatabase(env.pgliteDataDir);
    try {
      const result = await seedDatabase(handle.db, { includeSyntheticAllowlist });
      process.stdout.write(`Seed complete (PGlite): ${JSON.stringify(result)}\n`);
    } finally {
      await handle.close();
    }
    return;
  }

  if (!env.migrationUrl) {
    throw new Error('DATABASE_MIGRATION_URL (or DATABASE_URL) is required to seed.');
  }

  const handle = await createPgDatabase(env.migrationUrl);
  try {
    const result = await seedDatabase(handle.db, { includeSyntheticAllowlist });
    process.stdout.write(`Seed complete (PostgreSQL): ${JSON.stringify(result)}\n`);
  } finally {
    await handle.close();
  }
}

void main().catch((err: unknown) => {
  console.error('Seed failed:', err instanceof Error ? err.message : 'Unknown error');
  process.exit(1);
});
