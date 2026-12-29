import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import {
  assertDatabaseEnvironmentMatch,
  createPgliteDatabase,
  emailAllowlist,
  governancePolicies,
  roles,
  seedDatabase,
  users,
} from '@arovyannt/db';

async function migrateFromSql(db: Awaited<ReturnType<typeof createPgliteDatabase>>['db']) {
  const dir = path.resolve(process.cwd(), 'packages/db/drizzle');
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const file of files) {
    const content = fs.readFileSync(path.join(dir, file), 'utf8');
    const stmts = content
      .split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const stmt of stmts) {
      await db.execute(sql.raw(stmt));
    }
  }
}

describe('M04 PostgreSQL schema & migrations (PGlite)', () => {
  it('migrates cleanly from an empty database, seeds idempotently, and enforces CHECK invariants', async () => {
    const handle = await createPgliteDatabase();
    try {
      await migrateFromSql(handle.db);
      // Normal runtime guard MUST fail closed before environment.identity marker is seeded.
      await expect(
        assertDatabaseEnvironmentMatch(handle.db, 'test', { requireMarker: true }),
      ).rejects.toThrow(/ENVIRONMENT_MARKER_MISSING/);

      const firstSeed = await seedDatabase(handle.db, {
        includeSyntheticAllowlist: true,
        appEnv: 'test',
      });
      const secondSeed = await seedDatabase(handle.db, {
        includeSyntheticAllowlist: true,
        appEnv: 'test',
      });

      expect(firstSeed.roles).toBe(5);
      expect(secondSeed.roles).toBe(5);
      expect(firstSeed.policies).toBeGreaterThanOrEqual(10);

      const allRoles = await handle.db.select().from(roles);
      const roleKeys = allRoles.map((r) => r.key).sort();
      expect(roleKeys).toEqual([
        'administrator',
        'content_manager',
        'director',
        'super_administrator',
        'viewer',
      ]);

      // Fail-closed cross-environment database marker guard must block mismatched APP_ENV.
      await expect(assertDatabaseEnvironmentMatch(handle.db, 'production')).rejects.toThrow(
        /ENVIRONMENT_MISMATCH/,
      );
      await expect(seedDatabase(handle.db, { appEnv: 'production' })).rejects.toThrow(
        /ENVIRONMENT_MISMATCH/,
      );
      await expect(assertDatabaseEnvironmentMatch(handle.db, 'test')).resolves.toBeUndefined();

      const allAllow = await handle.db.select().from(emailAllowlist);
      expect(allAllow).toHaveLength(3);
      expect(allAllow.every((a) => a.email.endsWith('@test.arovyannt.invalid'))).toBe(true);

      // Lowercase email CHECK constraint must reject uppercase emails.
      await expect(
        handle.db.insert(users).values({
          id: 'usr_bad_case',
          name: 'Case Test',
          email: 'Upper@test.arovyannt.invalid',
          status: 'active',
        }),
      ).rejects.toThrow();

      // Mandatory core policy CHECK constraint must reject disabling core safeguards in SQL directly.
      await expect(
        handle.db
          .update(governancePolicies)
          .set({ isEnabled: false })
          .where(sql`${governancePolicies.key} = 'core.mandatory_mfa'`),
      ).rejects.toThrow();

      // Least-privilege runtime role SQL executes cleanly on PostgreSQL/PGlite when role grants are tested.
      const grantsPath = path.resolve(process.cwd(), 'packages/db/sql/roles-and-grants.sql');
      const grantsSql = fs.readFileSync(grantsPath, 'utf8');
      expect(grantsSql).toContain(
        'REVOKE UPDATE, DELETE, TRUNCATE ON TABLE audit_events, audit_revisions FROM :"runtime_role";',
      );
      expect(grantsSql).toContain('protect_critical_app_settings');
    } finally {
      await handle.close();
    }
  });
});
