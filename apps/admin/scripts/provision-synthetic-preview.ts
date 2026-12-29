/**
 * PREVIEW-ONLY repeatable CLI to provision the 7 fresh synthetic @test.arovyannt.invalid
 * accounts against Neon `preview` (`br-icy-snow-bsyk0l91`) for Batch C acceptance testing.
 *
 * Security invariants:
 * - Reads apps/admin/.env.preview.local (least-privilege pooled runtime role ONLY — never .env.preview.migrate.local).
 * - Hard-exits unless APP_ENV=preview, EXPECTED_DB_ENV_MARKER=preview, DB_DRIVER=pg,
 *   hostname strictly matches the authorized Preview endpoint, and DB marker matches "preview".
 * - Rejects development, staging, and production environments and hosts.
 * - Generates a UNIQUE strong CSPRNG password per account (never hardcoded, never passed in argv,
 *   never printed to stdout/stderr or logs).
 * - Writes credentials exclusively to gitignored 0600 file apps/admin/.env.preview-accounts.local.
 * - Never sends emails, never creates real director accounts, and never bypasses mandatory TOTP MFA
 *   (all accounts start with twoFactorEnabled=false and require enrollment on first sign-in).
 * - Preserves `initial_delivery` governance operating mode (never transitions mode).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { hashPassword } from 'better-auth/crypto';
import { and, eq } from 'drizzle-orm';
import { PasswordSchema, type RoleKey } from '@arovyannt/contracts';
import {
  accounts,
  appSettings,
  assertDatabaseEnvironmentMatch,
  createPgDatabase,
  emailAllowlist,
  rolePermissions,
  userPermissions,
  userRoles,
  users,
} from '@arovyannt/db';

const ALLOWED_PREVIEW_HOSTS = new Set([
  'ep-late-mode-bs4to48p-pooler.c-7.ap-southeast-1.aws.neon.tech',
  'ep-late-mode-bs4to48p.c-7.ap-southeast-1.aws.neon.tech',
]);

const SYNTHETIC_PREVIEW_ACCOUNTS: ReadonlyArray<{
  id: string;
  email: string;
  name: string;
  role: RoleKey;
}> = [
  {
    id: 'usr_prev_dir1',
    email: 'director-p1@test.arovyannt.invalid',
    name: 'Preview Director One',
    role: 'director',
  },
  {
    id: 'usr_prev_dir2',
    email: 'director-p2@test.arovyannt.invalid',
    name: 'Preview Director Two',
    role: 'director',
  },
  {
    id: 'usr_prev_dir3',
    email: 'director-p3@test.arovyannt.invalid',
    name: 'Preview Director Three',
    role: 'director',
  },
  {
    id: 'usr_prev_sa',
    email: 'superadmin-p@test.arovyannt.invalid',
    name: 'Preview Super Administrator',
    role: 'super_administrator',
  },
  {
    id: 'usr_prev_admin',
    email: 'admin-p@test.arovyannt.invalid',
    name: 'Preview Administrator',
    role: 'administrator',
  },
  {
    id: 'usr_prev_content',
    email: 'content-p@test.arovyannt.invalid',
    name: 'Preview Content Manager',
    role: 'content_manager',
  },
  {
    id: 'usr_prev_viewer',
    email: 'viewer-p@test.arovyannt.invalid',
    name: 'Preview Viewer',
    role: 'viewer',
  },
];

function loadEnvFile(filePath: string): Record<string, string> {
  const raw = fs.readFileSync(filePath, 'utf8');
  const out: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || !trimmed.includes('=')) continue;
    const idx = trimmed.indexOf('=');
    out[trimmed.slice(0, idx).trim()] = trimmed.slice(idx + 1).trim();
  }
  return out;
}

function generateStrongPassword(): string {
  for (let attempt = 0; attempt < 20; attempt++) {
    // 18 random bytes -> 24 base64url chars + guaranteed mixed character classes.
    const core = crypto.randomBytes(18).toString('base64url');
    const candidate = `Av!${core}9z`;
    if (PasswordSchema.safeParse(candidate).success) {
      return candidate;
    }
  }
  throw new Error('Failed to generate policy-compliant password.');
}

async function main() {
  const repoRoot = fs.existsSync(path.resolve(process.cwd(), 'apps/admin/.env.preview.local'))
    ? process.cwd()
    : path.resolve(process.cwd(), '../..');
  const envPath = path.join(repoRoot, 'apps/admin/.env.preview.local');
  const outCredsPath = path.join(repoRoot, 'apps/admin/.env.preview-accounts.local');

  if (!fs.existsSync(envPath)) {
    throw new Error('Missing apps/admin/.env.preview.local. Provision Preview DB env first.');
  }
  const env = loadEnvFile(envPath);

  if (env.APP_ENV !== 'preview' || env.EXPECTED_DB_ENV_MARKER !== 'preview') {
    throw new Error('Refusing to run: APP_ENV and EXPECTED_DB_ENV_MARKER must be "preview".');
  }
  if (env.DB_DRIVER !== 'pg' || !env.DATABASE_URL) {
    throw new Error('Refusing to run: DB_DRIVER=pg and DATABASE_URL are required.');
  }
  if (env.DATABASE_MIGRATION_URL) {
    throw new Error(
      'Refusing to run: apps/admin/.env.preview.local must not contain DATABASE_MIGRATION_URL.',
    );
  }

  const parsedUrl = new URL(env.DATABASE_URL);
  if (!ALLOWED_PREVIEW_HOSTS.has(parsedUrl.hostname)) {
    throw new Error(
      `Refusing to run: hostname "${parsedUrl.hostname}" is not the authorized Neon Preview endpoint.`,
    );
  }
  if (parsedUrl.pathname !== '/neondb') {
    throw new Error('Refusing to run: expected database "neondb".');
  }

  const handle = await createPgDatabase(env.DATABASE_URL);
  try {
    await assertDatabaseEnvironmentMatch(handle.db, 'preview', { requireMarker: true });

    const [modeRow] = await handle.db
      .select({ valueJson: appSettings.valueJson })
      .from(appSettings)
      .where(eq(appSettings.key, 'governance.operating_mode'))
      .limit(1);
    const activeMode = (modeRow?.valueJson?.mode as string | undefined) ?? 'unknown';
    if (activeMode !== 'initial_delivery') {
      throw new Error(
        `Refusing to run: expected governance.operating_mode="initial_delivery", found "${activeMode}".`,
      );
    }

    const credentialLines: string[] = [
      '# AROVYANNT Neon Preview Synthetic Test Accounts (GITIGNORED, 0600 — NEVER COMMIT OR SHARE)',
      '# Mandatory TOTP MFA enrollment is required on first sign-in for every account.',
      '# Environment: preview (br-icy-snow-bsyk0l91) | Governance mode: initial_delivery',
      '',
    ];

    for (const acct of SYNTHETIC_PREVIEW_ACCOUNTS) {
      if (!acct.email.endsWith('.invalid')) {
        throw new Error(`Refusing non-synthetic email: ${acct.email}`);
      }

      const uniquePassword = generateStrongPassword();
      const passwordHash = await hashPassword(uniquePassword);

      await handle.db
        .insert(emailAllowlist)
        .values({
          id: `allow-${acct.id}`,
          email: acct.email,
          status: 'allowed',
          roleKey: acct.role,
          note: `Synthetic ${acct.role} test account (Preview Batch C only).`,
        })
        .onConflictDoUpdate({
          target: emailAllowlist.email,
          set: { status: 'allowed', roleKey: acct.role, updatedAt: new Date() },
        });

      const [existing] = await handle.db
        .select({ id: users.id, twoFactorEnabled: users.twoFactorEnabled })
        .from(users)
        .where(eq(users.email, acct.email))
        .limit(1);

      let userId = existing?.id;
      let action = 'updated';
      if (!userId) {
        userId = acct.id;
        action = 'created';
        await handle.db.insert(users).values({
          id: userId,
          name: acct.name,
          email: acct.email,
          emailVerified: true,
          status: 'active',
          twoFactorEnabled: false, // Mandatory TOTP enrollment enforced on first sign-in
        });
      } else {
        await handle.db
          .update(users)
          .set({ status: 'active', emailVerified: true, updatedAt: new Date() })
          .where(eq(users.id, userId));
      }

      const [cred] = await handle.db
        .select({ id: accounts.id })
        .from(accounts)
        .where(and(eq(accounts.userId, userId), eq(accounts.providerId, 'credential')))
        .limit(1);
      if (cred) {
        await handle.db
          .update(accounts)
          .set({ password: passwordHash, updatedAt: new Date() })
          .where(eq(accounts.id, cred.id));
      } else {
        await handle.db.insert(accounts).values({
          id: `acc_${userId}`,
          accountId: userId,
          providerId: 'credential',
          userId,
          password: passwordHash,
        });
      }

      await handle.db
        .insert(userRoles)
        .values({ userId, roleKey: acct.role })
        .onConflictDoNothing();

      // Compute effective permission count directly (role grants + user grants - user denies).
      const rolePerms = await handle.db
        .select({ key: rolePermissions.permissionKey })
        .from(rolePermissions)
        .where(eq(rolePermissions.roleKey, acct.role));
      const effective = new Set(rolePerms.map((p) => p.key));
      const overrides = await handle.db
        .select({ key: userPermissions.permissionKey, effect: userPermissions.effect })
        .from(userPermissions)
        .where(eq(userPermissions.userId, userId));
      for (const ov of overrides) {
        if (ov.effect === 'grant') effective.add(ov.key);
      }
      for (const ov of overrides) {
        if (ov.effect === 'deny') effective.delete(ov.key);
      }

      const envKeyPrefix = acct.id.replace('usr_prev_', 'PREVIEW_').toUpperCase();
      credentialLines.push(`${envKeyPrefix}_EMAIL=${acct.email}`);
      credentialLines.push(`${envKeyPrefix}_ROLE=${acct.role}`);
      credentialLines.push(`${envKeyPrefix}_PASSWORD=${uniquePassword}`);
      credentialLines.push('');

      process.stdout.write(
        `[${action}] ${acct.email} | role=${acct.role} | status=active | allowlist=allowed | eff_perms=${effective.size} | mfa_enrolled=${Boolean(existing?.twoFactorEnabled)}\n`,
      );
    }

    fs.writeFileSync(outCredsPath, credentialLines.join('\n'), { mode: 0o600 });
    fs.chmodSync(outCredsPath, 0o600);

    // Summarize distinct director readiness counts.
    const allUsers = await handle.db
      .select({
        id: users.id,
        email: users.email,
        status: users.status,
        twoFactorEnabled: users.twoFactorEnabled,
      })
      .from(users);
    const allRoles = await handle.db.select().from(userRoles);
    const allAllow = await handle.db.select().from(emailAllowlist);
    const allowSet = new Set(
      allAllow.filter((a) => a.status === 'allowed').map((a) => a.email.toLowerCase()),
    );
    const dirIds = new Set(allRoles.filter((r) => r.roleKey === 'director').map((r) => r.userId));
    const registeredDirs = allUsers.filter((u) => dirIds.has(u.id));
    const eligibleDirs = registeredDirs.filter(
      (u) => u.status === 'active' && allowSet.has(u.email.toLowerCase()),
    );
    const mfaReadyDirs = eligibleDirs.filter((u) => u.twoFactorEnabled);

    process.stdout.write(
      `Summary: total_users=${allUsers.length} | governance_mode=${activeMode} | registered_directors=${registeredDirs.length} | eligible_directors=${eligibleDirs.length} | mfa_ready_directors=${mfaReadyDirs.length}\n`,
    );
    process.stdout.write(
      'Credentials written exclusively to gitignored apps/admin/.env.preview-accounts.local (mode 0600).\n',
    );
  } finally {
    await handle.close();
  }
}

void main().catch((err: unknown) => {
  process.stderr.write(
    `Preview provisioning aborted: ${err instanceof Error ? err.message : 'Unknown error'}\n`,
  );
  process.exit(1);
});
