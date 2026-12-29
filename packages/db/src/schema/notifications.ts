import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { users } from './auth';

/**
 * Transactional notification outbox, recipients, read state, and delivery attempts.
 * Requirement refs: 13-M04, 13-M08, 13-M09, 13-M10, 15-M07.
 */

export const notificationEvents = pgTable(
  'notification_events',
  {
    id: text('id').primaryKey(),
    eventId: text('event_id').notNull(),
    dedupKey: text('dedup_key').notNull(),
    templateKey: text('template_key').notNull(),
    severity: text('severity', { enum: ['info', 'warning', 'critical'] })
      .notNull()
      .default('info'),
    title: text('title').notNull(),
    body: text('body').notNull(),
    actorId: text('actor_id'),
    resourceType: text('resource_type'),
    resourceId: text('resource_id'),
    correlationId: text('correlation_id').notNull(),
    containsCustomerPii: boolean('contains_customer_pii').notNull().default(false),
    payloadJson: jsonb('payload_json').$type<Record<string, unknown>>().notNull(),
    createdAtUtc: timestamp('created_at_utc', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('notification_events_event_id_idx').on(table.eventId),
    uniqueIndex('notification_events_dedup_key_idx').on(table.dedupKey),
    index('notification_events_created_idx').on(table.createdAtUtc),
    check('notification_severity_check', sql`${table.severity} IN ('info', 'warning', 'critical')`),
  ],
);

export const notificationRecipients = pgTable(
  'notification_recipients',
  {
    id: text('id').primaryKey(),
    notificationEventId: text('notification_event_id')
      .notNull()
      .references(() => notificationEvents.id, { onDelete: 'cascade' }),
    recipientUserId: text('recipient_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    recipientEmail: text('recipient_email').notNull(),
    channel: text('channel', { enum: ['in_app', 'email', 'telegram'] }).notNull(),
    readAtUtc: timestamp('read_at_utc', { withTimezone: true }),
    createdAtUtc: timestamp('created_at_utc', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('notification_recipients_unique_idx').on(
      table.notificationEventId,
      table.recipientEmail,
      table.channel,
    ),
    index('notification_recipients_user_idx').on(table.recipientUserId, table.readAtUtc),
    check(
      'notification_recipients_channel_check',
      sql`${table.channel} IN ('in_app', 'email', 'telegram')`,
    ),
  ],
);

export const notificationAttempts = pgTable(
  'notification_attempts',
  {
    id: text('id').primaryKey(),
    recipientId: text('recipient_id')
      .notNull()
      .references(() => notificationRecipients.id, { onDelete: 'cascade' }),
    attemptNumber: integer('attempt_number').notNull().default(1),
    status: text('status', {
      enum: ['pending', 'sent', 'delivered', 'failed', 'suppressed'],
    }).notNull(),
    provider: text('provider').notNull(),
    externalMessageId: text('external_message_id'),
    errorSummary: text('error_summary'),
    nextRetryAtUtc: timestamp('next_retry_at_utc', { withTimezone: true }),
    attemptedAtUtc: timestamp('attempted_at_utc', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('notification_attempts_recipient_idx').on(table.recipientId),
    index('notification_attempts_status_idx').on(table.status),
    check(
      'notification_attempts_status_check',
      sql`${table.status} IN ('pending', 'sent', 'delivered', 'failed', 'suppressed')`,
    ),
  ],
);
