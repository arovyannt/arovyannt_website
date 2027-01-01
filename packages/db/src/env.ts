import 'server-only';
import { z } from 'zod';

/**
 * Strict server-only environment configuration layer.
 * - Never prints secret values on validation error.
 * - Rejects `pglite` driver in production (`APP_ENV=production`).
 * - Allows `apps/web` to build cleanly without admin-only secrets.
 */

const ServerEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_ENV: z
    .enum(['development', 'preview', 'staging', 'production', 'test'])
    .default('development'),
  APP_VERSION: z.string().min(1).default('0.1.0'),
  EXPECTED_DB_ENV_MARKER: z.string().min(1).max(64).optional(),
  DB_DRIVER: z.enum(['pg', 'neon-http', 'pglite']).default('pg'),
  DATABASE_URL: z.string().optional(),
  DATABASE_MIGRATION_URL: z.string().optional(),
  CMS_READER_DATABASE_URL: z.string().optional(),
  INTERNAL_JOB_SECRET: z.string().optional(),
  REVALIDATE_SECRET: z.string().optional(),
  PUBLIC_WEB_REVALIDATE_URL: z.string().url().optional(),
  REVALIDATE_TRANSPORT_HEADER_NAME: z.string().optional(),
  REVALIDATE_TRANSPORT_HEADER_VALUE: z.string().optional(),
  MEDIA_STORAGE_DRIVER: z.enum(['memory', 'r2', 's3']).optional(),
  MEDIA_S3_BUCKET: z.string().optional(),
  MEDIA_S3_ENDPOINT: z.string().url().optional(),
  MEDIA_S3_REGION: z.string().optional(),
  MEDIA_S3_ACCESS_KEY_ID: z.string().optional(),
  MEDIA_S3_SECRET_ACCESS_KEY: z.string().optional(),
  R2_ACCOUNT_ID: z.string().optional(),
  R2_BUCKET: z.string().optional(),
  R2_ENDPOINT: z.string().url().optional(),
  R2_ACCESS_KEY_ID: z.string().optional(),
  R2_SECRET_ACCESS_KEY: z.string().optional(),
  PGLITE_DATA_DIR: z.string().optional(),
  BETTER_AUTH_SECRET: z.string().optional(),
  BETTER_AUTH_URL: z.string().url().optional(),
  AUTH_ENCRYPTION_KEY: z.string().optional(),
  TRUSTED_ORIGINS: z.string().optional(),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  EMAIL_PROVIDER: z.enum(['local_test', 'resend']).default('local_test'),
  EMAIL_FROM: z.string().optional(),
  RESEND_API_KEY: z.string().optional(),
  DIRECTOR_ALLOWLIST_EMAILS: z.string().optional(),
  GOVERNANCE_OPERATING_MODE: z
    .enum(['initial_delivery', 'formal_director_governance'])
    .default('initial_delivery'),
});

export type ServerEnv = z.infer<typeof ServerEnvSchema>;

let cachedEnv: ServerEnv | null = null;

export function getServerEnv(overrides?: NodeJS.ProcessEnv): ServerEnv {
  if (!overrides && cachedEnv) return cachedEnv;

  const parsed = ServerEnvSchema.safeParse(overrides ?? process.env);
  if (!parsed.success) {
    const keys = parsed.error.issues.map((i) => i.path.join('.') || 'unknown');
    throw new Error(`Invalid server environment configuration for keys: ${keys.join(', ')}`);
  }

  const env = parsed.data;
  const isRemoteEnv =
    env.APP_ENV === 'preview' || env.APP_ENV === 'staging' || env.APP_ENV === 'production';

  if (isRemoteEnv && env.DB_DRIVER === 'pglite') {
    throw new Error(`DB_DRIVER="pglite" is strictly forbidden when APP_ENV="${env.APP_ENV}".`);
  }
  if (env.APP_ENV === 'production' && env.EMAIL_PROVIDER === 'local_test') {
    throw new Error('EMAIL_PROVIDER="local_test" is strictly forbidden when APP_ENV="production".');
  }

  if (!overrides) cachedEnv = env;
  return env;
}

export function resetServerEnvCache(): void {
  cachedEnv = null;
}

/**
 * Resolves the database connection target for `seed-cli.ts` fail-closed.
 * - Local PGlite (`DB_DRIVER=pglite`): permitted cleanly for dev/test.
 * - Remote PostgreSQL: strictly requires `DATABASE_MIGRATION_URL`; NEVER falls back to
 *   `DATABASE_URL` because runtime roles are SELECT-only on RBAC catalogues.
 */
