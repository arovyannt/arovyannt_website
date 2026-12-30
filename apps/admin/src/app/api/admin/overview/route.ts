import { desc, eq, sql } from 'drizzle-orm';
import { type NextRequest } from 'next/server';
import { getOperatingMode, listNotificationsForUser } from '@arovyannt/auth';
import {
  approvalRequests,
  auditEvents,
  checkDatabaseReadiness,
  emailAllowlist,
  getAdminRuntimeEnv,
  invitations,
  users,
} from '@arovyannt/db';
import { apiError, apiOk, requireApiAuth } from '../../../../lib/admin-context';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const isPoll = req.nextUrl.searchParams.get('poll') === '1';
    const { db, actor, guard } = await requireApiAuth(req, {
      permission: 'admin:overview:read',
      touchActivity: !isPoll,
    });

    const perms = guard.permissions ?? new Set();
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
      notifications,
      operatingMode,
      dbStatus,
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
      canReadNotifications
        ? listNotificationsForUser(db, actor.userId, actor.email)
        : Promise.resolve(null),
      canReadGovernance ? getOperatingMode(db) : Promise.resolve(null),
      checkDatabaseReadiness(),
    ]);

    let accounts: {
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
      accounts = {
        registeredUsers: userBreakdown.length,
        activeReadyUsers,
        pendingMfaUsers,
        suspendedUsers,
        revokedAccessUsers,
      };
    }

    let allowlist: { allowed: number; revoked: number } | null = null;
    if (allowlistBreakdown) {
      let allowed = 0;
      let revoked = 0;
      for (const row of allowlistBreakdown) {
        if (row.status === 'allowed') allowed += Number(row.count ?? 0);
        if (row.status === 'revoked') revoked += Number(row.count ?? 0);
      }
      allowlist = { allowed, revoked };
    }

    const runtime = getAdminRuntimeEnv();

    return apiOk({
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
        accounts,
        allowlist,
        pendingInvitations: pendingInvitesRow ? Number(pendingInvitesRow[0]?.count ?? 0) : null,
        pendingApprovals: pendingApprovalsRow ? Number(pendingApprovalsRow[0]?.count ?? 0) : null,
        auditEventsTotal: auditCountRow ? Number(auditCountRow[0]?.count ?? 0) : null,
        unreadNotifications: notifications ? notifications.unreadCount : null,
      },
      operatingMode,
      dbStatus,
      emailProvider: runtime.emailProvider,
      recentAudit,
      session: {
        userId: actor.userId,
        email: actor.email,
        name: guard.name ?? actor.email,
        roles: guard.roles ?? [],
        permissions: Array.from(perms),
        isFresh: Boolean(guard.isCriticalFresh),
        isRoutineFresh: Boolean(guard.isRoutineFresh),
        isCriticalFresh: Boolean(guard.isCriticalFresh),
        twoFactorEnabled: Boolean(guard.twoFactorEnabled),
      },
    });
  } catch (err) {
    return apiError(err);
  }
}
