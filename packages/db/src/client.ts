import 'server-only';
import path from 'node:path';
import { eq, sql } from 'drizzle-orm';
import { drizzle as drizzleNodePg, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { Pool } from 'pg';
import * as schema from './schema/index';
import { getAdminRuntimeEnv } from './env';

/**
 * Shared PostgreSQL Drizzle database type across node-postgres (Neon / Docker / RDS)
 * and local-only PGlite WASM. Casting PGlite avoids TS union overload collisions on
 * `.returning({...})` and transaction callbacks while keeping identical PG SQL semantics.
 */
export type AppDb = NodePgDatabase<typeof schema>;

export interface DatabaseHandle {
  db: AppDb;
  driver: 'pg' | 'pglite';
  close: () => Promise<void>;
}

const globalForDb = globalThis as typeof globalThis & {
  __arovyanntDbHandle?: DatabaseHandle;
  __arovyanntDbInit?: Promise<DatabaseHandle>;
  __arovyanntDbEnvVerifiedFor?: string;
};

export async function createPgDatabase(connectionString: string): Promise<DatabaseHandle> {
  const isLocal =
    connectionString.includes('localhost') ||
    connectionString.includes('127.0.0.1') ||
    connectionString.includes('sslmode=disable');

  // Enforce explicit TLS certificate & hostname verification on all non-local connections.
  // Never set `rejectUnauthorized: false`. On `pg` v8+, `sslmode=verify-full` matches Node TLS defaults cleanly.
  const pool = new Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    ssl: isLocal ? undefined : { rejectUnauthorized: true },
  });

  const db = drizzleNodePg(pool, { schema });
  return {
    db,
    driver: 'pg',
    close: async () => {
      await pool.end();
    },
  };
}

/**
 * Isolated PostgreSQL WASM instance for local dev/automated tests ONLY.
 * Strictly rejected in production by `getServerEnv()`.
 */
export async function createPgliteDatabase(dataDir?: string): Promise<DatabaseHandle> {
  const { PGlite } = await import('@electric-sql/pglite');
  const client = dataDir ? new PGlite(path.resolve(dataDir)) : new PGlite();
  await client.waitReady;
  const db = drizzlePglite(client, { schema }) as unknown as AppDb;
  return {
    db,
    driver: 'pglite',
    close: async () => {
      await client.close();
    },
  };
}

/**
 * Returns the singleton database handle for the active admin server process.
 */
export async function getDbHandle(): Promise<DatabaseHandle> {
  if (globalForDb.__arovyanntDbHandle) {
    return globalForDb.__arovyanntDbHandle;
  }
  if (!globalForDb.__arovyanntDbInit) {
    globalForDb.__arovyanntDbInit = (async () => {
      const env = getAdminRuntimeEnv();
      let handle: DatabaseHandle;
      if (env.dbDriver === 'pglite') {
        handle = await createPgliteDatabase(env.pgliteDataDir);
      } else {
        if (!env.databaseUrl) {
          throw new Error('DATABASE_URL is not configured.');
        }
        handle = await createPgDatabase(env.databaseUrl);
      }
      globalForDb.__arovyanntDbHandle = handle;
      return handle;
    })();
  }
  return globalForDb.__arovyanntDbInit;
}

/**
 * Fail-closed cross-environment safeguard.
 * Verifies the database's stored `app_settings['environment.identity']` marker matches
 * `EXPECTED_DB_ENV_MARKER` (defaults to `APP_ENV`).
 *
 * - Normal runtime (`requireMarker: true`, default): fails closed if marker is missing,
 *   unreadable, or mismatched.
 * - Explicit provisioning/seeding ONLY (`requireMarker: false`): allows stamping an
 *   initially unseeded database, while still failing closed if a conflicting marker exists.
 */
export async function assertDatabaseEnvironmentMatch(
  db: AppDb,
  expectedMarker: string,
  options: { requireMarker?: boolean } = {},
): Promise<void> {
  const requireMarker = options.requireMarker ?? true;
  const [row] = await db
    .select({ valueJson: schema.appSettings.valueJson })
    .from(schema.appSettings)
    .where(eq(schema.appSettings.key, 'environment.identity'))
    .limit(1);

  if (!row) {
    if (requireMarker) {
      throw new Error(
        `ENVIRONMENT_MARKER_MISSING: Database lacks app_settings['environment.identity']; refusing normal runtime access (expected "${expectedMarker}").`,
      );
    }
    return;
  }

  const stored = row.valueJson?.appEnv;
  if (typeof stored !== 'string' || stored !== expectedMarker) {
    throw new Error(
      `ENVIRONMENT_MISMATCH: Database environment marker "${String(stored)}" does not match runtime expectation "${expectedMarker}". Refusing access.`,
    );
  }
}

export async function getDb(): Promise<AppDb> {
  const env = getAdminRuntimeEnv();
  const handle = await getDbHandle();

  // Normal runtime ALWAYS fails closed if the environment marker is missing, inaccessible, or mismatched.
  // No 42P01 bypass and no PGlite fallback exist on normal runtime access.
  if (globalForDb.__arovyanntDbEnvVerifiedFor !== env.expectedDbEnvMarker) {
    await assertDatabaseEnvironmentMatch(handle.db, env.expectedDbEnvMarker, {
      requireMarker: true,
    });
    globalForDb.__arovyanntDbEnvVerifiedFor = env.expectedDbEnvMarker;
  }

  return handle.db;
}

/**
 * Safe database readiness probe — never exposes connection details or error stacks.
 */
export async function checkDatabaseReadiness(): Promise<'ok' | 'not_configured' | 'down'> {
  try {
    const env = getAdminRuntimeEnv();
    if (env.dbDriver !== 'pglite' && !env.databaseUrl) {
      return 'not_configured';
    }
    const db = await getDb();
    await db.execute(sql`SELECT 1 AS ready`);
    await assertDatabaseEnvironmentMatch(db, env.expectedDbEnvMarker);
    return 'ok';
  } catch {
    return 'down';
  }
}

export async function resetDbHandleForTests(): Promise<void> {
  if (globalForDb.__arovyanntDbHandle) {
    await globalForDb.__arovyanntDbHandle.close();
  }
  globalForDb.__arovyanntDbHandle = undefined;
  globalForDb.__arovyanntDbInit = undefined;
  globalForDb.__arovyanntDbEnvVerifiedFor = undefined;
}
