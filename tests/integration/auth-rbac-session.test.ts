import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import {
  acceptInvitation,
  authenticateWithPassword,
  beginTotpEnrollment,
  completeMfaChallenge,
  completePasswordReset,
  computeTotpAtStep,
  createInvitation,
  createPasswordResetToken,
  createServerSession,
  evaluateAdminSession,
  finalizeTotpEnrollment,
  getEffectivePermissions,
  reauthenticateSession,
  revokeOtherSessions,
  setUserAccountStatus,
  setUserPermissionOverride,
  verifyTotpForUser,
  type ActorContext,
} from '@arovyannt/auth';
import {
  CRITICAL_CONFIRMATION_PHRASE,
  SESSION_POLICY,
  SafeRedirectPathSchema,
} from '@arovyannt/contracts';
import {
  createPgliteDatabase,
  emailAllowlist,
  invitations,
  mfaRecoveryCodes,
  seedDatabase,
  sessions,
  twoFactor,
  users,
  type AppDb,
} from '@arovyannt/db';

async function setupMigratedDb(): Promise<{ db: AppDb; close: () => Promise<void> }> {
  process.env.AUTH_ENCRYPTION_KEY = 'test-only-encryption-key-material-32chars!!';
  process.env.BETTER_AUTH_SECRET = 'test-only-better-auth-secret-32chars!!!!';
  const handle = await createPgliteDatabase();
  const dir = path.resolve(process.cwd(), 'packages/db/drizzle');
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const file of files) {
    const content = fs.readFileSync(path.join(dir, file), 'utf8');
    for (const stmt of content
      .split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter(Boolean)) {
      await handle.db.execute(sql.raw(stmt));
    }
  }
  await seedDatabase(handle.db, { includeSyntheticAllowlist: true });
  return { db: handle.db, close: handle.close };
}

async function seedDirectorWithPassword(
  db: AppDb,
  email: string,
  name: string,
  password: string,
  adminActor: ActorContext,
) {
  const inv = await createInvitation(db, adminActor, email, 'director', 72);
  const created = await acceptInvitation(db, inv.rawToken, name, password);
  return { ...created, inviteToken: inv.rawToken };
}

