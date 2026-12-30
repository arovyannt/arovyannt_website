import { desc, eq, or } from 'drizzle-orm';
import { listNotificationsForUser } from '@arovyannt/auth';
import {
  getDb,
  notificationAttempts,
  notificationEvents,
  notificationRecipients,
} from '@arovyannt/db';
import { AdminShell } from '../../../components/admin-shell';
import { NotificationsView } from '../../../components/notifications-view';
import { requireAdminPage } from '../../../lib/server-guard';

export const dynamic = 'force-dynamic';

export default async function NotificationsPage() {
  const session = await requireAdminPage('notifications:read');
  const db = await getDb();
  const inbox = await listNotificationsForUser(db, session.userId, session.email);
  const canManage = session.permissions.includes('notifications:manage');
  const canViewGlobalDeliveryLog = canManage && session.permissions.includes('audit:events:export');
  const canViewInvitationDeliveries =
    canManage && session.permissions.includes('access:invitations:manage');
  const canReadGovernance = session.permissions.includes('governance:requests:read');

  // Least-privilege delivery log scoping:
  // - Global log: `notifications:manage` + `audit:events:export` (Super Administrator only).
  // - Invitation + own attempts: `notifications:manage` + `access:invitations:manage` (Administrator).
  // - Personal attempts only: `notifications:manage` without global/invite scope (Director).
  const deliveryScope = canViewGlobalDeliveryLog
    ? 'global'
    : canViewInvitationDeliveries
      ? 'invitations_and_self'
      : canManage
        ? 'self'
        : 'none';

  const deliveryWhere = canViewGlobalDeliveryLog
    ? undefined
    : canViewInvitationDeliveries
      ? or(
          eq(notificationRecipients.recipientEmail, session.email.toLowerCase()),
          eq(notificationEvents.templateKey, 'auth.invitation_issued'),
        )
      : eq(notificationRecipients.recipientEmail, session.email.toLowerCase());

  const deliveryLog = canManage
    ? await db
        .select({
          attemptId: notificationAttempts.id,
          recipientId: notificationRecipients.id,
          recipientEmail: notificationRecipients.recipientEmail,
          channel: notificationRecipients.channel,
          title: notificationEvents.title,
          templateKey: notificationEvents.templateKey,
          attemptNumber: notificationAttempts.attemptNumber,
          status: notificationAttempts.status,
          provider: notificationAttempts.provider,
          errorSummary: notificationAttempts.errorSummary,
          attemptedAtUtc: notificationAttempts.attemptedAtUtc,
        })
        .from(notificationAttempts)
        .innerJoin(
          notificationRecipients,
          eq(notificationAttempts.recipientId, notificationRecipients.id),
        )
        .innerJoin(
          notificationEvents,
          eq(notificationRecipients.notificationEventId, notificationEvents.id),
        )
        .where(deliveryWhere)
        .orderBy(desc(notificationAttempts.attemptedAtUtc))
        .limit(40)
    : [];

  return (
    <AdminShell user={session}>
      <NotificationsView
        canManage={canManage}
        deliveryScope={deliveryScope}
        canReadGovernance={canReadGovernance}
        initialInbox={inbox.items.map((item) => ({
          recipientId: item.recipientId,
          eventId: item.eventId,
          templateKey: item.templateKey,
          severity: item.severity,
          title: item.title,
          body: item.body,
          resourceType: item.resourceType,
          resourceId: item.resourceId,
          resourceStatus: item.resourceStatus,
          requestDeadlock: item.requestDeadlock,
          readAtUtc: item.readAtUtc?.toISOString() ?? null,
          createdAtUtc: item.createdAtUtc.toISOString(),
        }))}
        initialUnread={inbox.unreadCount}
        initialDeliveryLog={deliveryLog.map((d) => ({
          ...d,
          attemptedAtUtc: d.attemptedAtUtc.toISOString(),
        }))}
      />
    </AdminShell>
  );
}
