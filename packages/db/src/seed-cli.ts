import { createPgDatabase, createPgliteDatabase } from './client';
import { getAdminRuntimeEnv, resolveSeedDatabaseUrl } from './env';
import { seedDatabase } from './seed';

async function main() {
  const env = getAdminRuntimeEnv();
  const target = resolveSeedDatabaseUrl();
  const includeSyntheticAllowlist = process.env.SEED_SYNTHETIC_DIRECTORS === 'true';

  if (target.driver === 'pglite') {
    const handle = await createPgliteDatabase(target.pgliteDataDir);
    try {
      const result = await seedDatabase(handle.db, {
        includeSyntheticAllowlist,
        appEnv: env.expectedDbEnvMarker,
      });
      process.stdout.write(`Seed complete (PGlite): ${JSON.stringify(result)}\n`);
    } finally {
      await handle.close();
    }
    return;
  }

  // Strictly uses DATABASE_MIGRATION_URL — never falls back to runtime DATABASE_URL.
  const handle = await createPgDatabase(target.migrationUrl);
  try {
    const result = await seedDatabase(handle.db, {
      includeSyntheticAllowlist,
      appEnv: env.expectedDbEnvMarker,
    });
    process.stdout.write(`Seed complete (PostgreSQL): ${JSON.stringify(result)}\n`);
  } finally {
    await handle.close();
  }
}

void main().catch((err: unknown) => {
  console.error('Seed failed:', err instanceof Error ? err.message : 'Unknown error');
  process.exit(1);
});
