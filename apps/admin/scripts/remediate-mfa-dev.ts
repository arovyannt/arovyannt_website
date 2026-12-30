import fs from 'node:fs';
import path from 'node:path';
import { remediateCompromisedMfaAccounts } from '@arovyannt/auth';
import { getDb, resetDbHandleForTests } from '@arovyannt/db';

/**
 * Development-only remediation utility for externally exposed synthetic MFA credentials.
 * Usage (from apps/admin):
 *   npx tsx --conditions react-server scripts/remediate-mfa-dev.ts --emails=user1@test.arovyannt.invalid,user2@test.arovyannt.invalid
 *
 * Safeguards:
 * - Strictly refuses execution outside APP_ENV=development.
 * - Requires explicit --emails=... list (never blindly wipes unaffected accounts).
 * - Preserves users.status and email_allowlist.status (never reactivates revoked/suspended accounts).
 * - Never prints secrets, recovery codes, or connection strings.
 */

function loadRuntimeEnvIfPresent() {
  const envPath = path.resolve(process.cwd(), '.env.local');
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (key === 'DATABASE_MIGRATION_URL') continue;
    if (!(key in process.env)) process.env[key] = val;
  }
}

async function main() {
  loadRuntimeEnvIfPresent();
  const appEnv = process.env.APP_ENV ?? '';
  if (appEnv !== 'development') {
    process.stderr.write('Refusing MFA remediation: strictly restricted to APP_ENV=development.\n');
    process.exit(1);
  }

  const emailsArg = process.argv.find((a) => a.startsWith('--emails='));
  const rawList = emailsArg?.slice('--emails='.length).trim() ?? '';
  const emails = rawList
    .split(',')
    .map((e) => e.trim())
    .filter(Boolean);

  if (emails.length === 0) {
    process.stderr.write(
      'Usage: npx tsx --conditions react-server scripts/remediate-mfa-dev.ts --emails=account1@test.arovyannt.invalid,...\n',
    );
    process.exit(1);
  }

  const db = await getDb();
  const results = await remediateCompromisedMfaAccounts(db, emails, {
    appEnv,
    reason: 'External screenshot credential exposure remediation (synthetic dev account)',
  });

  for (const r of results) {
    if (!r.found) {
      process.stdout.write(`NOT FOUND: ${r.email}\n`);
    } else {
      process.stdout.write(
        `REMEDIATED: ${r.email} | totp_cleared=${String(r.clearedTotpSecret)} | rc_cleared=${r.clearedRecoveryCodes} | sessions_cleared=${r.clearedSessions} | user_status=${r.preservedUserStatus} | allowlist_status=${r.preservedAllowlistStatus}\n`,
      );
    }
  }
  await resetDbHandleForTests();
}

main().catch((err) => {
  process.stderr.write(`${err instanceof Error ? err.message : 'Remediation failed.'}\n`);
  void resetDbHandleForTests().finally(() => process.exit(1));
});
