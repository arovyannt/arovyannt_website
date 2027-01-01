import { sql } from 'drizzle-orm';
import { check, index, integer, jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

/**
 * Append-only tamper-resistant audit trail with revision references for large payloads.
 * Runtime database role receives SELECT + INSERT only (UPDATE/DELETE/TRUNCATE revoked).
 * Migration `0004_audit_chain_uniqueness.sql` enforces DB-level single-genesis and unique
 * non-null `previous_event_hash` partial indexes (paired with `pg_advisory_xact_lock` in `audit.ts`).
 * Requirement refs: 06-M01..06-M07, 15-M06.
 */

export const auditRevisions = pgTable(
  'audit_revisions',
  {
    id: text('id').primaryKey(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    revision: integer('revision').notNull(),
    contentHash: text('content_hash').notNull(),
    snapshotRedactedJson: jsonb('snapshot_redacted_json')
      .$type<Record<string, unknown>>()
      .notNull(),
    createdByUserId: text('created_by_user_id').notNull(),
    createdAtUtc: timestamp('created_at_utc', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('audit_revisions_entity_idx').on(table.entityType, table.entityId)],
);

export const auditEvents = pgTable(
  'audit_events',
  {
    id: text('id').primaryKey(),
    occurredAtUtc: timestamp('occurred_at_utc', { withTimezone: true }).notNull().defaultNow(),
    actorId: text('actor_id').notNull(),
    actorRole: text('actor_role').notNull(),
    category: text('category', {
      enum: ['auth', 'security', 'content', 'media', 'governance', 'enquiry', 'legal', 'system'],
    }).notNull(),
    action: text('action').notNull(),
    outcome: text('outcome', { enum: ['success', 'failure', 'denied'] }).notNull(),
    entityType: text('entity_type'),
    entityId: text('entity_id'),
    revision: integer('revision'),
    correlationId: text('correlation_id').notNull(),
    beforeRedactedJson: jsonb('before_redacted_json').$type<Record<string, unknown>>(),
    afterRedactedJson: jsonb('after_redacted_json').$type<Record<string, unknown>>(),
    changedFieldsJson: jsonb('changed_fields_json').$type<string[]>(),
    redactedFieldsJson: jsonb('redacted_fields_json').$type<string[]>(),
    referenceRevisionId: text('reference_revision_id').references(() => auditRevisions.id, {
      onDelete: 'restrict',
    }),
    referenceHash: text('reference_hash'),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>(),
    previousEventHash: text('previous_event_hash'),
    eventHash: text('event_hash').notNull(),
  },
  (table) => [
    index('audit_events_occurred_idx').on(table.occurredAtUtc),
    index('audit_events_actor_idx').on(table.actorId),
    index('audit_events_action_idx').on(table.action),
    index('audit_events_entity_idx').on(table.entityType, table.entityId),
    index('audit_events_outcome_idx').on(table.outcome),
    check('audit_events_outcome_check', sql`${table.outcome} IN ('success', 'failure', 'denied')`),
  ],
);
