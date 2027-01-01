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
 * Paid third-party vendor subscription management, renewal history & permanent reminder ledger.
 * Strictly separate from newsletter subscribers. ZERO payment card or vendor credentials stored.
 * Requirement refs: 04-S01, 13-S01, 13-S02 (D-39, D-45).
 */

export const DEFAULT_VENDOR_REMINDER_OFFSETS = [
  '1m',
  '15d',
  '7d',
  '3d',
  '2d',
  '1d',
  '0d',
  'overdue_1d',
  'overdue_2d',
  'overdue_3d',
  'overdue_weekly',
] as const;

export const vendorSubscriptions = pgTable(
  'vendor_subscriptions',
  {
    id: text('id').primaryKey(),
    vendorName: text('vendor_name').notNull(),
    serviceName: text('service_name').notNull(),
    category: text('category', {
      enum: [
        'hosting',
        'database',
        'storage',
        'email',
        'domain',
        'analytics',
        'monitoring',
        'tooling',
        'other',
      ],
    }).notNull(),
    billingCycle: text('billing_cycle', {
      enum: ['monthly', 'quarterly', 'annual', 'custom'],
    }).notNull(),
    amountMinor: integer('amount_minor').notNull(),
    currency: text('currency').notNull().default('INR'),
    startDateUtc: timestamp('start_date_utc', { withTimezone: true }).notNull(),
    nextRenewalAtUtc: timestamp('next_renewal_at_utc', { withTimezone: true }).notNull(),
    ownerUserId: text('owner_user_id').references(() => users.id, { onDelete: 'set null' }),
    status: text('status', {
      enum: ['active', 'approaching', 'overdue', 'cancelled', 'expired'],
    })
      .notNull()
      .default('active'),
    reminderOffsetsJson: jsonb('reminder_offsets_json')
      .$type<string[]>()
      .notNull()
      .default(
        sql`'["1m","15d","7d","3d","2d","1d","0d","overdue_1d","overdue_2d","overdue_3d","overdue_weekly"]'::jsonb`,
      ),
    notesNonSensitive: text('notes_non_sensitive').notNull().default(''),
    createdAtUtc: timestamp('created_at_utc', { withTimezone: true }).notNull().defaultNow(),
    updatedAtUtc: timestamp('updated_at_utc', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('vendor_subscriptions_status_renewal_idx').on(table.status, table.nextRenewalAtUtc),
    index('vendor_subscriptions_owner_idx').on(table.ownerUserId),
    check(
      'vendor_subscriptions_category_check',
      sql`${table.category} IN ('hosting', 'database', 'storage', 'email', 'domain', 'analytics', 'monitoring', 'tooling', 'other')`,
    ),
    check(
      'vendor_subscriptions_cycle_check',
      sql`${table.billingCycle} IN ('monthly', 'quarterly', 'annual', 'custom')`,
    ),
    check('vendor_subscriptions_amount_check', sql`${table.amountMinor} >= 0`),
    check('vendor_subscriptions_currency_check', sql`${table.currency} ~ '^[A-Z]{3}$'`),
    check(
      'vendor_subscriptions_status_check',
      sql`${table.status} IN ('active', 'approaching', 'overdue', 'cancelled', 'expired')`,
    ),
  ],
);

export const vendorRenewalHistory = pgTable(
  'vendor_renewal_history',
  {
    id: text('id').primaryKey(),
    subscriptionId: text('subscription_id')
      .notNull()
      .references(() => vendorSubscriptions.id, { onDelete: 'restrict' }),
    renewedAtUtc: timestamp('renewed_at_utc', { withTimezone: true }).notNull(),
    periodStartUtc: timestamp('period_start_utc', { withTimezone: true }).notNull(),
    periodEndUtc: timestamp('period_end_utc', { withTimezone: true }).notNull(),
    amountMinor: integer('amount_minor').notNull(),
    currency: text('currency').notNull().default('INR'),
    isEarlyRenewal: boolean('is_early_renewal').notNull().default(false),
    recordedByUserId: text('recorded_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    note: text('note').notNull().default(''),
    createdAtUtc: timestamp('created_at_utc', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('vendor_renewal_history_sub_idx').on(table.subscriptionId, table.renewedAtUtc),
    check('vendor_renewal_history_amount_check', sql`${table.amountMinor} >= 0`),
    check('vendor_renewal_history_currency_check', sql`${table.currency} ~ '^[A-Z]{3}$'`),
    check(
      'vendor_renewal_history_period_check',
      sql`${table.periodEndUtc} > ${table.periodStartUtc}`,
    ),
  ],
);

export const subscriptionReminders = pgTable(
  'subscription_reminders',
  {
    id: text('id').primaryKey(),
    subscriptionId: text('subscription_id')
      .notNull()
      .references(() => vendorSubscriptions.id, { onDelete: 'restrict' }),
    renewalCycleAnchorUtc: timestamp('renewal_cycle_anchor_utc', {
      withTimezone: true,
    }).notNull(),
    offsetCode: text('offset_code').notNull(),
    channel: text('channel', { enum: ['in_app', 'email', 'telegram'] }).notNull(),
    dueAtUtc: timestamp('due_at_utc', { withTimezone: true }).notNull(),
    // Prevents duplicate reminders for the same occurrence, renewal cycle, and delivery channel (D-45).
    dedupKey: text('dedup_key').notNull(),
    status: text('status', {
      enum: ['scheduled', 'sent', 'cancelled_recalc', 'failed', 'suppressed'],
    })
      .notNull()
      .default('scheduled'),
    jobId: text('job_id'),
    sentAtUtc: timestamp('sent_at_utc', { withTimezone: true }),
    createdAtUtc: timestamp('created_at_utc', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('subscription_reminders_dedup_unique_idx').on(table.dedupKey),
    uniqueIndex('subscription_reminders_occurrence_unique_idx').on(
      table.subscriptionId,
      table.renewalCycleAnchorUtc,
      table.offsetCode,
      table.channel,
    ),
    index('subscription_reminders_due_idx').on(table.status, table.dueAtUtc),
    check(
      'subscription_reminders_channel_check',
      sql`${table.channel} IN ('in_app', 'email', 'telegram')`,
    ),
    check(
      'subscription_reminders_status_check',
      sql`${table.status} IN ('scheduled', 'sent', 'cancelled_recalc', 'failed', 'suppressed')`,
    ),
  ],
);
