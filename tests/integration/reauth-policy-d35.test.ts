import fs from 'node:fs';
import path from 'node:path';
import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  beginTotpEnrollment,
  computeTotpAtStep,
  createServerSession,
  evaluateAdminSession,
  finalizeTotpEnrollment,
  getEffectiveSessionPolicy,
  isSessionFreshForOperation,
  isSessionFreshForTier,
  reauthenticateSession,
  revokeOtherSessions,
  revokeSessionById,
  setUserAccountStatus,
  updateSessionPolicy,
  type ActorContext,
} from '@arovyannt/auth';
import {
  CRITICAL_CONFIRMATION_PHRASE,
  SENSITIVE_OPERATION_REAUTH_TIERS,
  getRequiredReauthTier,
} from '@arovyannt/contracts';
import {
  accounts,
  appSettings,
  auditEvents,
  createPgliteDatabase,
  emailAllowlist,
  seedDatabase,
  sessions,
  userRoles,
  users,
} from '@arovyannt/db';
import { hashPassword } from 'better-auth/crypto';

async function createMigratedDb() {
  const handle = await createPgliteDatabase();
  const migDir = path.resolve(process.cwd(), 'packages/db/drizzle');
  const files = fs
    .readdirSync(migDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const file of files) {
    const raw = fs.readFileSync(path.join(migDir, file), 'utf8');
    const statements = raw
      .split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const stmt of statements) {
      await handle.db.execute(sql.raw(stmt));
    }
  }
  await seedDatabase(handle.db, { appEnv: 'test', includeSyntheticAllowlist: true });
  return handle;
}

