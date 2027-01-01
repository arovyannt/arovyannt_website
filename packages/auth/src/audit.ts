import 'server-only';
import { and, desc, eq, gte, ilike, lte, or, sql } from 'drizzle-orm';
import type { AuditActionCategory, AuditOutcome } from '@arovyannt/contracts';
import { auditEvents, auditRevisions, type AppDb } from '@arovyannt/db';
import { createCorrelationId, redactRecord } from '@arovyannt/utils';
import { canonicalJson, sha256Hex } from './crypto';

const LARGE_DIFF_THRESHOLD_BYTES = 4096;

export interface RecordAuditInput {
  actorId: string;
  actorRole: string;
  category: AuditActionCategory;
  action: string;
  outcome: AuditOutcome;
  entityType?: string;
  entityId?: string;
  revision?: number;
  correlationId?: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
}

function computeFieldDiff(
  before?: Record<string, unknown>,
  after?: Record<string, unknown>,
): {
  changedFields: string[];
  redactedFields: string[];
  beforeDiff: Record<string, unknown> | null;
  afterDiff: Record<string, unknown> | null;
} {
  if (!before && !after) {
    return { changedFields: [], redactedFields: [], beforeDiff: null, afterDiff: null };
  }
  const safeBefore = before ? redactRecord(before) : {};
  const safeAfter = after ? redactRecord(after) : {};
  const allKeys = Array.from(new Set([...Object.keys(safeBefore), ...Object.keys(safeAfter)]));
  const changedFields: string[] = [];
  const redactedFields: string[] = [];
  const beforeDiff: Record<string, unknown> = {};
  const afterDiff: Record<string, unknown> = {};

  for (const key of allKeys) {
    const bv = safeBefore[key];
    const av = safeAfter[key];
    if (canonicalJson(bv) !== canonicalJson(av)) {
      changedFields.push(key);
      if (before) beforeDiff[key] = bv;
      if (after) afterDiff[key] = av;
    }
    if (bv === '[REDACTED]' || av === '[REDACTED]') {
      redactedFields.push(key);
    }
  }

  return {
    changedFields,
    redactedFields,
    beforeDiff: Object.keys(beforeDiff).length > 0 ? beforeDiff : null,
    afterDiff: Object.keys(afterDiff).length > 0 ? afterDiff : null,
  };
}

/**
 * Append-only hash-chained audit writer.
 * - Acquires transaction-scoped `pg_advisory_xact_lock` so chain-head selection and append
 *   are strictly serialized across concurrent writers and pooled PostgreSQL connections.
 * - Enforces strictly monotonic `occurred_at_utc` for new events (+1ms only on sub-ms burst
 *   collisions) so ordering by `(occurred_at_utc, id)` matches the exact linked-list chain.
 *   Never modifies or backdates existing rows.
 * - Lock-ordering rule: callers passing an open `tx` should acquire row locks before calling
 *   `recordAuditEvent(tx, ...)` to prevent deadlocks.
 * - Field-level redacted diffs for ordinary updates; immutable revision snapshot when > 4 KB.
 * - Never persists secrets, passwords, tokens, or recovery codes.
 */
