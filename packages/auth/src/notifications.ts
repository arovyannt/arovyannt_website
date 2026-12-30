import 'server-only';
import { and, desc, eq, isNull, or, sql } from 'drizzle-orm';
import {
  NotificationChannelSchema,
  type NotificationChannel,
  type NotificationSeverity,
} from '@arovyannt/contracts';
import {
  approvalRequests,
  emailAllowlist,
  notificationAttempts,
  notificationEvents,
  notificationRecipients,
  userRoles,
  users,
  type AppDb,
} from '@arovyannt/db';
import { createCorrelationId, redactRecord } from '@arovyannt/utils';
import { getEmailProvider, type EmailProvider, type EmailSendResult } from './email';

export interface NotificationTarget {
  userId?: string | null;
  email: string;
}

export interface EnqueueNotificationInput {
  dedupKey: string;
  templateKey: string;
  severity?: NotificationSeverity;
  title: string;
  /** Safe redacted message persisted in `notification_events` (NEVER include raw tokens/URLs). */
  body: string;
  /** Optional non-persisted email body sent ONLY to the email transport (e.g., Resend). */
  emailText?: string;
  /** Optional non-persisted HTML email body sent ONLY to the email transport. */
  emailHtml?: string;
  actorId?: string;
  resourceType?: string;
  resourceId?: string;
  correlationId?: string;
  containsCustomerPii?: boolean;
  payload?: Record<string, unknown>;
  channels?: NotificationChannel[];
  recipients: NotificationTarget[];
}

/**
 * Transactional notification outbox with deduplication, retry tracking, and
 * strict Telegram PII rejection (M04: in-app + local/Resend email; Telegram stubbed for M12).
 */
export async function enqueueNotification(
  db: AppDb,
  input: EnqueueNotificationInput,
  emailProvider?: EmailProvider,
): Promise<{
  eventId: string;
  deduplicated: boolean;
  recipientCount: number;
  emailResult?: EmailSendResult;
}> {
  const channels = input.channels ?? ['in_app', 'email'];
  const containsCustomerPii = input.containsCustomerPii ?? false;

  for (const ch of channels) {
    NotificationChannelSchema.parse(ch);
    if (ch === 'telegram' && containsCustomerPii) {
      throw new Error('Sensitive customer data must never be dispatched to Telegram.');
    }
  }

  const [existing] = await db
    .select({ id: notificationEvents.id, eventId: notificationEvents.eventId })
    .from(notificationEvents)
    .where(eq(notificationEvents.dedupKey, input.dedupKey))
    .limit(1);

  if (existing) {
    return { eventId: existing.eventId, deduplicated: true, recipientCount: 0 };
  }

  const dbId = `ntf_${crypto.randomUUID().replace(/-/g, '')}`;
  const eventId = `evt_${crypto.randomUUID().replace(/-/g, '')}`;
  const correlationId = input.correlationId ?? createCorrelationId();
  const safePayload = input.payload ? redactRecord(input.payload) : {};

  await db.insert(notificationEvents).values({
    id: dbId,
    eventId,
    dedupKey: input.dedupKey,
    templateKey: input.templateKey,
    severity: input.severity ?? 'info',
    title: input.title,
    body: input.body,
    actorId: input.actorId ?? null,
    resourceType: input.resourceType ?? null,
    resourceId: input.resourceId ?? null,
    correlationId,
    containsCustomerPii,
    payloadJson: safePayload,
  });

  const provider = emailProvider ?? getEmailProvider();
  let recipientCount = 0;
  let emailResult: EmailSendResult | undefined;

  for (const target of input.recipients) {
    const email = target.email.trim().toLowerCase();
    for (const channel of channels) {
      const recId = `nrc_${crypto.randomUUID().replace(/-/g, '')}`;
      await db
        .insert(notificationRecipients)
        .values({
          id: recId,
          notificationEventId: dbId,
          recipientUserId: target.userId ?? null,
          recipientEmail: email,
          channel,
        })
        .onConflictDoNothing();
      recipientCount++;

      const attId = `nat_${crypto.randomUUID().replace(/-/g, '')}`;
      if (channel === 'in_app') {
        await db.insert(notificationAttempts).values({
          id: attId,
          recipientId: recId,
          attemptNumber: 1,
          status: 'delivered',
          provider: 'in_app',
        });
      } else if (channel === 'email') {
        const res = await provider.send({
          to: email,
          subject: input.title,
          text: input.emailText ?? input.body,
          ...(input.emailHtml ? { html: input.emailHtml } : {}),
        });
        emailResult = res;
        await db.insert(notificationAttempts).values({
          id: attId,
          recipientId: recId,
          attemptNumber: 1,
          status: res.status,
          provider: res.provider,
          externalMessageId: res.externalMessageId ?? null,
          errorSummary: res.errorSummary ?? null,
          nextRetryAtUtc: res.status === 'failed' ? new Date(Date.now() + 5 * 60 * 1000) : null,
        });
      } else {
        // Telegram Sentinel automation is M12 scope; record suppressed stub safely.
        await db.insert(notificationAttempts).values({
          id: attId,
          recipientId: recId,
          attemptNumber: 1,
          status: 'suppressed',
          provider: 'telegram_stub',
          errorSummary: 'Telegram Sentinel deferred to M12.',
        });
      }
    }
  }

  return { eventId, deduplicated: false, recipientCount, ...(emailResult ? { emailResult } : {}) };
}