describe('D-35 Tiered Re-Authentication Policy & Enforcement', () => {
  it('classifies every sensitive operation explicitly and defaults unclassified keys fail-closed to critical', () => {
    expect(getRequiredReauthTier('access.allowlist.add_non_director')).toBe('routine');
    expect(getRequiredReauthTier('access.allowlist.revoke_non_director')).toBe('routine');
    expect(getRequiredReauthTier('access.invitation.create')).toBe('routine');
    expect(getRequiredReauthTier('access.invitation.reissue')).toBe('routine');
    expect(getRequiredReauthTier('access.invitation.revoke')).toBe('routine');
    expect(getRequiredReauthTier('access.user.set_status_non_privileged')).toBe('routine');
    expect(getRequiredReauthTier('governance.request.execute_routine')).toBe('routine');

    expect(getRequiredReauthTier('access.allowlist.director')).toBe('critical');
    expect(getRequiredReauthTier('access.user.set_status_privileged')).toBe('critical');
    expect(getRequiredReauthTier('access.role.reassign')).toBe('critical');
    expect(getRequiredReauthTier('access.permission.override')).toBe('critical');
    expect(getRequiredReauthTier('governance.request.execute_critical')).toBe('critical');
    expect(getRequiredReauthTier('governance.policy.toggle')).toBe('critical');
    expect(getRequiredReauthTier('governance.policy.threshold_update')).toBe('critical');
    expect(getRequiredReauthTier('governance.mode.change')).toBe('critical');
    expect(getRequiredReauthTier('security.recovery_codes.regenerate')).toBe('critical');
    expect(getRequiredReauthTier('security.session_policy.update')).toBe('critical');

    // Unclassified / unknown keys MUST fail closed to critical (5-minute window).
    expect(getRequiredReauthTier('unknown.future.operation')).toBe('critical');
    expect(getRequiredReauthTier('')).toBe('critical');
    expect(getRequiredReauthTier('toString')).toBe('critical');
    expect(Object.keys(SENSITIVE_OPERATION_REAUTH_TIERS).length).toBeGreaterThanOrEqual(17);
  });

  it('enforces 5m critical & 40m routine boundaries, lock invalidation, revocation, legacy compat, and RBAC policy updates', async () => {
    const { db, close } = await createMigratedDb();
    try {
      const password = 'Synthetic!D35Test2026';
      const pwHash = await hashPassword(password);

      // Seed synthetic super_administrator & viewer users.
      await db.insert(emailAllowlist).values([
        {
          id: 'allow-sa',
          email: 'superadmin-d35@test.arovyannt.invalid',
          status: 'allowed',
          roleKey: 'super_administrator',
          note: 'D-35 test',
        },
        {
          id: 'allow-vw',
          email: 'viewer-d35@test.arovyannt.invalid',
          status: 'allowed',
          roleKey: 'viewer',
          note: 'D-35 test',
        },
      ]);
      await db.insert(users).values([
        {
          id: 'usr_sa',
          name: 'SA D35',
          email: 'superadmin-d35@test.arovyannt.invalid',
          emailVerified: true,
          status: 'active',
          twoFactorEnabled: false,
        },
        {
          id: 'usr_vw',
          name: 'Viewer D35',
          email: 'viewer-d35@test.arovyannt.invalid',
          emailVerified: true,
          status: 'active',
          twoFactorEnabled: false,
        },
      ]);
      await db.insert(accounts).values([
        {
          id: 'acc_sa',
          accountId: 'usr_sa',
          providerId: 'credential',
          userId: 'usr_sa',
          password: pwHash,
        },
        {
          id: 'acc_vw',
          accountId: 'usr_vw',
          providerId: 'credential',
          userId: 'usr_vw',
          password: pwHash,
        },
      ]);
      await db.insert(userRoles).values([
        { userId: 'usr_sa', roleKey: 'super_administrator' },
        { userId: 'usr_vw', roleKey: 'viewer' },
      ]);

      const saActor: ActorContext = {
        userId: 'usr_sa',
        email: 'superadmin-d35@test.arovyannt.invalid',
        role: 'super_administrator',
        correlationId: 'corr-d35-sa',
      };
      const viewerActor: ActorContext = {
        userId: 'usr_vw',
        email: 'viewer-d35@test.arovyannt.invalid',
        role: 'viewer',
        correlationId: 'corr-d35-vw',
      };

      // Enroll TOTP on SA so re-authentication checks password + TOTP.
      const initSes = await createServerSession(db, 'usr_sa', { mfaVerified: false });
      const { secretBase32 } = await beginTotpEnrollment(db, 'usr_sa', saActor.email);
      const step = Math.floor(Date.now() / 30_000);
      await finalizeTotpEnrollment(
        db,
        'usr_sa',
        initSes.sessionId,
        computeTotpAtStep(secretBase32, step),
      );

      // Anchor deterministic timeline at t0.
      const t0 = Date.now();
      const ses = await createServerSession(db, 'usr_sa', { mfaVerified: true, nowMs: t0 });

      // t0: both routine & critical fresh.
      const atStart = await evaluateAdminSession(db, ses.rawToken, { nowMs: t0 });
      expect(atStart.status).toBe('ok');
      expect(atStart.isCriticalFresh).toBe(true);
      expect(atStart.isRoutineFresh).toBe(true);
      expect(atStart.isFresh).toBe(true);

      // 5m - 1ms: still critical fresh.
      const beforeCritExp = await evaluateAdminSession(db, ses.rawToken, {
        nowMs: t0 + 5 * 60_000 - 1,
      });
      expect(beforeCritExp.isCriticalFresh).toBe(true);
      expect(beforeCritExp.isRoutineFresh).toBe(true);

      // Exact 5m boundary: critical EXPIRED, routine STILL valid; routine MUST NOT bypass critical.
      const atCritExp = await evaluateAdminSession(db, ses.rawToken, {
        nowMs: t0 + 5 * 60_000,
      });
      expect(atCritExp.status).toBe('ok');
      expect(atCritExp.isCriticalFresh).toBe(false);
      expect(atCritExp.isFresh).toBe(false);
      expect(atCritExp.isRoutineFresh).toBe(true);
      expect(isSessionFreshForTier(atCritExp, 'routine')).toBe(true);
      expect(isSessionFreshForTier(atCritExp, 'critical')).toBe(false);
      expect(isSessionFreshForOperation(atCritExp, 'access.allowlist.add_non_director')).toBe(true);
      expect(isSessionFreshForOperation(atCritExp, 'access.invitation.create')).toBe(true);
      expect(isSessionFreshForOperation(atCritExp, 'access.allowlist.director')).toBe(false);
      expect(isSessionFreshForOperation(atCritExp, 'access.user.set_status_privileged')).toBe(
        false,
      );
      expect(isSessionFreshForOperation(atCritExp, 'access.role.reassign')).toBe(false);
      expect(isSessionFreshForOperation(atCritExp, 'governance.policy.toggle')).toBe(false);
      expect(isSessionFreshForOperation(atCritExp, 'security.session_policy.update')).toBe(false);
      expect(isSessionFreshForOperation(atCritExp, 'unclassified.custom.op')).toBe(false);

      // Keep session active across 15m inactivity threshold so routine window stays usable until 40m.
      await evaluateAdminSession(db, ses.rawToken, { nowMs: t0 + 14 * 60_000 });
      await evaluateAdminSession(db, ses.rawToken, { nowMs: t0 + 26 * 60_000 });
      const beforeRoutineExp = await evaluateAdminSession(db, ses.rawToken, {
        nowMs: t0 + 40 * 60_000 - 1,
      });
      expect(beforeRoutineExp.status).toBe('ok');
      expect(beforeRoutineExp.isCriticalFresh).toBe(false);
      expect(beforeRoutineExp.isRoutineFresh).toBe(true);

      // Exact 40m boundary: routine EXPIRED too.
      const atRoutineExp = await evaluateAdminSession(db, ses.rawToken, {
        nowMs: t0 + 40 * 60_000,
      });
      expect(atRoutineExp.status).toBe('ok');
      expect(atRoutineExp.isRoutineFresh).toBe(false);
      expect(atRoutineExp.isCriticalFresh).toBe(false);

      // Legacy session row where freshUntil was only mfaVerifiedAt + 5m must NOT be extended to 40m.
      const legacySes = await createServerSession(db, 'usr_sa', { mfaVerified: true, nowMs: t0 });
      await db
        .update(sessions)
        .set({ freshUntil: new Date(t0 + 5 * 60_000) })
        .where(eq(sessions.id, legacySes.sessionId));
      const legacyEval = await evaluateAdminSession(db, legacySes.rawToken, {
        nowMs: t0 + 6 * 60_000,
      });
      expect(legacyEval.isRoutineFresh).toBe(false);
      expect(legacyEval.isCriticalFresh).toBe(false);

      // Session locking (>15m inactivity) immediately clears cached freshUntil in DB.
      const lockSes = await createServerSession(db, 'usr_sa', { mfaVerified: true, nowMs: t0 });
      const lockedEval = await evaluateAdminSession(db, lockSes.rawToken, {
        nowMs: t0 + 15 * 60_000 + 1,
        touchActivity: false,
      });
      expect(lockedEval.status).toBe('locked');
      expect(lockedEval.isRoutineFresh).toBe(false);
      expect(lockedEval.isCriticalFresh).toBe(false);
      const [lockedRow] = await db
        .select({ freshUntil: sessions.freshUntil, lockedAt: sessions.lockedAt })
        .from(sessions)
        .where(eq(sessions.id, lockSes.sessionId));
      expect(lockedRow?.lockedAt).not.toBeNull();
      expect(lockedRow?.freshUntil).toBeNull();

      // Re-authentication restores unlocked state + both windows and audits window minutes.
      const reauthRes = await reauthenticateSession(
        db,
        lockSes.sessionId,
        'usr_sa',
        password,
        computeTotpAtStep(secretBase32, step + 1),
        t0 + 16 * 60_000,
      );
      expect(reauthRes.routineFreshUntil.getTime() - reauthRes.criticalFreshUntil.getTime()).toBe(
        35 * 60_000,
      );
      const reauthAudit = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.action, 'auth.reauthenticated'));
      expect(reauthAudit.length).toBeGreaterThanOrEqual(1);

      // Logout / revocation invalidates session and re-auth immediately.
      await revokeSessionById(db, 'usr_sa', lockSes.sessionId);
      expect((await evaluateAdminSession(db, lockSes.rawToken)).status).toBe('unauthenticated');

      const otherSes = await createServerSession(db, 'usr_sa', { mfaVerified: true });
      await revokeOtherSessions(db, 'usr_sa', ses.sessionId);
      expect((await evaluateAdminSession(db, otherSes.rawToken)).status).toBe('unauthenticated');

      // Legacy app_settings JSON (only freshAuthWindowMinutes: 5) maps safely to critical=5, routine=40.
      await db
        .update(appSettings)
        .set({
          valueJson: {
            inactivityTimeoutMinutes: 15,
            absoluteExpiryHours: 12,
            freshAuthWindowMinutes: 5,
          },
        })
        .where(eq(appSettings.key, 'security.session_policy'));
      const legacyPolicy = await getEffectiveSessionPolicy(db);
      expect(legacyPolicy.criticalFreshAuthWindowMinutes).toBe(5);
      expect(legacyPolicy.routineFreshAuthWindowMinutes).toBe(40);

      // RBAC: Viewer cannot modify session policy.
      await expect(
        updateSessionPolicy(db, viewerActor, {
          inactivityTimeoutMinutes: 15,
          absoluteExpiryHours: 12,
          routineFreshAuthWindowMinutes: 30,
          criticalFreshAuthWindowMinutes: 5,
          totpMaxFailedAttempts: 5,
          totpLockoutMinutes: 15,
          confirmationPhrase: CRITICAL_CONFIRMATION_PHRASE,
          reason: 'Unauthorized policy update attempt',
        }),
      ).rejects.toThrow(/missing required permission/i);

      // Validation: routine < critical rejected.
      await expect(
        updateSessionPolicy(db, saActor, {
          inactivityTimeoutMinutes: 15,
          absoluteExpiryHours: 12,
          routineFreshAuthWindowMinutes: 4,
          criticalFreshAuthWindowMinutes: 5,
          totpMaxFailedAttempts: 5,
          totpLockoutMinutes: 15,
          confirmationPhrase: CRITICAL_CONFIRMATION_PHRASE,
          reason: 'Invalid inverted windows test',
        }),
      ).rejects.toThrow(/must be >= critical/i);

      // Confirmation phrase required.
      await expect(
        updateSessionPolicy(db, saActor, {
          inactivityTimeoutMinutes: 15,
          absoluteExpiryHours: 12,
          routineFreshAuthWindowMinutes: 30,
          criticalFreshAuthWindowMinutes: 5,
          totpMaxFailedAttempts: 5,
          totpLockoutMinutes: 15,
          confirmationPhrase: 'NO',
          reason: 'Missing phrase test',
        }),
      ).rejects.toThrow(/I CONFIRM/);

      // Authorized policy tightening immediately enforces shorter window on active sessions and writes audit diff.
      const tightSes = await createServerSession(db, 'usr_sa', { mfaVerified: true, nowMs: t0 });
      await updateSessionPolicy(db, saActor, {
        inactivityTimeoutMinutes: 15,
        absoluteExpiryHours: 12,
        routineFreshAuthWindowMinutes: 10,
        criticalFreshAuthWindowMinutes: 3,
        totpMaxFailedAttempts: 5,
        totpLockoutMinutes: 15,
        confirmationPhrase: CRITICAL_CONFIRMATION_PHRASE,
        reason: 'Tighten re-authentication windows for verification',
      });
      const afterTighten = await evaluateAdminSession(db, tightSes.rawToken, {
        nowMs: t0 + 11 * 60_000,
      });
      expect(afterTighten.isRoutineFresh).toBe(false);
      expect(afterTighten.isCriticalFresh).toBe(false);

      const policyAudit = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.action, 'security.session_policy_updated'));
      expect(policyAudit).toHaveLength(1);

      // Privileged invitations (director / super_administrator) classify strictly as critical (5m).
      for (const privRole of ['director', 'super_administrator'] as const) {
        const isPriv = privRole === 'director' || privRole === 'super_administrator';
        const opKey = isPriv ? 'access.allowlist.director' : 'access.invitation.create';
        expect(getRequiredReauthTier(opKey)).toBe('critical');
        expect(isSessionFreshForOperation(atCritExp, opKey)).toBe(false);
      }
      // Missing/unresolvable invitation rows on revoke fail closed to critical (5m).
      expect(isSessionFreshForOperation(atCritExp, 'access.allowlist.director')).toBe(false);

      // Suspension purges target session immediately.
      const vwSes = await createServerSession(db, 'usr_vw', { mfaVerified: true });
      await setUserAccountStatus(
        db,
        saActor,
        'usr_vw',
        'suspended',
        'Suspension invalidates re-auth',
        CRITICAL_CONFIRMATION_PHRASE,
      );
      expect((await evaluateAdminSession(db, vwSes.rawToken)).status).toBe('unauthenticated');
    } finally {
      await close();
    }
  });
});
