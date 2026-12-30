import { desc, eq, or } from 'drizzle-orm';
import { type NextRequest } from 'next/server';
import { z } from 'zod';
import {
  listNotificationsForUser,
  markNotificationRead,
  retryNotificationEmail,
} from '@arovyannt/auth';
import { notificationAttempts, notificationEvents, notificationRecipients } from '@arovyannt/db';
import { AppError } from '@arovyannt/utils';
import { apiError, apiOk, assertGuardAccess, requireApiAuth } from '../../../../lib/admin-context';

export const dynamic = 'force-dynamic';

const NotificationMutationSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('mark_read'),
    recipientId: z.string().min(1).max(128),
  }),
  z.object({
    action: z.literal('retry_email'),
    recipientId: z.string().min(1).max(128),
  }),
]);

export async function GET(req: NextRequest) {
  try {
    const isPoll = req.nextUrl.searchParams.get('poll') === '1';
    const { db, actor, guard } = await requireApiAuth(req, {
      permission: 'notifications:read',
      touchActivity: !isPoll,
    });

    const inbox = await listNotificationsForUser(db, actor.userId, actor.email);
    const canManage = Boolean(guard.permissions?.has('notifications:manage'));
    const canViewGlobalDeliveryLog =
      canManage && Boolean(guard.permissions?.has('audit:events:export'));
    const canViewInvitationDeliveries =
      canManage && Boolean(guard.permissions?.has('access:invitations:manage'));

    let deliveryLog: Array<{
      attemptId: string;
      recipientId: string;
      recipientEmail: string;
      channel: string;
      title: string;
      templateKey: string;
      attemptNumber: number;
      status: string;
      provider: string;
      errorSummary: string | null;
      attemptedAtUtc: Date;
    }> = [];

    if (canManage) {
      const deliveryWhere = canViewGlobalDeliveryLog
        ? undefined
        : canViewInvitationDeliveries
          ? or(
              eq(notificationRecipients.recipientEmail, actor.email.toLowerCase()),
              eq(notificationEvents.templateKey, 'auth.invitation_issued'),
            )
          : eq(notificationRecipients.recipientEmail, actor.email.toLowerCase());

      deliveryLog = await db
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
        .limit(40);
    }

    return apiOk({
      inbox: inbox.items,
      unreadCount: inbox.unreadCount,
      deliveryLog,
    });
  } catch (err) {
    return apiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { db, actor, guard } = await requireApiAuth(req, { permission: 'notifications:read' });
    const parsed = NotificationMutationSchema.safeParse(await req.json());
    if (!parsed.success) {
      throw new AppError({
        code: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message ?? 'Invalid notification request.',
        statusCode: 400,
      });
    }

    if (parsed.data.action === 'mark_read') {
      const ok = await markNotificationRead(db, parsed.data.recipientId, actor.email);
      return apiOk({ markedRead: ok });
    }

    await assertGuardAccess(db, guard, actor, {
      permission: 'notifications:manage',
    });
    const canRetryGlobal = Boolean(guard.permissions?.has('audit:events:export'));
    if (!canRetryGlobal) {
      const [targetRec] = await db
        .select({ recipientEmail: notificationRecipients.recipientEmail })
        .from(notificationRecipients)
        .where(eq(notificationRecipients.id, parsed.data.recipientId))
        .limit(1);
      if (!targetRec || targetRec.recipientEmail.toLowerCase() !== actor.email.toLowerCase()) {
        throw new AppError({
          code: 'FORBIDDEN',
          message: 'Global email retries require elevated delivery-log authorization.',
          statusCode: 403,
        });
      }
    }
    const res = await retryNotificationEmail(db, parsed.data.recipientId);
    return apiOk(res);
  } catch (err) {
    return apiError(err);
  }
}
