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
 * Governance engine, director approval lifecycle, policy toggles, settings & durable rate limiting.
 * Requirement refs: 05-M08..05-M14, 05-S01, 05-S02, 11-M04, 16-S01.
 */

export const appSettings = pgTable('app_settings', {
  key: text('key').primaryKey(),
  valueJson: jsonb('value_json').$type<Record<string, unknown>>().notNull(),
  description: text('description').notNull().default(''),
  isProtected: boolean('is_protected').notNull().default(false),
  revision: integer('revision').notNull().default(1),
  updatedByUserId: text('updated_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const governancePolicies = pgTable(
  'governance_policies',
  {
    key: text('key').primaryKey(),
    label: text('label').notNull(),
    description: text('description').notNull(),
    category: text('category', {
      enum: ['business_workflow', 'operational_restriction', 'github_policy'],
    }).notNull(),
    isEnabled: boolean('is_enabled').notNull().default(true),
    // Mandatory core security controls can NEVER be disabled through governance settings.
    isMandatoryCore: boolean('is_mandatory_core').notNull().default(false),
    requiresTypedConfirmation: boolean('requires_typed_confirmation').notNull().default(true),
    requiredQuorum: integer('required_quorum').notNull().default(2),
    thresholdMode: text('threshold_mode', {
      enum: [
        'fixed_count',
        'all_other_active_directors',
        'simple_majority',
        'supermajority_two_thirds',
      ],
    })
      .notNull()
      .default('all_other_active_directors'),
    thresholdFixedCount: integer('threshold_fixed_count'),
    votingPopulation: text('voting_population', {
      enum: ['active_directors_excluding_requester', 'all_active_directors'],
    })
      .notNull()
      .default('active_directors_excluding_requester'),
    revision: integer('revision').notNull().default(1),
    updatedByUserId: text('updated_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'governance_policies_category_check',
      sql`${table.category} IN ('business_workflow', 'operational_restriction', 'github_policy')`,
    ),
    check(
      'governance_policies_mandatory_always_on_check',
      sql`NOT (${table.isMandatoryCore} = true AND ${table.isEnabled} = false)`,
    ),
    check('governance_policies_quorum_check', sql`${table.requiredQuorum} >= 1`),
    check(
      'governance_policies_threshold_mode_check',
      sql`${table.thresholdMode} IN ('fixed_count', 'all_other_active_directors', 'simple_majority', 'supermajority_two_thirds')`,
    ),
    check(
      'governance_policies_population_check',
      sql`${table.votingPopulation} IN ('active_directors_excluding_requester', 'all_active_directors')`,
    ),
    check(
      'governance_policies_fixed_count_check',
      sql`${table.thresholdFixedCount} IS NULL OR ${table.thresholdFixedCount} >= 1`,
    ),
  ],
);

export const approvalRequests = pgTable(
  'approval_requests',
  {
    id: text('id').primaryKey(),
    requestType: text('request_type', {
      enum: [
        'routine_publication',
        'critical_deletion',
        'critical_access_change',
        'critical_policy_change',
        'policy_toggle',
      ],
    }).notNull(),
    title: text('title').notNull(),
    summary: text('summary').notNull(),
    targetResourceType: text('target_resource_type').notNull(),
    targetResourceId: text('target_resource_id').notNull(),
    targetRevision: integer('target_revision').notNull().default(1),
    payloadHash: text('payload_hash').notNull(),
    payloadJson: jsonb('payload_json').$type<Record<string, unknown>>().notNull(),
    quorumRequired: integer('quorum_required').notNull().default(1),
    thresholdMode: text('threshold_mode', {
      enum: [
        'fixed_count',
        'all_other_active_directors',
        'simple_majority',
        'supermajority_two_thirds',
      ],
    })
      .notNull()
      .default('fixed_count'),
    votingPopulation: text('voting_population', {
      enum: ['active_directors_excluding_requester', 'all_active_directors'],
    })
      .notNull()
      .default('active_directors_excluding_requester'),
    eligibleVoterCount: integer('eligible_voter_count').notNull().default(0),
    eligibleDenominator: integer('eligible_denominator').notNull().default(0),
    deadlockState: boolean('deadlock_state').notNull().default(false),
    status: text('status', {
      enum: [
        'pending',
        'changes_requested',
        'approved',
        'rejected',
        'invalidated',
        'executed',
        'cancelled',
      ],
    })
      .notNull()
      .default('pending'),
    operatingMode: text('operating_mode', {
      enum: ['initial_delivery', 'formal_director_governance'],
    })
      .notNull()
      .default('initial_delivery'),
    requestedByUserId: text('requested_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    executedAt: timestamp('executed_at', { withTimezone: true }),
    executedByUserId: text('executed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('approval_requests_status_idx').on(table.status),
    index('approval_requests_requester_idx').on(table.requestedByUserId),
    index('approval_requests_resource_idx').on(table.targetResourceType, table.targetResourceId),
    check('approval_requests_quorum_check', sql`${table.quorumRequired} >= 1`),
    check(
      'approval_requests_threshold_mode_check',
      sql`${table.thresholdMode} IN ('fixed_count', 'all_other_active_directors', 'simple_majority', 'supermajority_two_thirds')`,
    ),
    check(
      'approval_requests_population_check',
      sql`${table.votingPopulation} IN ('active_directors_excluding_requester', 'all_active_directors')`,
    ),
    check(
      'approval_requests_eligible_counts_check',
      sql`${table.eligibleVoterCount} >= 0 AND ${table.eligibleDenominator} >= 0`,
    ),
    check('approval_requests_version_check', sql`${table.version} >= 1`),
    check(
      'approval_requests_status_check',
      sql`${table.status} IN ('pending', 'changes_requested', 'approved', 'rejected', 'invalidated', 'executed', 'cancelled')`,
    ),
  ],
);

export const approvalDecisions = pgTable(
  'approval_decisions',
  {
    id: text('id').primaryKey(),
    requestId: text('request_id')
      .notNull()
      .references(() => approvalRequests.id, { onDelete: 'cascade' }),
    reviewerUserId: text('reviewer_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    boundPayloadHash: text('bound_payload_hash').notNull(),
    decision: text('decision', { enum: ['approve', 'reject', 'request_changes'] }).notNull(),
    comment: text('comment').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('approval_decisions_unique_reviewer_hash_idx').on(
      table.requestId,
      table.reviewerUserId,
      table.boundPayloadHash,
    ),
    index('approval_decisions_request_idx').on(table.requestId),
    check(
      'approval_decisions_type_check',
      sql`${table.decision} IN ('approve', 'reject', 'request_changes')`,
    ),
  ],
);

export const approvalComments = pgTable(
  'approval_comments',
  {
    id: text('id').primaryKey(),
    requestId: text('request_id')
      .notNull()
      .references(() => approvalRequests.id, { onDelete: 'cascade' }),
    authorUserId: text('author_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    kind: text('kind', { enum: ['comment', 'change_request', 'system'] })
      .notNull()
      .default('comment'),
    body: text('body').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('approval_comments_request_idx').on(table.requestId),
    check(
      'approval_comments_kind_check',
      sql`${table.kind} IN ('comment', 'change_request', 'system')`,
    ),
  ],
);

/**
 * Durable PostgreSQL-backed fixed-window rate limiter for distributed/serverless deployments.
 */
export const rateLimitBuckets = pgTable(
  'rate_limit_buckets',
  {
    key: text('key').primaryKey(),
    count: integer('count').notNull().default(0),
    windowEndsAt: timestamp('window_ends_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('rate_limit_window_idx').on(table.windowEndsAt)],
);