/**
 * Resolves peer directors (active + allowlisted, excluding actorId) for governance alerts.
 */
export async function resolvePeerDirectors(
  db: AppDb,
  excludeUserId: string,
): Promise<NotificationTarget[]> {
  const allowlisted = await db
    .select({ email: emailAllowlist.email })
    .from(emailAllowlist)
    .where(and(eq(emailAllowlist.status, 'allowed'), eq(emailAllowlist.roleKey, 'director')));

  const directorRoleRows = await db
    .select({ userId: userRoles.userId })
    .from(userRoles)
    .where(eq(userRoles.roleKey, 'director'));
  const directorUserIds = new Set(directorRoleRows.map((r) => r.userId));

  const activeUsers = await db
    .select({ id: users.id, email: users.email, status: users.status })
    .from(users)
    .where(eq(users.status, 'active'));

  const userByEmail = new Map(activeUsers.map((u) => [u.email.toLowerCase(), u]));
  const targets: NotificationTarget[] = [];

  for (const row of allowlisted) {
    const email = row.email.toLowerCase();
    const matched = userByEmail.get(email);
    if (matched && !directorUserIds.has(matched.id)) continue;
    if (matched && matched.id === excludeUserId) continue;
    targets.push({ userId: matched?.id ?? null, email });
  }

  return targets;
}

/**
 * Lightweight unread-count query for sidebar/header badges and overview metrics.
 * Mirrors `listNotificationsForUser`'s orphaned approval-request exclusion without
 * fetching full inbox rows or issuing write-backfills on unrelated pages.
 */