describe('M04 auth, MFA, session lock, and default-deny RBAC', () => {
  beforeEach(() => {
    process.env.EMAIL_PROVIDER = 'local_test';
  });

  it('enforces invite-only allowlist, generic auth failures, TOTP replay guard, recovery single-use, and OAuth MFA gate', async () => {
    const { db, close } = await setupMigratedDb();
    try {
      // Create bootstrap Super Administrator (controlled admin role — NOT a director voter).
      await db.insert(users).values({
        id: 'usr_boot',
        name: 'Bootstrap Super Admin',
        email: 'director-1@test.arovyannt.invalid',
        emailVerified: true,
        status: 'active',
        twoFactorEnabled: false,
      });
      const { userRoles } = await import('@arovyannt/db');
      await db.insert(userRoles).values({ userId: 'usr_boot', roleKey: 'super_administrator' });
      const bootActor: ActorContext = {
        userId: 'usr_boot',
        email: 'director-1@test.arovyannt.invalid',
        role: 'super_administrator',
      };

      // Super Administrator does NOT hold director governance voting privilege.
      const superAdminPerms = await getEffectivePermissions(db, 'usr_boot');
      expect(superAdminPerms.has('access:roles:manage')).toBe(true);
      expect(superAdminPerms.has('governance:requests:review')).toBe(false);
      expect(superAdminPerms.has('governance:requests:execute')).toBe(false);

      // Reject invitation for non-allowlisted address.
      await expect(
        createInvitation(db, bootActor, 'intruder@example.invalid', 'director', 72),
      ).rejects.toThrow(/allowlist/i);

      // Invite & accept synthetic director-2.
      const password = 'Synthetic!Password2026';
      const dir2 = await seedDirectorWithPassword(
        db,
        'director-2@test.arovyannt.invalid',
        'Synthetic Director Two',
        password,
        bootActor,
      );

      // Reuse of invitation token fails.
      await expect(acceptInvitation(db, dir2.inviteToken, 'Replay', password)).rejects.toThrow(
        /already been used/i,
      );

      // Generic error on wrong password AND unknown user.
      await expect(
        authenticateWithPassword(db, 'director-2@test.arovyannt.invalid', 'WrongPassword1!'),
      ).rejects.toThrow('Invalid email or password.');
      await expect(
        authenticateWithPassword(db, 'nobody@test.arovyannt.invalid', 'WrongPassword1!'),
      ).rejects.toThrow('Invalid email or password.');

      // Primary password sign-in succeeds but session lacks MFA -> gated to mfa_enroll_required.
      const ses = await authenticateWithPassword(db, 'director-2@test.arovyannt.invalid', password);
      const beforeEnroll = await evaluateAdminSession(db, ses.rawToken);
      expect(beforeEnroll.status).toBe('mfa_enroll_required');

      // Enroll TOTP & finalize -> encrypted secret stored, 10 hashed single-use recovery codes created.
      const { secretBase32 } = await beginTotpEnrollment(db, dir2.userId, dir2.email);
      const [tfRow] = await db.select().from(twoFactor).where(eq(twoFactor.userId, dir2.userId));
      expect(tfRow?.secretEncrypted.startsWith('enc:v1:')).toBe(true);
      expect(tfRow?.secretEncrypted).not.toContain(secretBase32);

      const step = Math.floor(Date.now() / 30_000);
      const validCode = computeTotpAtStep(secretBase32, step);
      const { recoveryCodes } = await finalizeTotpEnrollment(
        db,
        dir2.userId,
        ses.sessionId,
        validCode,
      );
      expect(recoveryCodes).toHaveLength(10);

      // Recovery codes must be stored hashed (never plaintext).
      const storedCodes = await db
        .select()
        .from(mfaRecoveryCodes)
        .where(eq(mfaRecoveryCodes.userId, dir2.userId));
      expect(storedCodes).toHaveLength(10);
      expect(storedCodes.every((c) => c.codeHash !== recoveryCodes[0])).toBe(true);

      // Replay of the exact same TOTP code must be blocked.
      await expect(verifyTotpForUser(db, dir2.userId, validCode)).rejects.toThrow(/already used/i);

      // Simulate Google OAuth creating a session with mfaVerified: false -> MUST still be MFA-gated.
      const oauthSimSes = await createServerSession(db, dir2.userId, { mfaVerified: false });
      const oauthEval = await evaluateAdminSession(db, oauthSimSes.rawToken);
      expect(oauthEval.status).toBe('mfa_verify_required');

      // Redeem recovery code once -> succeeds; second reuse fails.
      const rc = recoveryCodes[0]!;
      await completeMfaChallenge(db, dir2.userId, oauthSimSes.sessionId, rc, 'recovery');
      const afterRc = await evaluateAdminSession(db, oauthSimSes.rawToken);
      expect(afterRc.status).toBe('ok');

      const anotherSes = await createServerSession(db, dir2.userId, { mfaVerified: false });
      await expect(
        completeMfaChallenge(db, dir2.userId, anotherSes.sessionId, rc, 'recovery'),
      ).rejects.toThrow(/invalid or already-used/i);

      // Background poll (`touchActivity: false`) must NOT extend inactivity timer; 15m lock enforced server-side.
      const sixteenMinsLater = Date.now() + SESSION_POLICY.inactivityTimeoutMs + 60_000;
      const pollCheck = await evaluateAdminSession(db, oauthSimSes.rawToken, {
        nowMs: sixteenMinsLater,
        touchActivity: false,
      });
      expect(pollCheck.status).toBe('locked');

      // Re-authentication requires password + valid next TOTP code, unlocks & refreshes fresh window.
      const futureCode = computeTotpAtStep(secretBase32, step + 1);
      await reauthenticateSession(db, oauthSimSes.sessionId, dir2.userId, password, futureCode);
      const afterUnlock = await evaluateAdminSession(db, oauthSimSes.rawToken);
      expect(afterUnlock.status).toBe('ok');
      expect(afterUnlock.isFresh).toBe(true);

      // TOTP lockout after 5 consecutive failures.
      for (let i = 0; i < SESSION_POLICY.totpMaxFailedAttempts; i++) {
        await expect(verifyTotpForUser(db, dir2.userId, '000000')).rejects.toThrow();
      }
      await expect(
        verifyTotpForUser(db, dir2.userId, computeTotpAtStep(secretBase32, step + 2)),
      ).rejects.toThrow(/locked/i);

      // Explicit deny ALWAYS overrides role permission; self-grant blocked.
      await expect(
        setUserPermissionOverride(
          db,
          bootActor,
          bootActor.userId,
          'governance:mode:manage',
          'grant',
          'Testing self escalation block',
          CRITICAL_CONFIRMATION_PHRASE,
        ),
      ).rejects.toThrow(/themselves/i);

      // Revoke other sessions retains current only (before deny purges target sessions).
      const revokedCount = await revokeOtherSessions(db, dir2.userId, oauthSimSes.sessionId);
      expect(revokedCount).toBeGreaterThanOrEqual(1);

      await setUserPermissionOverride(
        db,
        bootActor,
        dir2.userId,
        'audit:events:export',
        'deny',
        'Testing explicit deny precedence',
        CRITICAL_CONFIRMATION_PHRASE,
      );
      const dir2Perms = await getEffectivePermissions(db, dir2.userId);
      expect(dir2Perms.has('audit:events:export')).toBe(false);
      // Explicit deny immediately purges target user sessions so privilege reduction applies cleanly.
      const afterDeny = await evaluateAdminSession(db, oauthSimSes.rawToken);
      expect(afterDeny.status).toBe('unauthenticated');
      // Directors hold equal governance permissions while operational mutations remain separately assignable.
      expect(dir2Perms.has('governance:requests:review')).toBe(true);
      expect(dir2Perms.has('access:roles:manage')).toBe(false);
      expect(dir2Perms.has('governance:policies:manage')).toBe(false);

      // Expired invitation rejected.
      const expiredInv = await createInvitation(
        db,
        bootActor,
        'director-3@test.arovyannt.invalid',
        'director',
        1,
      );
      await db
        .update(invitations)
        .set({ expiresAt: new Date(Date.now() - 10_000) })
        .where(eq(invitations.id, expiredInv.id));
      await expect(acceptInvitation(db, expiredInv.rawToken, 'Expired', password)).rejects.toThrow(
        /expired/i,
      );

      // Password reset single-use revokes all active sessions.
      const reset = await createPasswordResetToken(db, dir2.email);
      expect(reset.issued).toBe(true);
      await completePasswordReset(db, reset.rawToken!, 'NewSynthetic!Pass2026');
      await expect(completePasswordReset(db, reset.rawToken!, 'Another!Pass2026')).rejects.toThrow(
        /invalid or expired/i,
      );
      const remainingSes = await db.select().from(sessions).where(eq(sessions.userId, dir2.userId));
      expect(remainingSes).toHaveLength(0);

      // Suspending user immediately revokes sessions.
      const postResetSes = await createServerSession(db, dir2.userId, { mfaVerified: true });
      await setUserAccountStatus(
        db,
        bootActor,
        dir2.userId,
        'suspended',
        'Synthetic suspension verification',
        CRITICAL_CONFIRMATION_PHRASE,
      );
      const afterSuspend = await evaluateAdminSession(db, postResetSes.rawToken);
      expect(afterSuspend.status).toBe('unauthenticated');

      // Safe redirect schema blocks open redirects.
      expect(SafeRedirectPathSchema.parse('//evil.example')).toBe('/');
      expect(SafeRedirectPathSchema.parse('https://evil.example')).toBe('/');
      expect(SafeRedirectPathSchema.parse('/governance')).toBe('/governance');

      // Confirm no real email outside .invalid test domain.
      const allowRows = await db.select().from(emailAllowlist);
      expect(allowRows.every((r) => r.email.endsWith('.invalid'))).toBe(true);
    } finally {
      await close();
    }
  });
});
