import { and, eq, isNull, sql } from 'drizzle-orm';
import { listSessionsForUser } from '@arovyannt/auth';
import { SESSION_POLICY } from '@arovyannt/contracts';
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

  const [activeSessions, recoveryRow] = await Promise.all([
    listSessionsForUser(db, session.userId),
    db
      .select({ remaining: sql<number>`count(*)::int` })
      .from(mfaRecoveryCodes)
      .where(and(eq(mfaRecoveryCodes.userId, session.userId), isNull(mfaRecoveryCodes.usedAt))),
  ]);

  return (
    <AdminShell user={session}>
      <SecurityView
        initialData={{
          email: session.email,
          twoFactorEnabled: Boolean(guard.twoFactorEnabled),
          isFresh: session.isFresh,
          unusedRecoveryCodes: Number(recoveryRow[0]?.remaining ?? 0),
          googleConfigured: runtime.googleConfigured,
          policy: {
            inactivityMinutes: Math.round(SESSION_POLICY.inactivityTimeoutMs / 60_000),
            absoluteExpiryHours: Math.round(SESSION_POLICY.absoluteExpiryMs / 3_600_000),
            freshAuthMinutes: Math.round(SESSION_POLICY.freshAuthWindowMs / 60_000),
            totpMaxFailedAttempts: SESSION_POLICY.totpMaxFailedAttempts,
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
