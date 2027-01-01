import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { users } from './auth';
import { approvalRequests } from './governance';

/**
 * Structured CMS, dual-retention versions, legal immutable archive, approvals & scheduling.
 * Requirement refs: 04-M02..04-M12, 04-N01, 04-N02, 04-S04, 04-S05, 05-S03, 05-S04, 18-M05.
 * Decisions: D-36, D-37, D-38, D-39, D-44.
 */

export const contentItems = pgTable(
  'content_items',
  {
    id: text('id').primaryKey(),
    contentType: text('content_type', {
      enum: [
        'homepage',
        'service_category',
        'service',
        'product',
        'insight',
        'about_leadership',
        'legal_policy',
        'site_navigation',
        'seo_global',
      ],
    }).notNull(),
    slug: text('slug').notNull(),
    classification: text('classification', {
      enum: ['ordinary', 'legal', 'critical'],
    })
      .notNull()
      .default('ordinary'),
    // Fixed predefined sections only (D-36): visibility flags for optional sections, zero reordering.
    sectionVisibilityJson: jsonb('section_visibility_json')
      .$type<Record<string, boolean>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    currentPublishedRevisionId: text('current_published_revision_id'),
    publishedVersionNumber: integer('published_version_number').notNull().default(0),
    status: text('status', {
      enum: [
        'draft',
        'in_review',
        'changes_requested',
        'approved',
        'scheduled',
        'published',
        'unpublished',
        'archived',
      ],
    })
      .notNull()
      .default('draft'),
    seoMetaJson: jsonb('seo_meta_json')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    version: integer('version').notNull().default(1),
    createdByUserId: text('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('content_items_type_slug_unique_idx').on(table.contentType, table.slug),
    unique('content_items_id_classification_unique').on(table.id, table.classification),
    index('content_items_status_idx').on(table.status),
    index('content_items_classification_idx').on(table.classification),
    index('content_items_published_rev_idx').on(table.currentPublishedRevisionId),
    // Guarantees current_published_revision_id belongs to this exact content_item (MATCH SIMPLE when NULL).
    foreignKey({
      name: 'content_items_pub_rev_fk',
      columns: [table.id, table.currentPublishedRevisionId],
      foreignColumns: [contentRevisions.contentItemId, contentRevisions.id],
    }).onDelete('restrict'),
    check(
      'content_items_type_check',
      sql`${table.contentType} IN ('homepage', 'service_category', 'service', 'product', 'insight', 'about_leadership', 'legal_policy', 'site_navigation', 'seo_global')`,
    ),
    check('content_items_slug_lower_check', sql`${table.slug} = lower(${table.slug})`),
    check('content_items_slug_format_check', sql`${table.slug} ~ '^[a-z0-9][a-z0-9-]*$'`),
    check(
      'content_items_classification_check',
      sql`${table.classification} IN ('ordinary', 'legal', 'critical')`,
    ),
    // Legal policy items can never be downgraded to ordinary classification.
    check(
      'content_items_legal_classification_check',
      sql`${table.contentType} <> 'legal_policy' OR ${table.classification} IN ('legal', 'critical')`,
    ),
    check(
      'content_items_status_check',
      sql`${table.status} IN ('draft', 'in_review', 'changes_requested', 'approved', 'scheduled', 'published', 'unpublished', 'archived')`,
    ),
    check(
      'content_items_published_requires_rev_check',
      sql`${table.status} <> 'published' OR ${table.currentPublishedRevisionId} IS NOT NULL`,
    ),
    check('content_items_pub_version_check', sql`${table.publishedVersionNumber} >= 0`),
    check('content_items_version_check', sql`${table.version} >= 1`),
  ],
);

export const contentRevisions = pgTable(
  'content_revisions',
  {
    id: text('id').primaryKey(),
    contentItemId: text('content_item_id')
      .notNull()
      .references((): AnyPgColumn => contentItems.id, { onDelete: 'restrict' }),
    revisionNumber: integer('revision_number').notNull(),
    isPublishedSnapshot: boolean('is_published_snapshot').notNull().default(false),
    // Canonical Zod-validated Tiptap JSON AST (D-44) — zero raw HTML storage.
    bodyAstJson: jsonb('body_ast_json').$type<Record<string, unknown>>().notNull(),
    // Frozen per-revision snapshots so unapproved draft edits on content_items never leak publicly.
    sectionVisibilitySnapshotJson: jsonb('section_visibility_snapshot_json')
      .$type<Record<string, boolean>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    seoSnapshotJson: jsonb('seo_snapshot_json')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    payloadHash: text('payload_hash').notNull(),
    changeSummary: text('change_summary').notNull().default(''),
    authorId: text('author_id').references(() => users.id, { onDelete: 'set null' }),
    publishedAtUtc: timestamp('published_at_utc', { withTimezone: true }),
    prunedAtUtc: timestamp('pruned_at_utc', { withTimezone: true }),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('content_revisions_item_rev_unique_idx').on(
      table.contentItemId,
      table.revisionNumber,
    ),
    unique('content_revisions_item_id_unique').on(table.contentItemId, table.id),
    unique('content_revisions_item_id_hash_unique').on(
      table.contentItemId,
      table.id,
      table.payloadHash,
    ),
    index('content_revisions_retention_idx').on(
      table.contentItemId,
      table.isPublishedSnapshot,
      table.publishedAtUtc,
    ),
    index('content_revisions_author_idx').on(table.authorId),
    check('content_revisions_rev_number_check', sql`${table.revisionNumber} >= 1`),
    check('content_revisions_version_check', sql`${table.version} >= 1`),
    check('content_revisions_hash_format_check', sql`${table.payloadHash} ~ '^[0-9a-f]{64}$'`),
  ],
);

/**
 * Runtime-immutable archive of every published legal/critical content version (D-38).
 * `UPDATE`, `DELETE`, and `TRUNCATE` are revoked from runtime roles in `roles-and-grants.sql`,
 * reinforced by a non-owner BEFORE UPDATE OR DELETE trigger.
 */
export const legalContentVersions = pgTable(
  'legal_content_versions',
  {
    id: text('id').primaryKey(),
    contentItemId: text('content_item_id')
      .notNull()
      .references((): AnyPgColumn => contentItems.id, { onDelete: 'restrict' }),
    previousVersionId: text('previous_version_id'),
    versionLabel: text('version_label').notNull(),
    effectiveAtUtc: timestamp('effective_at_utc', { withTimezone: true }).notNull(),
    bodyAstJson: jsonb('body_ast_json').$type<Record<string, unknown>>().notNull(),
    contentHash: text('content_hash').notNull(),
    // Every archived legal version must reference a real M04 director governance request.
    approvalRequestId: text('approval_request_id')
      .notNull()
      .references(() => approvalRequests.id, { onDelete: 'restrict' }),
    publishedByUserId: text('published_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    publishedAtUtc: timestamp('published_at_utc', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('legal_content_versions_label_unique_idx').on(
      table.contentItemId,
      table.versionLabel,
    ),
    unique('legal_content_versions_item_id_unique').on(table.contentItemId, table.id),
    index('legal_content_versions_item_published_idx').on(
      table.contentItemId,
      table.publishedAtUtc,
    ),
    index('legal_content_versions_hash_idx').on(table.contentHash),
    index('legal_content_versions_approval_idx').on(table.approvalRequestId),
    // Prevents previous_version_id from pointing across different legal content items.
    foreignKey({
      name: 'legal_content_versions_prev_item_fk',
      columns: [table.contentItemId, table.previousVersionId],
      foreignColumns: [table.contentItemId, table.id],
    }).onDelete('restrict'),
    check('legal_content_versions_hash_format_check', sql`${table.contentHash} ~ '^[0-9a-f]{64}$'`),
  ],
);

export const contentApprovalRequests = pgTable(
  'content_approval_requests',
  {
    id: text('id').primaryKey(),
    contentItemId: text('content_item_id').notNull(),
    revisionId: text('revision_id').notNull(),
    boundPayloadHash: text('bound_payload_hash').notNull(),
    classification: text('classification', {
      enum: ['ordinary', 'legal', 'critical'],
    }).notNull(),
    linkedGovernanceRequestId: text('linked_governance_request_id').references(
      () => approvalRequests.id,
      { onDelete: 'restrict' },
    ),
    status: text('status', {
      enum: [
        'pending',
        'changes_requested',
        'approved',
        'rejected',
        'invalidated',
        'published',
        'cancelled',
      ],
    })
      .notNull()
      .default('pending'),
    requestedByUserId: text('requested_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    urgentBypassUsed: boolean('urgent_bypass_used').notNull().default(false),
    urgentBypassReason: text('urgent_bypass_reason'),
    urgentAckPhrase: text('urgent_ack_phrase'),
    createdAtUtc: timestamp('created_at_utc', { withTimezone: true }).notNull().defaultNow(),
    updatedAtUtc: timestamp('updated_at_utc', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('content_approval_requests_id_hash_unique').on(table.id, table.boundPayloadHash),
    index('content_approval_requests_item_status_idx').on(table.contentItemId, table.status),
    index('content_approval_requests_revision_idx').on(table.revisionId),
    index('content_approval_requests_gov_idx').on(table.linkedGovernanceRequestId),
    // Guarantees request classification matches the authoritative content_items classification.
    foreignKey({
      name: 'content_approval_requests_item_class_fk',
      columns: [table.contentItemId, table.classification],
      foreignColumns: [contentItems.id, contentItems.classification],
    }).onDelete('restrict'),
    // Guarantees revision belongs to this content_item AND bound_payload_hash matches revision payload_hash.
    foreignKey({
      name: 'content_approval_requests_rev_hash_fk',
      columns: [table.contentItemId, table.revisionId, table.boundPayloadHash],
      foreignColumns: [
        contentRevisions.contentItemId,
        contentRevisions.id,
        contentRevisions.payloadHash,
      ],
    }).onDelete('restrict'),
    check(
      'content_approval_requests_hash_check',
      sql`${table.boundPayloadHash} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'content_approval_requests_classification_check',
      sql`${table.classification} IN ('ordinary', 'legal', 'critical')`,
    ),
    check(
      'content_approval_requests_status_check',
      sql`${table.status} IN ('pending', 'changes_requested', 'approved', 'rejected', 'invalidated', 'published', 'cancelled')`,
    ),
    // Urgent bypass is strictly prohibited for legal and critical content (D-39).
    check(
      'content_approval_requests_no_legal_bypass_check',
      sql`NOT (${table.urgentBypassUsed} = true AND ${table.classification} IN ('legal', 'critical'))`,
    ),
    // Legal and critical requests must link to an M04 director governance quorum request (D-39).
    check(
      'content_approval_requests_legal_requires_gov_check',
      sql`${table.classification} = 'ordinary' OR ${table.linkedGovernanceRequestId} IS NOT NULL`,
    ),
    // Urgent bypass requires non-null exact acknowledgement phrase and justification (PG 3-valued NULL-safe, D-39).
    check(
      'content_approval_requests_urgent_ack_check',
      sql`${table.urgentBypassUsed} = false OR (${table.urgentAckPhrase} IS NOT NULL AND ${table.urgentAckPhrase} = 'I AM RESPONSIBLE' AND ${table.urgentBypassReason} IS NOT NULL AND char_length(btrim(${table.urgentBypassReason})) >= 10)`,
    ),
  ],
);

export const contentApprovalDecisions = pgTable(
  'content_approval_decisions',
  {
    id: text('id').primaryKey(),
    requestId: text('request_id').notNull(),
    reviewerUserId: text('reviewer_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    boundPayloadHash: text('bound_payload_hash').notNull(),
    decision: text('decision', { enum: ['approve', 'reject', 'request_changes'] }).notNull(),
    comment: text('comment').notNull().default(''),
    createdAtUtc: timestamp('created_at_utc', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('content_approval_decisions_unique_idx').on(
      table.requestId,
      table.reviewerUserId,
      table.boundPayloadHash,
    ),
    index('content_approval_decisions_request_idx').on(table.requestId),
    // Guarantees decision bound_payload_hash matches the parent request's bound_payload_hash.
    foreignKey({
      name: 'content_approval_decisions_req_hash_fk',
      columns: [table.requestId, table.boundPayloadHash],
      foreignColumns: [contentApprovalRequests.id, contentApprovalRequests.boundPayloadHash],
    }).onDelete('cascade'),
    check(
      'content_approval_decisions_hash_check',
      sql`${table.boundPayloadHash} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'content_approval_decisions_type_check',
      sql`${table.decision} IN ('approve', 'reject', 'request_changes')`,
    ),
  ],
);

export const contentSchedules = pgTable(
  'content_schedules',
  {
    id: text('id').primaryKey(),
    contentItemId: text('content_item_id').notNull(),
    revisionId: text('revision_id').notNull(),
    boundPayloadHash: text('bound_payload_hash').notNull(),
    scheduledForUtc: timestamp('scheduled_for_utc', { withTimezone: true }).notNull(),
    displayTimezone: text('display_timezone').notNull().default('Asia/Kolkata'),
    reminderMinutesBefore: integer('reminder_minutes_before').notNull().default(60),
    scheduleVersion: integer('schedule_version').notNull().default(1),
    status: text('status', { enum: ['pending', 'executed', 'cancelled', 'failed'] })
      .notNull()
      .default('pending'),
    jobId: text('job_id'),
    createdByUserId: text('created_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAtUtc: timestamp('created_at_utc', { withTimezone: true }).notNull().defaultNow(),
    updatedAtUtc: timestamp('updated_at_utc', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('content_schedules_status_due_idx').on(table.status, table.scheduledForUtc),
    index('content_schedules_item_idx').on(table.contentItemId),
    index('content_schedules_revision_idx').on(table.revisionId),
    // Guarantees scheduled revision belongs to this content_item AND bound_payload_hash matches revision payload_hash.
    foreignKey({
      name: 'content_schedules_rev_hash_fk',
      columns: [table.contentItemId, table.revisionId, table.boundPayloadHash],
      foreignColumns: [
        contentRevisions.contentItemId,
        contentRevisions.id,
        contentRevisions.payloadHash,
      ],
    }).onDelete('restrict'),
    check('content_schedules_hash_check', sql`${table.boundPayloadHash} ~ '^[0-9a-f]{64}$'`),
    check('content_schedules_reminder_check', sql`${table.reminderMinutesBefore} >= 0`),
    check('content_schedules_version_check', sql`${table.scheduleVersion} >= 1`),
    check(
      'content_schedules_status_check',
      sql`${table.status} IN ('pending', 'executed', 'cancelled', 'failed')`,
    ),
  ],
);
