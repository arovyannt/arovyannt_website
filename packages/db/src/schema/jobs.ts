import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { contentItems } from './cms';

/**
 * Cache invalidation ledger, transactional outbox, and PostgreSQL durable job queue.
 * Requirement refs: 04-S07, 16-S08 (D-42, D-46).
 */

export const cacheInvalidationEvents = pgTable(
  'cache_invalidation_events',
  {
    id: text('id').primaryKey(),
    eventId: text('event_id').notNull(),
    contentItemId: text('content_item_id').references(() => contentItems.id, {
      onDelete: 'set null',
    }),
    revisionVersion: integer('revision_version').notNull().default(0),
    tagsJson: jsonb('tags_json')
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    pathsJson: jsonb('paths_json')
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    urgency: text('urgency', { enum: ['immediate', 'swr'] })
      .notNull()
      .default('immediate'),
    status: text('status', { enum: ['pending', 'applied', 'failed'] })
      .notNull()
      .default('pending'),
    attemptCount: integer('attempt_count').notNull().default(0),
    lastErrorRedacted: text('last_error_redacted'),
    createdAtUtc: timestamp('created_at_utc', { withTimezone: true }).notNull().defaultNow(),
    appliedAtUtc: timestamp('applied_at_utc', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('cache_invalidation_events_event_id_unique_idx').on(table.eventId),
    index('cache_invalidation_events_status_idx').on(table.status, table.createdAtUtc),
    index('cache_invalidation_events_item_rev_idx').on(table.contentItemId, table.revisionVersion),
    check('cache_invalidation_rev_check', sql`${table.revisionVersion} >= 0`),
    check('cache_invalidation_attempts_check', sql`${table.attemptCount} >= 0`),
    check('cache_invalidation_urgency_check', sql`${table.urgency} IN ('immediate', 'swr')`),
    check(
      'cache_invalidation_status_check',
      sql`${table.status} IN ('pending', 'applied', 'failed')`,
    ),
  ],
);

export const outboxEvents = pgTable(
  'outbox_events',
  {
    id: text('id').primaryKey(),
    eventId: text('event_id').notNull(),
    aggregateType: text('aggregate_type').notNull(),
    aggregateId: text('aggregate_id').notNull(),
    eventType: text('event_type').notNull(),
    envMarker: text('env_marker').notNull(),
    payloadJson: jsonb('payload_json').$type<Record<string, unknown>>().notNull(),
    status: text('status', { enum: ['pending', 'dispatched', 'failed'] })
      .notNull()
      .default('pending'),
    createdAtUtc: timestamp('created_at_utc', { withTimezone: true }).notNull().defaultNow(),
    dispatchedAtUtc: timestamp('dispatched_at_utc', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('outbox_events_event_id_unique_idx').on(table.eventId),
    index('outbox_events_status_created_idx').on(table.status, table.createdAtUtc),
    index('outbox_events_aggregate_idx').on(table.aggregateType, table.aggregateId),
    check(
      'outbox_events_status_check',
      sql`${table.status} IN ('pending', 'dispatched', 'failed')`,
    ),
  ],
);

export const backgroundJobs = pgTable(
  'background_jobs',
  {
    id: text('id').primaryKey(),
    idempotencyKey: text('idempotency_key').notNull(),
    jobType: text('job_type', {
      enum: [
        'content.publish_scheduled',
        'content.publish_reminder',
        'subscription.renewal_reminder',
        'notification.dispatch_retry',
        'cache.invalidate_public',
        'cache.maintenance_sweep',
        'health.nightly_check',
        'media.orphan_scan',
      ],
    }).notNull(),
    envMarker: text('env_marker').notNull(),
    payloadJson: jsonb('payload_json').$type<Record<string, unknown>>().notNull(),
    runAfterUtc: timestamp('run_after_utc', { withTimezone: true }).notNull().defaultNow(),
    lockedAtUtc: timestamp('locked_at_utc', { withTimezone: true }),
    leaseExpiresAtUtc: timestamp('lease_expires_at_utc', { withTimezone: true }),
    lockedBy: text('locked_by'),
    attemptCount: integer('attempt_count').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(5),
    scheduleVersion: integer('schedule_version').notNull().default(1),
    status: text('status', {
      enum: ['queued', 'running', 'succeeded', 'failed', 'dead_letter', 'cancelled_stale'],
    })
      .notNull()
      .default('queued'),
    lastErrorRedacted: text('last_error_redacted'),
    createdAtUtc: timestamp('created_at_utc', { withTimezone: true }).notNull().defaultNow(),
    updatedAtUtc: timestamp('updated_at_utc', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('background_jobs_idempotency_unique_idx').on(table.idempotencyKey),
    index('background_jobs_claim_idx').on(table.status, table.runAfterUtc),
    index('background_jobs_lease_idx').on(table.leaseExpiresAtUtc),
    index('background_jobs_type_status_idx').on(table.jobType, table.status),
    check(
      'background_jobs_type_check',
      sql`${table.jobType} IN ('content.publish_scheduled', 'content.publish_reminder', 'subscription.renewal_reminder', 'notification.dispatch_retry', 'cache.invalidate_public', 'cache.maintenance_sweep', 'health.nightly_check', 'media.orphan_scan')`,
    ),
    check(
      'background_jobs_status_check',
      sql`${table.status} IN ('queued', 'running', 'succeeded', 'failed', 'dead_letter', 'cancelled_stale')`,
    ),
    check('background_jobs_attempt_count_check', sql`${table.attemptCount} >= 0`),
    check(
      'background_jobs_max_attempts_check',
      sql`${table.maxAttempts} >= 1 AND ${table.maxAttempts} <= 20`,
    ),
    check('background_jobs_schedule_version_check', sql`${table.scheduleVersion} >= 1`),
  ],
);

export const jobAttempts = pgTable(
  'job_attempts',
  {
    id: text('id').primaryKey(),
    jobId: text('job_id')
      .notNull()
      .references(() => backgroundJobs.id, { onDelete: 'cascade' }),
    attemptNumber: integer('attempt_number').notNull(),
    startedAtUtc: timestamp('started_at_utc', { withTimezone: true }).notNull().defaultNow(),
    finishedAtUtc: timestamp('finished_at_utc', { withTimezone: true }),
    durationMs: integer('duration_ms'),
    outcome: text('outcome', {
      enum: ['succeeded', 'failed', 'timed_out', 'cancelled_stale'],
    }).notNull(),
    errorSummaryRedacted: text('error_summary_redacted'),
  },
  (table) => [
    uniqueIndex('job_attempts_job_number_unique_idx').on(table.jobId, table.attemptNumber),
    index('job_attempts_job_idx').on(table.jobId),
    check('job_attempts_number_check', sql`${table.attemptNumber} >= 1`),
    check(
      'job_attempts_duration_check',
      sql`${table.durationMs} IS NULL OR ${table.durationMs} >= 0`,
    ),
    check(
      'job_attempts_outcome_check',
      sql`${table.outcome} IN ('succeeded', 'failed', 'timed_out', 'cancelled_stale')`,
    ),
  ],
);
