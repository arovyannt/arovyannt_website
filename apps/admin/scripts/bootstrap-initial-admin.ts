import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { bootstrapInitialAdmin } from '@arovyannt/auth';
import { getDb, resetDbHandleForTests } from '@arovyannt/db';

/**
 * One-time initial administrator bootstrap CLI.
 * Usage (from apps/admin with .env.local loaded explicitly, e.g. Node --env-file):
 *   BOOTSTRAP_CONFIRM_ENV=development npx tsx --conditions react-server scripts/bootstrap-initial-admin.ts
 *
 * Security rules:
 * - Zero default credentials or hardcoded identities.
 * - Interactive hidden password prompt (never via CLI args or env vars).
 * - Requires BOOTSTRAP_CONFIRM_ENV to match APP_ENV and DB environment marker.
 * - Refuses execution if ANY user account already exists.
 * - Mandatory TOTP enrollment enforced on first sign-in.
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
    if (key === 'DATABASE_MIGRATION_URL') continue; // Runtime credentials only.
    if (!(key in process.env)) process.env[key] = val;
  }
}

function promptText(label: string): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(label, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

function promptHidden(label: string): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      reject(new Error('Interactive TTY required for hidden password entry.'));
      return;
    }
    process.stdout.write(label);
    const stdin = process.stdin;
    const chunks: string[] = [];
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');

    const onData = (ch: string) => {
      if (ch === '\r' || ch === '\n' || ch === '\u0004') {
        stdin.setRawMode(false);
        stdin.pause();
        stdin.removeListener('data', onData);
        process.stdout.write('\n');
        resolve(chunks.join(''));
      } else if (ch === '\u0003') {
        stdin.setRawMode(false);
        stdin.pause();
        stdin.removeListener('data', onData);
        process.stdout.write('\n');
        reject(new Error('Aborted by user.'));
      } else if (ch === '\u007f' || ch === '\b') {
        chunks.pop();
      } else {
        chunks.push(ch);
      }
    };
    stdin.on('data', onData);
  });
}

async function main() {
  loadRuntimeEnvIfPresent();
  const appEnv = process.env.APP_ENV ?? '';
  const confirmEnv = process.env.BOOTSTRAP_CONFIRM_ENV ?? '';

  if (!appEnv || appEnv !== confirmEnv) {
    process.stderr.write(
      `Refusing bootstrap: set BOOTSTRAP_CONFIRM_ENV=${appEnv || '<env>'} to explicitly confirm the target environment.\n`,
    );
    process.exit(1);
  }

  process.stdout.write(`AROVYANNT Initial Administrator Bootstrap (target env: ${appEnv})\n`);
  const name = await promptText('Full name: ');
  const email = await promptText('Administrator email: ');
  const password = await promptHidden('Password (hidden, min 12 chars, upper/lower/digit): ');
  const confirm = await promptHidden('Confirm password (hidden): ');
  if (password !== confirm) {
    process.stderr.write('Passwords do not match. Aborting.\n');
    process.exit(1);
  }

  const db = await getDb();
  const created = await bootstrapInitialAdmin(db, {
    expectedEnv: appEnv,
    confirmEnv,
    name,
    email,
    password,
  });

  process.stdout.write(
    `Created initial Super Administrator (${created.email}). Mandatory TOTP enrollment is required on first sign-in.\n`,
  );
  await resetDbHandleForTests();
}

main().catch((err) => {
  process.stderr.write(`${err instanceof Error ? err.message : 'Bootstrap failed.'}\n`);
  void resetDbHandleForTests().finally(() => process.exit(1));
});
