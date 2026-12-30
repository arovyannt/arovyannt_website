import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { getAdminRuntimeEnv, getServerEnv, resetServerEnvCache } from '@arovyannt/db';

describe('M04 environment isolation & public-site bundle independence', () => {
  it('blocks pglite in production and never prints secret values on failure', () => {
    resetServerEnvCache();
    expect(() =>
      getServerEnv({
        NODE_ENV: 'production',
        APP_ENV: 'production',
        DB_DRIVER: 'pglite',
      }),
    ).toThrow(/forbidden/i);

    expect(() =>
      getServerEnv({
        NODE_ENV: 'production',
        APP_ENV: 'preview',
        DB_DRIVER: 'pglite',
      }),
    ).toThrow(/forbidden/i);

    expect(() =>
      getServerEnv({
        NODE_ENV: 'production',
        APP_ENV: 'production',
        DB_DRIVER: 'pg',
        EMAIL_PROVIDER: 'local_test',
      }),
    ).toThrow(/local_test.*forbidden/i);

    expect(() =>
      getAdminRuntimeEnv({
        NODE_ENV: 'production',
        APP_ENV: 'preview',
        DB_DRIVER: 'pg',
        DATABASE_URL: 'postgres://user:pass@localhost:5432/db',
        BETTER_AUTH_SECRET: 'a'.repeat(40),
        AUTH_ENCRYPTION_KEY: 'b'.repeat(40),
        BETTER_AUTH_URL: 'https://preview-admin.arovyannt.in',
      }),
    ).toThrow(/TLS-encrypted remote host/i);

    expect(() =>
      getAdminRuntimeEnv({
        NODE_ENV: 'production',
        APP_ENV: 'production',
        DB_DRIVER: 'pg',
        DATABASE_URL: 'postgres://owner:pass@remote.example.invalid/db',
        DATABASE_MIGRATION_URL: 'postgres://owner:pass@remote.example.invalid/db',
        EMAIL_PROVIDER: 'resend',
        BETTER_AUTH_SECRET: 'a'.repeat(40),
        AUTH_ENCRYPTION_KEY: 'b'.repeat(40),
        BETTER_AUTH_URL: 'https://admin.arovyannt.in',
      }),
    ).toThrow(/separate credentials/i);

    expect(() =>
      getAdminRuntimeEnv({
        NODE_ENV: 'production',
        APP_ENV: 'production',
        DB_DRIVER: 'pg',
        DATABASE_URL: 'postgres://runtime:pass@remote.example.invalid/db',
        DATABASE_MIGRATION_URL: 'postgres://owner:pass@remote.example.invalid/db',
        EMAIL_PROVIDER: 'resend',
        BETTER_AUTH_SECRET: 'a'.repeat(40),
        AUTH_ENCRYPTION_KEY: 'b'.repeat(40),
        BETTER_AUTH_URL: 'http://admin.arovyannt.in',
      }),
    ).toThrow(/HTTPS/i);

    const sentinelSecret = 'ULTRA_SENSITIVE_CANARY_987654321';
    try {
      getAdminRuntimeEnv({
        NODE_ENV: 'production',
        APP_ENV: 'production',
        DB_DRIVER: 'pg',
        EMAIL_PROVIDER: 'resend',
        DATABASE_URL: 'postgres://user:pass@example.invalid/db',
        BETTER_AUTH_SECRET: 'short',
        AUTH_ENCRYPTION_KEY: sentinelSecret,
        BETTER_AUTH_URL: 'https://admin.arovyannt.in',
      });
      expect.unreachable('Expected validation error for short BETTER_AUTH_SECRET');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      expect(msg).not.toContain(sentinelSecret);
      expect(msg).toContain('BETTER_AUTH_SECRET');
    }
  });

  it('keeps apps/web completely decoupled from database and auth packages', () => {
    const webPkg = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'apps/web/package.json'), 'utf8'),
    ) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
    const allDeps = { ...webPkg.dependencies, ...webPkg.devDependencies };
    expect(allDeps['@arovyannt/db']).toBeUndefined();
    expect(allDeps['@arovyannt/auth']).toBeUndefined();
    expect(allDeps['better-auth']).toBeUndefined();
    expect(allDeps['drizzle-orm']).toBeUndefined();

    // Verify no NEXT_PUBLIC_ database or secret references in .env.example.
    const envEx = fs.readFileSync(path.resolve(process.cwd(), '.env.example'), 'utf8');
    expect(envEx).not.toMatch(/NEXT_PUBLIC_.*(SECRET|KEY|PASSWORD|DATABASE|TOKEN)/i);
  });
});
