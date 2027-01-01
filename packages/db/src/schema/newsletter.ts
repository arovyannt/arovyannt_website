import { sql } from 'drizzle-orm';
import { check, index, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';

/**
 * Email-only newsletter subscribers, consent evidence ledger, and delivery history.
 * Strictly isolated from paid vendor subscriptions.
 * Requirement refs: 04-S02, 08-S01 (M08 public form), 18-S01 (M10 legal/privacy).
 */

export const newsletterSubscribers = pgTable(
  'newsletter_subscribers',
  {
    id: text('id').primaryKey(),
    emailNormalized: text('email_normalized').notNull(),
    status: text('status', { enum: ['pending', 'active', 'unsubscribed', 'deleted'] })
      .notNull()
      .default('pending'),
    source: text('source').notNull().default('admin_manual'),
    confirmTokenHash: text('confirm_token_hash'),
    unsubscribeTokenHash: text('unsubscribe_token_hash'),
    consentedAtUtc: timestamp('consented_at_utc', { withTimezone: true }),
    unsubscribedAtUtc: timestamp('unsubscribed_at_utc', { withTimezone: true }),
    deletedAtUtc: timestamp('deleted_at_utc', { withTimezone: true }),
    suppressionReason: text('suppression_reason'),
    createdAtUtc: timestamp('created_at_utc', { withTimezone: true }).notNull().defaultNow(),
    updatedAtUtc: timestamp('updated_at_utc', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('newsletter_subscribers_email_unique_idx').on(table.emailNormalized),
    uniqueIndex('newsletter_subscribers_confirm_hash_unique_idx').on(table.confirmTokenHash),
    uniqueIndex('newsletter_subscribers_unsub_hash_unique_idx').on(table.unsubscribeTokenHash),
    index('newsletter_subscribers_status_idx').on(table.status),
    check(
      'newsletter_subscribers_email_lower_check',
      sql`${table.emailNormalized} = lower(${table.emailNormalized})`,
    ),
    check(
      'newsletter_subscribers_status_check',
      sql`${table.status} IN ('pending', 'active', 'unsubscribed', 'deleted')`,
    ),
  ],
);

export const newsletterConsentEvents = pgTable(
  'newsletter_consent_events',
  {
    id: text('id').primaryKey(),
    subscriberId: text('subscriber_id').references(() => newsletterSubscribers.id, {
      onDelete: 'set null',
    }),
    eventType: text('event_type', {
      enum: ['opt_in_requested', 'confirmed', 'unsubscribed', 'suppressed', 'deleted'],
    }).notNull(),
    source: text('source').notNull(),
    policyVersion: text('policy_version'),
    redactedIpHash: text('redacted_ip_hash'),
    occurredAtUtc: timestamp('occurred_at_utc', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('newsletter_consent_events_sub_idx').on(table.subscriberId, table.occurredAtUtc),
    check(
      'newsletter_consent_events_type_check',
      sql`${table.eventType} IN ('opt_in_requested', 'confirmed', 'unsubscribed', 'suppressed', 'deleted')`,
    ),
  ],
);

export const newsletterDeliveries = pgTable(
  'newsletter_deliveries',
  {
    id: text('id').primaryKey(),
    subscriberId: text('subscriber_id')
      .notNull()
      .references(() => newsletterSubscribers.id, { onDelete: 'restrict' }),
    campaignRef: text('campaign_ref').notNull(),
    provider: text('provider').notNull(),
    externalMessageId: text('external_message_id'),
    status: text('status', {
      enum: ['pending', 'sent', 'delivered', 'bounced', 'failed', 'suppressed'],
    }).notNull(),
    attemptedAtUtc: timestamp('attempted_at_utc', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('newsletter_deliveries_sub_campaign_unique_idx').on(
      table.subscriberId,
      table.campaignRef,
    ),
    index('newsletter_deliveries_status_idx').on(table.status),
    check(
      'newsletter_deliveries_status_check',
      sql`${table.status} IN ('pending', 'sent', 'delivered', 'bounced', 'failed', 'suppressed')`,
    ),
  ],
);