export async function recordAuditEvent(
  db: AppDb,
  input: RecordAuditInput,
): Promise<{ id: string; eventHash: string; referenceRevisionId: string | null }> {
  const id = `aud_${crypto.randomUUID().replace(/-/g, '')}`;
  const correlationId = input.correlationId ?? createCorrelationId();
  const diff = computeFieldDiff(input.before, input.after);
  const safeMetadata = input.metadata ? redactRecord(input.metadata) : null;

  const serializedDiff = canonicalJson({
    before: diff.beforeDiff,
    after: diff.afterDiff,
  });

  return db.transaction(async (tx) => {
    // Transaction-scoped advisory lock (PgBouncer transaction-pooling safe; released on COMMIT/ROLLBACK).
    await tx.execute(sql`SELECT pg_advisory_xact_lock(4819203711559::bigint)`);

    const [lastEvent] = await tx
      .select({
        eventHash: auditEvents.eventHash,
        occurredAtUtc: auditEvents.occurredAtUtc,
      })
      .from(auditEvents)
      .orderBy(desc(auditEvents.occurredAtUtc), desc(auditEvents.id))
      .limit(1);

    const nowMs = Date.now();
    const lastMs = lastEvent?.occurredAtUtc ? lastEvent.occurredAtUtc.getTime() : null;
    const occurredAt = lastMs !== null && nowMs <= lastMs ? new Date(lastMs + 1) : new Date(nowMs);

    let referenceRevisionId: string | null = null;
    let referenceHash: string | null = null;
    let beforeStored = diff.beforeDiff;
    let afterStored = diff.afterDiff;

    if (serializedDiff.length > LARGE_DIFF_THRESHOLD_BYTES && input.entityType && input.entityId) {
      const revId = `rev_${crypto.randomUUID().replace(/-/g, '')}`;
      const snapshot = {
        before: input.before ? redactRecord(input.before) : null,
        after: input.after ? redactRecord(input.after) : null,
      };
      const contentHash = sha256Hex(canonicalJson(snapshot));
      await tx.insert(auditRevisions).values({
        id: revId,
        entityType: input.entityType,
        entityId: input.entityId,
        revision: input.revision ?? 1,
        contentHash,
        snapshotRedactedJson: snapshot,
        createdByUserId: input.actorId,
        createdAtUtc: occurredAt,
      });
      referenceRevisionId = revId;
      referenceHash = contentHash;
      // Keep field list + explicit reference marker instead of duplicating large payloads.
      beforeStored = { _ref: revId, _notice: 'Large payload stored in audit_revisions' };
      afterStored = { _ref: revId, _hash: contentHash };
    }

    const previousEventHash = lastEvent?.eventHash ?? null;
    const eventHash = sha256Hex(
      canonicalJson({
        id,
        occurredAtUtc: occurredAt.toISOString(),
        actorId: input.actorId,
        actorRole: input.actorRole,
        category: input.category,
        action: input.action,
        outcome: input.outcome,
        entityType: input.entityType ?? null,
        entityId: input.entityId ?? null,
        revision: input.revision ?? null,
        correlationId,
        changedFields: diff.changedFields,
        referenceHash,
        previousEventHash,
      }),
    );

    await tx.insert(auditEvents).values({
      id,
      occurredAtUtc: occurredAt,
      actorId: input.actorId,
      actorRole: input.actorRole,
      category: input.category,
      action: input.action,
      outcome: input.outcome,
      entityType: input.entityType ?? null,
      entityId: input.entityId ?? null,
      revision: input.revision ?? null,
      correlationId,
      beforeRedactedJson: beforeStored,
      afterRedactedJson: afterStored,
      changedFieldsJson: diff.changedFields,
      redactedFieldsJson: diff.redactedFields,
      referenceRevisionId,
      referenceHash,
      metadataJson: safeMetadata,
      previousEventHash,
      eventHash,
    });

    return { id, eventHash, referenceRevisionId };
  });
}

export interface AuditSearchFilters {
  actorId?: string;
  action?: string;
  category?: AuditActionCategory;
  entityType?: string;
  outcome?: AuditOutcome;
  fromUtc?: string;
  toUtc?: string;
  q?: string;
  page?: number;
  pageSize?: number;
}

export async function searchAuditEvents(db: AppDb, filters: AuditSearchFilters = {}) {
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 25));
  const conditions = [];

  if (filters.actorId) conditions.push(eq(auditEvents.actorId, filters.actorId));
  if (filters.action) conditions.push(ilike(auditEvents.action, `%${filters.action}%`));
  if (filters.category) conditions.push(eq(auditEvents.category, filters.category));
  if (filters.entityType) conditions.push(eq(auditEvents.entityType, filters.entityType));
  if (filters.outcome) conditions.push(eq(auditEvents.outcome, filters.outcome));
  if (filters.fromUtc) conditions.push(gte(auditEvents.occurredAtUtc, new Date(filters.fromUtc)));
  if (filters.toUtc) conditions.push(lte(auditEvents.occurredAtUtc, new Date(filters.toUtc)));
  if (filters.q) {
    const pattern = `%${filters.q}%`;
    conditions.push(
      or(
        ilike(auditEvents.action, pattern),
        ilike(auditEvents.actorId, pattern),
        ilike(auditEvents.entityId, pattern),
        ilike(auditEvents.correlationId, pattern),
      ),
    );
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const [countRow] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(auditEvents)
    .where(whereClause);

  const items = await db
    .select()
    .from(auditEvents)
    .where(whereClause)
    .orderBy(desc(auditEvents.occurredAtUtc), desc(auditEvents.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  return {
    items,
    total: Number(countRow?.total ?? 0),
    page,
    pageSize,
  };
}
