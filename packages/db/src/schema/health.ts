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
} from 'drizzle-orm/pg-core';
import { users } from './auth';

/**
 * Operational health-check runs & findings (02:00 AM IST nightly check + maintenance contracts).
 * Requirement refs: 17-M02, 17-M03, 17-S02.
 */

export const healthCheckRuns = pgTable(
  'health_check_runs',
  {
    id: text('id').primaryKey(),
    runType: text('run_type', {
      enum: ['nightly', 'on_demand', 'pre_maint', 'post_maint'],
    }).notNull(),
    envMarker: text('env_marker').notNull(),
    overallStatus: text('overall_status', {
      enum: ['healthy', 'degraded', 'failed', 'unknown', 'unavailable'],
    }).notNull(),
    startedAtUtc: timestamp('started_at_utc', { withTimezone: true }).notNull().defaultNow(),
    finishedAtUtc: timestamp('finished_at_utc', { withTimezone: true }),
    durationMs: integer('duration_ms'),
    summaryJson: jsonb('summary_json')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    triggeredByUserId: text('triggered_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
  },
  (table) => [
    index('health_check_runs_started_idx').on(table.startedAtUtc),
    index('health_check_runs_type_status_idx').on(table.runType, table.overallStatus),
    check(
      'health_check_runs_type_check',
      sql`${table.runType} IN ('nightly', 'on_demand', 'pre_maint', 'post_maint')`,
    ),
    check(
      'health_check_runs_status_check',
      sql`${table.overallStatus} IN ('healthy', 'degraded', 'failed', 'unknown', 'unavailable')`,
    ),
    check(
      'health_check_runs_duration_check',
      sql`${table.durationMs} IS NULL OR ${table.durationMs} >= 0`,
    ),
  ],
);

export const healthCheckFindings = pgTable(
  'health_check_findings',
  {
    id: text('id').primaryKey(),
    runId: text('run_id')
      .notNull()
      .references(() => healthCheckRuns.id, { onDelete: 'cascade' }),
    component: text('component').notNull(),
    status: text('status', {
      enum: ['healthy', 'degraded', 'failed', 'unknown', 'unavailable'],
    }).notNull(),
    findingSummary: text('finding_summary').notNull(),
    correctiveAction: text('corrective_action'),
    actionOutcome: text('action_outcome', {
      enum: ['none', 'succeeded', 'failed', 'skipped'],
    })
      .notNull()
      .default('none'),
    unresolved: boolean('unresolved').notNull().default(false),
    createdAtUtc: timestamp('created_at_utc', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('health_check_findings_run_idx').on(table.runId),
    index('health_check_findings_unresolved_idx').on(table.unresolved, table.status),
    check(
      'health_check_findings_status_check',
      sql`${table.status} IN ('healthy', 'degraded', 'failed', 'unknown', 'unavailable')`,
    ),
    check(
      'health_check_findings_action_outcome_check',
      sql`${table.actionOutcome} IN ('none', 'succeeded', 'failed', 'skipped')`,
    ),
  ],
);
