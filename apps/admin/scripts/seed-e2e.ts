/**
 * TEST-ONLY E2E bootstrap script for isolated local PGlite verification.
 * Strictly refuses to run unless APP_ENV=test and DB_DRIVER=pglite.
 * NEVER creates real director accounts or modifies remote databases.
 */
import fs from 'node:fs';
import path from 'node:path';
import { hashPassword } from 'better-auth/crypto';
import { and, eq } from 'drizzle-orm';
import { beginTotpEnrollment, computeTotpAtStep, finalizeTotpEnrollment } from '@arovyannt/auth';
import {
  accounts,
  createPgliteDatabase,
  emailAllowlist,
  roles,
  seedDatabase,
  userRoles,
  users,
} from '@arovyannt/db';

async function applySqlMigrations(db: Awaited<ReturnType<typeof createPgliteDatabase>>['db']) {
  const migrationsDir = path.resolve(process.cwd(), 'packages/db/drizzle');
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const file of files) {
    const raw = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    const statements = raw
      .split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const stmt of statements) {
      await db.execute(stmt);
    }
  }
}

async function main() {
  if (process.env.APP_ENV !== 'test' || process.env.DB_DRIVER !== 'pglite') {
    throw new Error('seed-e2e.ts is strictly restricted to APP_ENV=test and DB_DRIVER=pglite.');
  }

  const dataDir = path.resolve(process.env.PGLITE_DATA_DIR ?? '.pglite-e2e');
  const handle = await createPgliteDatabase(dataDir);
  try {
    await applySqlMigrations(handle.db);
    await seedDatabase(handle.db, { includeSyntheticAllowlist: true });

    const testPass = process.env.E2E_SYNTHETIC_PASSWORD;
    if (!testPass) {
      throw new Error('E2E_SYNTHETIC_PASSWORD must be provided by the test harness.');
    }

    const email = 'director-1@test.arovyannt.invalid';
    const [existing] = await handle.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    let userId = existing?.id;
    if (!userId) {
      userId = 'usr_synth_e2e_director_1';
      await handle.db.insert(users).values({
        id: userId,
        name: 'Synthetic Director One',
        email,
        emailVerified: true,
        status: 'active',
        twoFactorEnabled: false,
      });
      await handle.db.insert(accounts).values({
        id: 'acc_synth_e2e_director_1',
        accountId: userId,
        providerId: 'credential',
        userId,
        password: await hashPassword(testPass),
      });
      await handle.db
        .insert(userRoles)
        .values({ userId, roleKey: 'director' })
        .onConflictDoNothing();
    }

    // Also seed a second synthetic director for peer governance tests.
    const email2 = 'director-2@test.arovyannt.invalid';
    const [existing2] = await handle.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email2))
      .limit(1);
    if (!existing2) {
      const id2 = 'usr_synth_e2e_director_2';
      await handle.db.insert(users).values({
        id: id2,
        name: 'Synthetic Director Two',
        email: email2,
        emailVerified: true,
        status: 'active',
        twoFactorEnabled: false,
      });
      await handle.db.insert(accounts).values({
        id: 'acc_synth_e2e_director_2',
        accountId: id2,
        providerId: 'credential',
        userId: id2,
        password: await hashPassword(testPass),
      });
      await handle.db
        .insert(userRoles)
        .values({ userId: id2, roleKey: 'director' })
        .onConflictDoNothing();
    }

    // Ensure allowlist entries and roles exist, then print deterministic enroll secret ONLY to stdout pipe?
    // Better: leave director-1 enrolled if E2E_WRITE_TOTP_PATH is set, writing secret strictly to temp ignored file.
    const [allowCheck] = await handle.db
      .select()
      .from(emailAllowlist)
      .where(and(eq(emailAllowlist.email, email), eq(emailAllowlist.status, 'allowed')))
      .limit(1);
    const [roleCheck] = await handle.db
      .select()
      .from(roles)
      .where(eq(roles.key, 'director'))
      .limit(1);

    if (!allowCheck || !roleCheck) {
      throw new Error('Synthetic seed verification failed.');
    }

    if (process.env.E2E_TOTP_SECRET_FILE) {
      const { secretBase32 } = await beginTotpEnrollment(handle.db, userId, email);
      // Do not finalize here so Playwright can test live TOTP enrollment? Or finalize for fast sign-in tests.
      const tempSessionId = 'ses_e2e_bootstrap';
      const code = computeTotpAtStep(secretBase32, Math.floor(Date.now() / 30_000));
      await finalizeTotpEnrollment(handle.db, userId, tempSessionId, code);
      fs.writeFileSync(process.env.E2E_TOTP_SECRET_FILE, secretBase32, { mode: 0o600 });
    }

    // Optional synthetic Content Manager for M05 CMS E2E verification.
    if (process.env.E2E_CONTENT_TOTP_SECRET_FILE) {
      const cmEmail = 'content-1@test.arovyannt.invalid';
      const [existingCm] = await handle.db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, cmEmail))
        .limit(1);
      let cmUserId = existingCm?.id;
      if (!cmUserId) {
        cmUserId = 'usr_synth_e2e_content_1';
        await handle.db
          .insert(emailAllowlist)
          .values({
            id: 'alw_synth_e2e_content_1',
            email: cmEmail,
            status: 'allowed',
            roleKey: 'content_manager',
            note: 'E2E synthetic content manager',
          })
          .onConflictDoNothing();
        await handle.db.insert(users).values({
          id: cmUserId,
          name: 'Synthetic Content Manager',
          email: cmEmail,
          emailVerified: true,
          status: 'active',
          twoFactorEnabled: false,
        });
        await handle.db.insert(accounts).values({
          id: 'acc_synth_e2e_content_1',
          accountId: cmUserId,
          providerId: 'credential',
          userId: cmUserId,
          password: await hashPassword(testPass),
        });
        await handle.db
          .insert(userRoles)
          .values({ userId: cmUserId, roleKey: 'content_manager' })
          .onConflictDoNothing();
      }
      const { secretBase32 } = await beginTotpEnrollment(handle.db, cmUserId, cmEmail);
      const code = computeTotpAtStep(secretBase32, Math.floor(Date.now() / 30_000));
      await finalizeTotpEnrollment(handle.db, cmUserId, 'ses_e2e_bootstrap_cm', code);
      fs.writeFileSync(process.env.E2E_CONTENT_TOTP_SECRET_FILE, secretBase32, { mode: 0o600 });
    }

    // Optional synthetic Viewer account for isolated Viewer RBAC E2E testing.
    if (process.env.E2E_VIEWER_TOTP_SECRET_FILE) {
      const vwEmail = 'viewer-e2e@test.arovyannt.invalid';
      const [existingVw] = await handle.db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, vwEmail))
        .limit(1);
      let vwUserId = existingVw?.id;
      if (!vwUserId) {
        vwUserId = 'usr_synth_e2e_viewer_1';
        await handle.db
          .insert(emailAllowlist)
          .values({
            id: 'alw_synth_e2e_viewer_1',
            email: vwEmail,
            status: 'allowed',
            roleKey: 'viewer',
            note: 'E2E synthetic viewer',
          })
          .onConflictDoNothing();
        await handle.db.insert(users).values({
          id: vwUserId,
          name: 'Synthetic Viewer',
          email: vwEmail,
          emailVerified: true,
          status: 'active',
          twoFactorEnabled: false,
        });
        await handle.db.insert(accounts).values({
          id: 'acc_synth_e2e_viewer_1',
          accountId: vwUserId,
          providerId: 'credential',
          userId: vwUserId,
          password: await hashPassword(testPass),
        });
        await handle.db
          .insert(userRoles)
          .values({ userId: vwUserId, roleKey: 'viewer' })
          .onConflictDoNothing();
      }
      const { secretBase32 } = await beginTotpEnrollment(handle.db, vwUserId, vwEmail);
      const code = computeTotpAtStep(secretBase32, Math.floor(Date.now() / 30_000));
      await finalizeTotpEnrollment(handle.db, vwUserId, 'ses_e2e_bootstrap_vw', code);
      fs.writeFileSync(process.env.E2E_VIEWER_TOTP_SECRET_FILE, secretBase32, { mode: 0o600 });
    }

    process.stdout.write('E2E synthetic PGlite database initialized cleanly.\n');
  } finally {
    await handle.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : 'E2E seed failed.');
  process.exit(1);
});
