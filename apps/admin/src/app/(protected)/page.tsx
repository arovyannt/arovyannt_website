import { desc, eq, sql } from 'drizzle-orm';
import { getOperatingMode } from '@arovyannt/auth';
import {
  approvalRequests,
  auditEvents,
  emailAllowlist,
  getAdminRuntimeEnv,
  getDb,
  invitations,
  users,
} from '@arovyannt/db';
import { AdminShell } from '../../components/admin-shell';
import { OverviewView } from '../../components/overview-view';
import { requireAdminPage } from '../../lib/server-guard';

export const dynamic = 'force-dynamic';

export default async function AdminHomePage({
  searchParams,
}: {
  searchParams: Promise<{ denied?: string }>;
}) {
  const session = await requireAdminPage('admin:overview:read');
  const params = await searchParams;
  const db = await getDb();
  const runtime = getAdminRuntimeEnv();
  const perms = new Set(session.permissions);

  const canReadUsers = perms.has('access:users:read');
  const canReadAllowlist = perms.has('access:allowlist:read');
  const canReadInvitations = perms.has('access:invitations:read');
  const canReadGovernance = perms.has('governance:requests:read');
  const canReadAudit = perms.has('audit:events:read');
  const canReadNotifications = perms.has('notifications:read');

  const [
    userBreakdown,
    allowlistBreakdown,
    pendingInvitesRow,
    pendingApprovalsRow,
    auditCountRow,
    recentAudit,
    operatingMode,
  ] = await Promise.all([
    canReadUsers
      ? db
          .select({
            status: users.status,
            twoFactorEnabled: users.twoFactorEnabled,
            allowStatus: emailAllowlist.status,
          })
          .from(users)
          .leftJoin(emailAllowlist, sql`lower(${users.email}) = lower(${emailAllowlist.email})`)
      : Promise.resolve(null),
    canReadAllowlist
      ? db
          .select({
            status: emailAllowlist.status,
            count: sql<number>`count(*)::int`,
          })
          .from(emailAllowlist)
          .groupBy(emailAllowlist.status)
      : Promise.resolve(null),
    canReadInvitations
      ? db
          .select({ count: sql<number>`count(*)::int` })
          .from(invitations)
          .where(eq(invitations.status, 'pending'))
      : Promise.resolve(null),
    canReadGovernance
      ? db
          .select({ count: sql<number>`count(*)::int` })
          .from(approvalRequests)
          .where(eq(approvalRequests.status, 'pending'))
      : Promise.resolve(null),
    canReadAudit
      ? db.select({ count: sql<number>`count(*)::int` }).from(auditEvents)
      : Promise.resolve(null),
    canReadAudit
      ? db
          .select({
            id: auditEvents.id,
            occurredAtUtc: auditEvents.occurredAtUtc,
            actorId: auditEvents.actorId,
            category: auditEvents.category,
            action: auditEvents.action,
            outcome: auditEvents.outcome,
            entityType: auditEvents.entityType,
            entityId: auditEvents.entityId,
          })
          .from(auditEvents)
          .orderBy(desc(auditEvents.occurredAtUtc), desc(auditEvents.id))
          .limit(6)
      : Promise.resolve(null),
    canReadGovernance ? getOperatingMode(db) : Promise.resolve(null),
  ]);
  // `getDb()` verified environment identity and live queries above succeeded on PostgreSQL.
  const dbStatus = 'ok' as const;

  let accountMetrics: {
    registeredUsers: number;
    activeReadyUsers: number;
    pendingMfaUsers: number;
    suspendedUsers: number;
    revokedAccessUsers: number;
  } | null = null;
  if (userBreakdown) {
    let activeReadyUsers = 0;
    let pendingMfaUsers = 0;
    let suspendedUsers = 0;
    let revokedAccessUsers = 0;
    for (const row of userBreakdown) {
      if (row.status === 'suspended') {
        suspendedUsers++;
      } else if (row.allowStatus !== 'allowed') {
        revokedAccessUsers++;
      } else if (row.twoFactorEnabled) {
        activeReadyUsers++;
      } else {
        pendingMfaUsers++;
      }
    }
    accountMetrics = {
      registeredUsers: userBreakdown.length,
      activeReadyUsers,
      pendingMfaUsers,
      suspendedUsers,
      revokedAccessUsers,
    };
  }

  let allowlistMetrics: { allowed: number; revoked: number } | null = null;
  if (allowlistBreakdown) {
    let allowed = 0;
    let revoked = 0;
    for (const row of allowlistBreakdown) {
      if (row.status === 'allowed') allowed += Number(row.count ?? 0);
      if (row.status === 'revoked') revoked += Number(row.count ?? 0);
    }
    allowlistMetrics = { allowed, revoked };
  }

  return (
    <AdminShell user={session}>
      <OverviewView
        accessDenied={params.denied === '1'}
        data={{
          capabilities: {
            canReadUsers,
            canReadAllowlist,
            canReadInvitations,
            canReadGovernance,
            canReadAudit,
            canReadNotifications,
          },
          isProduction: runtime.appEnv === 'production',
          metrics: {
            accounts: accountMetrics,
            allowlist: allowlistMetrics,
            pendingInvitations: pendingInvitesRow ? Number(pendingInvitesRow[0]?.count ?? 0) : null,
            pendingApprovals: pendingApprovalsRow
              ? Number(pendingApprovalsRow[0]?.count ?? 0)
              : null,
            auditEventsTotal: auditCountRow ? Number(auditCountRow[0]?.count ?? 0) : null,
            unreadNotifications: canReadNotifications ? session.unreadCount : null,
          },
          operatingMode,
          dbStatus,
          emailProvider: runtime.emailProvider,
          recentAudit: recentAudit
            ? recentAudit.map((r) => ({
                ...r,
                occurredAtUtc: r.occurredAtUtc.toISOString(),
              }))
            : null,
        }}
      />
    </AdminShell>
  );
}