export async function countUnreadNotificationsForUser(
  db: AppDb,
  userEmail: string,
): Promise<number> {
  const normalized = userEmail.toLowerCase();
  const validResourceFilter = or(
    sql`${notificationEvents.resourceType} IS DISTINCT FROM 'approval_request'`,
    sql`${approvalRequests.id} IS NOT NULL`,
  );

  const [unreadRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(notificationRecipients)
    .innerJoin(
      notificationEvents,
      eq(notificationRecipients.notificationEventId, notificationEvents.id),
    )
    .leftJoin(
      approvalRequests,
      and(
        eq(notificationEvents.resourceType, 'approval_request'),
        eq(notificationEvents.resourceId, approvalRequests.id),
      ),
    )
    .where(
      and(
        eq(notificationRecipients.recipientEmail, normalized),
        eq(notificationRecipients.channel, 'in_app'),
        isNull(notificationRecipients.readAtUtc),
        validResourceFilter,
      ),
    );

  return Number(unreadRow?.count ?? 0);
}

export async function listNotificationsForUser(db: AppDb, userId: string, userEmail: string) {
  const normalized = userEmail.toLowerCase();
  const validResourceFilter = or(
    sql`${notificationEvents.resourceType} IS DISTINCT FROM 'approval_request'`,
    sql`${approvalRequests.id} IS NOT NULL`,
  );

  const [rows, unreadCount] = await Promise.all([
    db
      .select({
        recipientId: notificationRecipients.id,
        channel: notificationRecipients.channel,
        readAtUtc: notificationRecipients.readAtUtc,
        eventId: notificationEvents.eventId,
        templateKey: notificationEvents.templateKey,
        severity: notificationEvents.severity,
        title: notificationEvents.title,
        body: notificationEvents.body,
        resourceType: notificationEvents.resourceType,
        resourceId: notificationEvents.resourceId,
        resourceStatus: approvalRequests.status,
        requestType: approvalRequests.requestType,
        requestDeadlock: approvalRequests.deadlockState,
        createdAtUtc: notificationEvents.createdAtUtc,
      })
      .from(notificationRecipients)
      .innerJoin(
        notificationEvents,
        eq(notificationRecipients.notificationEventId, notificationEvents.id),
      )
      .leftJoin(
        approvalRequests,
        and(
          eq(notificationEvents.resourceType, 'approval_request'),
          eq(notificationEvents.resourceId, approvalRequests.id),
        ),
      )
      .where(
        and(
          eq(notificationRecipients.recipientEmail, normalized),
          eq(notificationRecipients.channel, 'in_app'),
          validResourceFilter,
        ),
      )
      .orderBy(desc(notificationEvents.createdAtUtc))
      .limit(50),
    countUnreadNotificationsForUser(db, normalized),
  ]);

  // Backfill recipientUserId lazily if recipient matched after account creation.
  void db
    .update(notificationRecipients)
    .set({ recipientUserId: userId })
    .where(
      and(
        eq(notificationRecipients.recipientEmail, normalized),
        isNull(notificationRecipients.recipientUserId),
      ),
    )
    .catch(() => {});

  return {
    items: rows,
    unreadCount,
  };
}

export async function markNotificationRead(
  db: AppDb,
  recipientId: string,
  userEmail: string,
): Promise<boolean> {
  const updated = await db
    .update(notificationRecipients)
    .set({ readAtUtc: new Date() })
    .where(
      and(
        eq(notificationRecipients.id, recipientId),
        eq(notificationRecipients.recipientEmail, userEmail.toLowerCase()),
      ),
    )
    .returning({ id: notificationRecipients.id });
  return updated.length > 0;
}

export async function retryNotificationEmail(
  db: AppDb,
  recipientId: string,
  emailProvider?: EmailProvider,
): Promise<{ status: string; attemptNumber: number }> {
  const [row] = await db
    .select({
      recipientEmail: notificationRecipients.recipientEmail,
      templateKey: notificationEvents.templateKey,
      title: notificationEvents.title,
      body: notificationEvents.body,
    })
    .from(notificationRecipients)
    .innerJoin(
      notificationEvents,
      eq(notificationRecipients.notificationEventId, notificationEvents.id),
    )
    .where(
      and(eq(notificationRecipients.id, recipientId), eq(notificationRecipients.channel, 'email')),
    )
    .limit(1);

  if (!row) {
    throw new Error('Email notification recipient not found.');
  }

  if (row.templateKey === 'auth.invitation_issued' || row.templateKey === 'auth.password_reset') {
    throw new Error(
      'Token-bearing emails cannot be retried from stored logs. Reissue the invitation or request a fresh password reset.',
    );
  }

  const [countRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(notificationAttempts)
    .where(eq(notificationAttempts.recipientId, recipientId));

  const attemptNumber = Number(countRow?.count ?? 0) + 1;
  const provider = emailProvider ?? getEmailProvider();
  const res = await provider.send({
    to: row.recipientEmail,
    subject: row.title,
    text: row.body,
  });

  await db.insert(notificationAttempts).values({
    id: `nat_${crypto.randomUUID().replace(/-/g, '')}`,
    recipientId,
    attemptNumber,
    status: res.status,
    provider: res.provider,
    externalMessageId: res.externalMessageId ?? null,
    errorSummary: res.errorSummary ?? null,
    nextRetryAtUtc: res.status === 'failed' ? new Date(Date.now() + 15 * 60 * 1000) : null,
  });

  return { status: res.status, attemptNumber };
}
