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

  it('keeps apps/web decoupled from auth and privileged database runtime imports', () => {
    const webPkg = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'apps/web/package.json'), 'utf8'),
    ) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
    const allDeps = { ...webPkg.dependencies, ...webPkg.devDependencies };
    // M05 Batch C allows @arovyannt/db solely for the read-only @arovyannt/db/public-reader entrypoint.
    expect(allDeps['@arovyannt/auth']).toBeUndefined();
    expect(allDeps['better-auth']).toBeUndefined();
    expect(allDeps['drizzle-orm']).toBeUndefined();

    // Scan apps/web/src to ensure zero imports of @arovyannt/auth, better-auth, root @arovyannt/db, or DATABASE_URL.
    const webSrcRoot = path.resolve(process.cwd(), 'apps/web/src');
    const stack = [webSrcRoot];
    while (stack.length > 0) {
      const dir = stack.pop()!;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          stack.push(full);
        } else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry.name)) {
          const content = fs.readFileSync(full, 'utf8');
          expect(content, full).not.toMatch(/from\s+['"]@arovyannt\/auth/);
          expect(content, full).not.toMatch(/from\s+['"]better-auth/);
          expect(content, full).not.toMatch(/from\s+['"]@arovyannt\/db['"]/);
          expect(content, full).not.toMatch(
            /process\.env\.DATABASE_MIGRATION_URL\b|process\.env\.DATABASE_URL\b/,
          );
        }
      }
    }

    // Verify no NEXT_PUBLIC_ database or secret references in .env.example.
    const envEx = fs.readFileSync(path.resolve(process.cwd(), '.env.example'), 'utf8');
    expect(envEx).not.toMatch(/NEXT_PUBLIC_.*(SECRET|KEY|PASSWORD|DATABASE|TOKEN)/i);
  });
});
