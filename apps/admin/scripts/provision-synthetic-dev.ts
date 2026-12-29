/**
 * DEV-ONLY repeatable CLI to provision synthetic @test.arovyannt.invalid accounts
 * against Neon `development` for owner-led manual testing.
 *
 * Security invariants:
 * - Reads apps/admin/.env.local (least-privilege runtime role ONLY — never .env.migrate.local).
 * - Hard-exits unless APP_ENV=development and DB marker matches "development".
 * - Rejects preview, staging, and production environments.
 * - Accepts password via non-echoing TTY prompt (or SYNTHETIC_TEST_PASSWORD env var).
 * - Validates password with PasswordSchema; never hardcodes, prints, or logs secrets.
 * - Never bypasses mandatory TOTP MFA (new accounts start with twoFactorEnabled=false).
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { hashPassword } from 'better-auth/crypto';
import { and, eq } from 'drizzle-orm';
import { PasswordSchema, type RoleKey } from '@arovyannt/contracts';
import {
  accounts,
  assertDatabaseEnvironmentMatch,
  createPgDatabase,
  emailAllowlist,
  mfaRecoveryCodes,
  twoFactor,
  userRoles,
  users,
} from '@arovyannt/db';

const SYNTHETIC_ACCOUNTS: ReadonlyArray<{
  id: string;
  email: string;
  name: string;
  role: RoleKey;
}> = [
  {
    id: 'usr_synth_dir1',
    email: 'director-1@test.arovyannt.invalid',
    name: 'Synthetic Director One',
    role: 'director',
  },
  {
    id: 'usr_synth_dir2',
    email: 'director-2@test.arovyannt.invalid',
    name: 'Synthetic Director Two',
    role: 'director',
  },
  {
    id: 'usr_synth_dir3',
    email: 'director-3@test.arovyannt.invalid',
    name: 'Synthetic Director Three',
    role: 'director',
  },
  {
    id: 'usr_synth_sa',
    email: 'superadmin@test.arovyannt.invalid',
    name: 'Synthetic Super Administrator',
    role: 'super_administrator',
  },
  {
    id: 'usr_synth_admin',
    email: 'admin@test.arovyannt.invalid',
    name: 'Synthetic Administrator',
    role: 'administrator',
  },
  {
    id: 'usr_synth_content',
    email: 'content@test.arovyannt.invalid',
    name: 'Synthetic Content Manager',
    role: 'content_manager',
  },
  {
    id: 'usr_synth_viewer',
    email: 'viewer@test.arovyannt.invalid',
    name: 'Synthetic Viewer',
    role: 'viewer',
  },
];

function loadEnvFile(filePath: string): Record<string, string> {
  const raw = fs.readFileSync(filePath, 'utf8');
  const out: Record<string, string> = {};
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || !trimmed.includes('=')) continue;
    const idx = trimmed.indexOf('=');
    out[trimmed.slice(0, idx).trim()] = trimmed.slice(idx + 1).trim();
  }
  return out;
}

function promptHiddenPassword(question: string): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      reject(new Error('Non-interactive shell: set SYNTHETIC_TEST_PASSWORD transiently in env.'));
      return;
    }
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: true,
    });
    const origWrite = (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput;
    let muted = false;
    (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = (str: string) => {
      if (muted) {
        if (str.includes('\n') || str.includes('\r')) {
          process.stdout.write('\n');
        }
        return;
      }
      origWrite.call(rl, str);
    };
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer);
    });
    muted = true;
  });
}

async function main() {
  const resetMfa = process.argv.includes('--reset-mfa');
  const envPath = path.resolve(process.cwd(), 'apps/admin/.env.local');
  if (!fs.existsSync(envPath)) {
    throw new Error('Missing apps/admin/.env.local. Configure development runtime env first.');
  }
  const env = loadEnvFile(envPath);

  if (env.APP_ENV !== 'development' || env.EXPECTED_DB_ENV_MARKER !== 'development') {
    throw new Error('Refusing to run: APP_ENV and EXPECTED_DB_ENV_MARKER must be "development".');
  }
  if (env.DB_DRIVER !== 'pg' || !env.DATABASE_URL) {
    throw new Error('Refusing to run: DB_DRIVER=pg and DATABASE_URL are required.');
  }
  if (env.DATABASE_MIGRATION_URL) {
    throw new Error(
      'Refusing to run: apps/admin/.env.local must not contain DATABASE_MIGRATION_URL.',
    );
  }

  const parsedUrl = new URL(env.DATABASE_URL);
  if (parsedUrl.hostname.includes('production') || parsedUrl.hostname.includes('preview')) {
    throw new Error('Refusing to run against a non-development hostname.');
  }

  const rawPassword =
    process.env.SYNTHETIC_TEST_PASSWORD ??
    (await promptHiddenPassword(
      'Enter password to assign to all 7 synthetic test accounts (input hidden): ',
    ));

  const validPassword = PasswordSchema.safeParse(rawPassword);
  if (!validPassword.success) {
    throw new Error(validPassword.error.issues[0]?.message ?? 'Password does not meet policy.');
  }
  const passwordHash = await hashPassword(validPassword.data);

  const handle = await createPgDatabase(env.DATABASE_URL);
  try {
    await assertDatabaseEnvironmentMatch(handle.db, 'development', { requireMarker: true });

    for (const acct of SYNTHETIC_ACCOUNTS) {
      if (!acct.email.endsWith('.invalid')) {
        throw new Error(`Refusing non-synthetic email: ${acct.email}`);
      }

      await handle.db
        .insert(emailAllowlist)
        .values({
          id: `allow-${acct.id}`,
          email: acct.email,
          status: 'allowed',
          roleKey: acct.role,
          note: `Synthetic ${acct.role} test account (development only).`,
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
          twoFactorEnabled: false,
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

      if (resetMfa) {
        await handle.db.delete(mfaRecoveryCodes).where(eq(mfaRecoveryCodes.userId, userId));
        await handle.db.delete(twoFactor).where(eq(twoFactor.userId, userId));
        await handle.db
          .update(users)
          .set({ twoFactorEnabled: false, updatedAt: new Date() })
          .where(eq(users.id, userId));
      }

      const mfaState = resetMfa
        ? 'reset (enroll on sign-in)'
        : existing?.twoFactorEnabled
          ? 'enrolled'
          : 'pending enrollment';
      console.warn(`[${action}] ${acct.email} (${acct.role}) — MFA: ${mfaState}`);
    }
    console.warn(
      'Done. All 7 synthetic accounts are ready on Neon development (MFA remains enforced).',
    );
  } finally {
    await handle.close();
  }
}

void main().catch((err: unknown) => {
  console.error('Provisioning aborted:', err instanceof Error ? err.message : 'Unknown error');
  process.exit(1);
});