export function resolveSeedDatabaseUrl(
  overrides?: NodeJS.ProcessEnv,
): { driver: 'pglite'; pgliteDataDir: string } | { driver: 'pg'; migrationUrl: string } {
  const env = getServerEnv(overrides);
  if (env.DB_DRIVER === 'pglite') {
    return { driver: 'pglite', pgliteDataDir: env.PGLITE_DATA_DIR ?? '.pglite-dev' };
  }
  const migrationUrl = (overrides ?? process.env).DATABASE_MIGRATION_URL?.trim();
  if (!migrationUrl) {
    throw new Error(
      'DATABASE_MIGRATION_URL is strictly required for remote PostgreSQL seeding. Refusing to fall back to DATABASE_URL.',
    );
  }
  return { driver: 'pg', migrationUrl };
}

function isLocalhostConnectionString(url: string): boolean {
  return url.includes('localhost') || url.includes('127.0.0.1') || url.includes('sslmode=disable');
}

export function getAdminRuntimeEnv(overrides?: NodeJS.ProcessEnv): {
  appEnv: ServerEnv['APP_ENV'];
  expectedDbEnvMarker: string;
  databaseUrl: string | undefined;
  migrationUrl: string | undefined;
  authSecret: string;
  encryptionKey: string;
  baseUrl: string;
  trustedOrigins: string[];
  googleConfigured: boolean;
  emailProvider: 'local_test' | 'resend';
  dbDriver: 'pg' | 'neon-http' | 'pglite';
  pgliteDataDir: string;
  governanceOperatingMode: 'initial_delivery' | 'formal_director_governance';
} {
  const env = getServerEnv(overrides);
  const isProdLike =
    env.APP_ENV === 'production' || env.APP_ENV === 'staging' || env.APP_ENV === 'preview';

  if (isProdLike) {
    if (!env.DATABASE_URL) {
      throw new Error('DATABASE_URL is required in preview/staging/production.');
    }
    if (isLocalhostConnectionString(env.DATABASE_URL)) {
      throw new Error(
        'DATABASE_URL must point to an isolated TLS-encrypted remote host in preview/staging/production.',
      );
    }
    if (
      env.APP_ENV === 'production' &&
      env.DATABASE_MIGRATION_URL &&
      env.DATABASE_MIGRATION_URL === env.DATABASE_URL
    ) {
      throw new Error(
        'DATABASE_URL and DATABASE_MIGRATION_URL must use separate credentials in production.',
      );
    }
    if (!env.BETTER_AUTH_SECRET || env.BETTER_AUTH_SECRET.length < 32) {
      throw new Error(
        'BETTER_AUTH_SECRET (>= 32 chars) is required in preview/staging/production.',
      );
    }
    if (!env.AUTH_ENCRYPTION_KEY || env.AUTH_ENCRYPTION_KEY.length < 32) {
      throw new Error(
        'AUTH_ENCRYPTION_KEY (>= 32 chars) is required in preview/staging/production.',
      );
    }
    if (!env.BETTER_AUTH_URL) {
      throw new Error('BETTER_AUTH_URL is required in preview/staging/production.');
    }
    if (env.APP_ENV === 'production' && !env.BETTER_AUTH_URL.startsWith('https://')) {
      throw new Error('BETTER_AUTH_URL must use HTTPS in production.');
    }
  }

  const authSecret = env.BETTER_AUTH_SECRET ?? '';
  const encryptionKey = env.AUTH_ENCRYPTION_KEY ?? authSecret;
  const baseUrl = env.BETTER_AUTH_URL ?? 'http://localhost:3001';
  const trustedOrigins = Array.from(
    new Set([
      baseUrl,
      ...(env.TRUSTED_ORIGINS ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ]),
  );

  return {
    appEnv: env.APP_ENV,
    expectedDbEnvMarker: env.EXPECTED_DB_ENV_MARKER ?? env.APP_ENV,
    databaseUrl: env.DATABASE_URL,
    migrationUrl: env.DATABASE_MIGRATION_URL ?? env.DATABASE_URL,
    authSecret,
    encryptionKey,
    baseUrl,
    trustedOrigins,
    googleConfigured: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
    emailProvider: env.EMAIL_PROVIDER,
    dbDriver: env.DB_DRIVER,
    pgliteDataDir: env.PGLITE_DATA_DIR ?? '.pglite-dev',
    governanceOperatingMode: env.GOVERNANCE_OPERATING_MODE,
  };
}
