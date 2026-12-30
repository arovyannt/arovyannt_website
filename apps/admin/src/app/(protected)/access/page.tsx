import { desc } from 'drizzle-orm';
import {
  emailAllowlist,
  getAdminRuntimeEnv,
  getDb,
  invitations,
  permissions,
  userPermissions,
  userRoles,
  users,
} from '@arovyannt/db';
import { AccessView } from '../../../components/access-view';
import { AdminShell } from '../../../components/admin-shell';
import { requireAdminPage } from '../../../lib/server-guard';

export const dynamic = 'force-dynamic';

export default async function AccessPage() {
  const session = await requireAdminPage('access:users:read');
  const db = await getDb();
  const runtime = getAdminRuntimeEnv();
  const perms = new Set(session.permissions);

  const canReadAllowlist = perms.has('access:allowlist:read');
  const canManageAllowlist = perms.has('access:allowlist:manage');
  const canReadInvitations = perms.has('access:invitations:read');
  const canManageInvitations = perms.has('access:invitations:manage');
  const canSuspendUsers = perms.has('access:users:suspend');
  const canManageRoles = perms.has('access:roles:manage');

  const [allowRows, inviteRows, userRows, permRows, userRoleRows, overrideRows] = await Promise.all(
    [
      canReadAllowlist || canManageAllowlist || canManageInvitations
        ? db.select().from(emailAllowlist).orderBy(desc(emailAllowlist.createdAt))
        : Promise.resolve([]),
      canReadInvitations || canManageInvitations
        ? db
            .select({
              id: invitations.id,
              email: invitations.email,
              roleKey: invitations.roleKey,
              status: invitations.status,
              expiresAt: invitations.expiresAt,
              acceptedAt: invitations.acceptedAt,
              createdAt: invitations.createdAt,
            })
            .from(invitations)
            .orderBy(desc(invitations.createdAt))
        : Promise.resolve([]),
      db
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          status: users.status,
          twoFactorEnabled: users.twoFactorEnabled,
          lastActivityAt: users.lastActivityAt,
        })
        .from(users)
        .orderBy(desc(users.createdAt)),
      canManageRoles ? db.select().from(permissions) : Promise.resolve([]),
      db.select().from(userRoles),
      canManageRoles ? db.select().from(userPermissions) : Promise.resolve([]),
    ],
  );

  const allowByEmail = new Map(allowRows.map((a) => [a.email.toLowerCase(), a.status]));

  return (
    <AdminShell user={session}>
      <AccessView
        initialData={{
          currentUserId: session.userId,
          isFresh: session.isCriticalFresh,
          isRoutineFresh: session.isRoutineFresh,
          isCriticalFresh: session.isCriticalFresh,
          freshAuthPolicy: session.freshAuthPolicy,
          isProduction: runtime.appEnv === 'production',
          capabilities: {
            canReadAllowlist,
            canManageAllowlist,
            canReadInvitations,
            canManageInvitations,
            canSuspendUsers,
            canManageRoles,
          },
          allowlist: allowRows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
          invitations: inviteRows.map((r) => ({
            ...r,
            expiresAt: r.expiresAt.toISOString(),
            acceptedAt: r.acceptedAt?.toISOString() ?? null,
            createdAt: r.createdAt.toISOString(),
          })),
          users: userRows.map((u) => {
            const allowStatus = allowByEmail.get(u.email.toLowerCase()) ?? 'unknown';
            const readinessStatus =
              u.status === 'suspended'
                ? 'suspended'
                : allowStatus === 'revoked'
                  ? 'allowlist_revoked'
                  : u.twoFactorEnabled
                    ? 'active_ready'
                    : 'pending_mfa';
            return {
              ...u,
              allowlistStatus: allowStatus,
              readinessStatus,
              lastActivityAt: u.lastActivityAt?.toISOString() ?? null,
              roles: userRoleRows.filter((ur) => ur.userId === u.id).map((ur) => ur.roleKey),
              overrides: overrideRows
                .filter((ov) => ov.userId === u.id)
                .map((ov) => ({
                  permissionKey: ov.permissionKey,
                  effect: ov.effect,
                  reason: ov.reason,
                })),
            };
          }),
          permissions: permRows.map((p) => ({
            key: p.key,
            label: p.label,
            category: p.category,
          })),
        }}
      />
    </AdminShell>
  );
}
