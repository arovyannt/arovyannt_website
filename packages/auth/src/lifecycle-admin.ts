import 'server-only';
import { hashPassword } from 'better-auth/crypto';
import { eq, sql } from 'drizzle-orm';
import { EmailSchema, PasswordSchema } from '@arovyannt/contracts';
import {
  accounts,
  assertDatabaseEnvironmentMatch,
  emailAllowlist,
  mfaRecoveryCodes,
  sessions,
  twoFactor,
  userRoles,
  users,
  type AppDb,
} from '@arovyannt/db';
import { AppError } from '@arovyannt/utils';
import { recordAuditEvent } from './audit';

export interface BootstrapInitialAdminInput {
  expectedEnv: string;
  confirmEnv: string;
  name: string;
  email: string;
  password: string;
}

/**
 * One-time initial administrator bootstrap helper.
 * Intended strictly for authorized CLI execution — NEVER exposed via HTTP routes.
 *
 * Safeguards:
 * - Requires explicit target environment confirmation matching the DB identity marker.
 * - Refuses execution if ANY user account already exists (prevents backdoor repeat runs).
 * - Forces mandatory TOTP enrollment (`twoFactorEnabled: false`) on first sign-in.
 * - Executes atomically inside a database transaction with audit evidence.
 */
export async function bootstrapInitialAdmin(
  db: AppDb,
  input: BootstrapInitialAdminInput,
): Promise<{ userId: string; email: string; roleKey: 'super_administrator' }> {
  if (!input.expectedEnv || input.expectedEnv !== input.confirmEnv) {
    throw new AppError({
      code: 'FORBIDDEN',
      message: 'Target environment confirmation does not match APP_ENV.',
      statusCode: 403,
    });
  }

  await assertDatabaseEnvironmentMatch(db, input.expectedEnv, { requireMarker: true });

  const email = EmailSchema.parse(input.email);
  const password = PasswordSchema.parse(input.password);
  const name = input.name.trim();
  if (name.length < 2 || name.length > 120) {
    throw new AppError({
      code: 'VALIDATION_ERROR',
      message: 'Administrator name must be between 2 and 120 characters.',
      statusCode: 400,
    });
  }

  return db.transaction(async (tx) => {
    const [countRow] = await tx.select({ count: sql<number>`count(*)::int` }).from(users);
    if (Number(countRow?.count ?? 0) > 0) {
      throw new AppError({
        code: 'CONFLICT',
        message:
          'Bootstrap refused: one or more user accounts already exist. Use standard invitation-only onboarding.',
        statusCode: 409,
      });
    }

    const userId = `usr_${crypto.randomUUID().replace(/-/g, '')}`;
    const allowId = `allow_${crypto.randomUUID().replace(/-/g, '')}`;
    const passwordHash = await hashPassword(password);

    await tx
      .insert(emailAllowlist)
      .values({
        id: allowId,
        email,
        roleKey: 'super_administrator',
        status: 'allowed',
        note: 'Initial bootstrap administrator',
      })
      .onConflictDoUpdate({
        target: emailAllowlist.email,
        set: { roleKey: 'super_administrator', status: 'allowed', updatedAt: new Date() },
      });

    await tx.insert(users).values({
      id: userId,
      name,
      email,
      emailVerified: true,
      status: 'active',
      twoFactorEnabled: false, // Mandatory TOTP enrollment on first sign-in.
    });

    await tx.insert(accounts).values({
      id: `acc_${crypto.randomUUID().replace(/-/g, '')}`,
      accountId: userId,
      providerId: 'credential',
      userId,
      password: passwordHash,
    });

    await tx.insert(userRoles).values({
      userId,
      roleKey: 'super_administrator',
      grantedByUserId: userId,
    });

    await recordAuditEvent(tx as unknown as AppDb, {
      actorId: userId,
      actorRole: 'super_administrator',
      category: 'security',
      action: 'bootstrap.initial_admin_created',
      outcome: 'success',
      entityType: 'user',
      entityId: userId,
      after: { email, roleKey: 'super_administrator', env: input.expectedEnv, mfaEnrolled: false },
    });

    return { userId, email, roleKey: 'super_administrator' as const };
  });
}

export interface MfaRemediationResult {
  email: string;
  found: boolean;
  preservedUserStatus?: string;
  preservedAllowlistStatus?: string;
  clearedSessions: number;
  clearedRecoveryCodes: number;
  clearedTotpSecret: boolean;
}

/**
 * Development-only remediation helper for compromised synthetic MFA credentials.
 * Invalidates TOTP secrets, recovery codes, and active sessions for explicitly selected emails.
 * NEVER reactivates suspended accounts or revoked allowlist entries.
 */
export async function remediateCompromisedMfaAccounts(
  db: AppDb,
  emails: string[],
  options: { appEnv: string; reason: string },
): Promise<MfaRemediationResult[]> {
  if (options.appEnv !== 'development' && options.appEnv !== 'test') {
    throw new AppError({
      code: 'FORBIDDEN',
      message: 'MFA compromise remediation script is strictly restricted to development/test.',
      statusCode: 403,
    });
  }

  await assertDatabaseEnvironmentMatch(db, options.appEnv, { requireMarker: true });

  const uniqueEmails = Array.from(new Set(emails.map((e) => EmailSchema.parse(e))));
  const results: MfaRemediationResult[] = [];

  for (const email of uniqueEmails) {
    const res = await db.transaction(async (tx) => {
      const [user] = await tx
        .select({ id: users.id, status: users.status, email: users.email })
        .from(users)
        .where(eq(users.email, email))
        .limit(1);

      if (!user) {
        return {
          email,
          found: false,
          clearedSessions: 0,
          clearedRecoveryCodes: 0,
          clearedTotpSecret: false,
        };
      }

      const [allow] = await tx
        .select({ status: emailAllowlist.status })
        .from(emailAllowlist)
        .where(eq(emailAllowlist.email, email))
        .limit(1);

      const deletedTotp = await tx
        .delete(twoFactor)
        .where(eq(twoFactor.userId, user.id))
        .returning({ id: twoFactor.id });
      const deletedRc = await tx
        .delete(mfaRecoveryCodes)
        .where(eq(mfaRecoveryCodes.userId, user.id))
        .returning({ id: mfaRecoveryCodes.id });
      const deletedSessions = await tx
        .delete(sessions)
        .where(eq(sessions.userId, user.id))
        .returning({ id: sessions.id });

      await tx
        .update(users)
        .set({ twoFactorEnabled: false, updatedAt: new Date() })
        .where(eq(users.id, user.id));

      await recordAuditEvent(tx as unknown as AppDb, {
        actorId: 'cli-remediation',
        actorRole: 'system',
        category: 'security',
        action: 'security.mfa_compromise_remediated',
        outcome: 'success',
        entityType: 'user',
        entityId: user.id,
        after: {
          email,
          reason: options.reason,
          clearedTotpSecret: deletedTotp.length > 0,
          clearedRecoveryCodes: deletedRc.length,
          clearedSessions: deletedSessions.length,
          preservedUserStatus: user.status,
          preservedAllowlistStatus: allow?.status ?? 'missing',
        },
      });

      return {
        email,
        found: true,
        preservedUserStatus: user.status,
        preservedAllowlistStatus: allow?.status ?? 'missing',
        clearedSessions: deletedSessions.length,
        clearedRecoveryCodes: deletedRc.length,
        clearedTotpSecret: deletedTotp.length > 0,
      };
    });

    results.push(res);
  }

  return results;
}
