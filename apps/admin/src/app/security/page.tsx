import { and, eq, isNull, sql } from 'drizzle-orm';
import { getEffectiveSessionPolicy, listSessionsForUser } from '@arovyannt/auth';
import { getAdminRuntimeEnv, getDb, mfaRecoveryCodes } from '@arovyannt/db';
import { AdminShell } from '../../components/admin-shell';
import { SecurityView } from '../../components/security-view';
import { getAdminGuard } from '../../lib/admin-context';
import { requireAdminPage } from '../../lib/server-guard';

export const dynamic = 'force-dynamic';

export default async function SecurityPage() {
  const session = await requireAdminPage('settings:security:manage');
  const guard = await getAdminGuard({ touchActivity: false });
  const db = await getDb();
  const runtime = getAdminRuntimeEnv();

  const [activeSessions, recoveryRow, policy] = await Promise.all([
    listSessionsForUser(db, session.userId),
    db
      .select({ remaining: sql<number>`count(*)::int` })
      .from(mfaRecoveryCodes)
      .where(and(eq(mfaRecoveryCodes.userId, session.userId), isNull(mfaRecoveryCodes.usedAt))),
    getEffectiveSessionPolicy(db),
  ]);

  return (
    <AdminShell user={session}>
      <SecurityView
        initialData={{
          email: session.email,
          twoFactorEnabled: Boolean(guard.twoFactorEnabled),
          isFresh: session.isCriticalFresh,
          isRoutineFresh: session.isRoutineFresh,
          isCriticalFresh: session.isCriticalFresh,
          canManagePolicy: session.permissions.includes('governance:policies:manage'),
          unusedRecoveryCodes: Number(recoveryRow[0]?.remaining ?? 0),
          googleConfigured: runtime.googleConfigured,
          policy: {
            inactivityMinutes: policy.inactivityTimeoutMinutes,
            absoluteExpiryHours: policy.absoluteExpiryHours,
            routineFreshAuthMinutes: policy.routineFreshAuthWindowMinutes,
            criticalFreshAuthMinutes: policy.criticalFreshAuthWindowMinutes,
            freshAuthMinutes: policy.criticalFreshAuthWindowMinutes,
            totpMaxFailedAttempts: policy.totpMaxFailedAttempts,
            totpLockoutMinutes: policy.totpLockoutMinutes,
          },
          sessions: activeSessions.map((s) => ({
            id: s.id,
            ipAddress: s.ipAddress,
            userAgent: s.userAgent,
            createdAt: s.createdAt.toISOString(),
            lastActiveAt: s.lastActiveAt.toISOString(),
            expiresAt: s.expiresAt.toISOString(),
            lockedAt: s.lockedAt?.toISOString() ?? null,
            mfaVerifiedAt: s.mfaVerifiedAt?.toISOString() ?? null,
            isCurrent: s.id === guard.sessionId,
          })),
        }}
      />
    </AdminShell>
  );
}
