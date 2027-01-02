import 'server-only';
import { randomUUID } from 'node:crypto';
import { and, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import {
  CRITICAL_CONFIRMATION_PHRASE,
  CreateContentDraftInputSchema,
  ORDINARY_PUBLISHED_SNAPSHOT_LIMIT,
  PublishContentInputSchema,
  RequestContentApprovalInputSchema,
  RollbackContentToDraftInputSchema,
  SaveContentRevisionInputSchema,
  ScheduleContentPublicationInputSchema,
  SubmitContentApprovalDecisionInputSchema,
  URGENT_PUBLISH_ACK_PHRASE,
  UnpublishContentInputSchema,
  buildContentCacheTags,
  validateSectionVisibility,
  type ContentClassification,
  type ContentType,
} from '@arovyannt/contracts';
import {
  approvalRequests,
  backgroundJobs,
  cacheInvalidationEvents,
  contentApprovalDecisions,
  contentApprovalRequests,
  contentItems,
  contentMediaRefs,
  contentRevisions,
  contentSchedules,
  legalContentVersions,
  outboxEvents,
  type AppDb,
} from '@arovyannt/db';
import { AppError } from '@arovyannt/utils';
import { recordAuditEvent } from './audit';
import { hashPayload } from './crypto';
import { enqueueNotification, resolvePeerDirectors } from './notifications';
import { hasPermission, requirePermission, type ActorContext } from './rbac';
import { isSessionFreshForOperation, type SessionGuardResult } from './session';

/**
 * Structured CMS backend service (M05 Batch B2).
 * Enforces D-36 (fixed sections), D-37 (scheduling & draft-only rollback), D-38 (dual retention &
 * immutable legal archive), D-39 (ordinary peer vs urgent bypass vs 2-director legal quorum),
 * D-42 (targeted immediate withdrawal invalidation), D-44 (Zod AST, zero HTML/italics).
 *
 * Security rule: denial audit events are ALWAYS recorded outside rolled-back transactions.
 */

function assertFreshIfProvided(guard: SessionGuardResult | undefined, operationKey: string): void {
  if (!guard) return;
  if (!isSessionFreshForOperation(guard, operationKey)) {
    throw new AppError({
      code: 'REAUTH_REQUIRED',
      message: 'Fresh re-authentication is required for this publishing action.',
      statusCode: 401,
    });
  }
}

export function computeContentPayloadHash(input: {
  contentType: ContentType;
  slug: string;
  bodyAst: Record<string, unknown>;
  sectionVisibility: Record<string, boolean>;
  seoMeta: Record<string, unknown>;
}): string {
  return hashPayload({
    contentType: input.contentType,
    slug: input.slug,
    bodyAst: input.bodyAst,
    sectionVisibility: input.sectionVisibility,
    seoMeta: input.seoMeta,
  });
}

function assertValidTimezone(tz: string): void {
  try {
    Intl.DateTimeFormat('en-IN', { timeZone: tz });
  } catch {
    throw new AppError({
      code: 'VALIDATION_ERROR',
      message: `Invalid IANA timezone "${tz}".`,
      statusCode: 400,
    });
  }
}

function parseOrThrow<T>(
  parsed:
    | { success: true; data: T }
    | { success: false; error: { issues: Array<{ path: PropertyKey[]; message: string }> } },
): T {
  if (parsed.success) return parsed.data;
  throw new AppError({
    code: 'VALIDATION_ERROR',
    message: parsed.error.issues[0]?.message ?? 'Invalid request payload.',
    statusCode: 400,
    details: parsed.error.issues.map((i) => ({
      field: i.path.map(String).join('.') || 'root',
      message: i.message,
    })),
  });
}

function wrapSectionVisibility(
  contentType: ContentType,
  raw: Record<string, boolean>,
): Record<string, boolean> {
  try {
    return validateSectionVisibility(contentType, raw);
  } catch (err) {
    throw new AppError({
      code: 'VALIDATION_ERROR',
      message: err instanceof Error ? err.message : 'Invalid section visibility configuration.',
      statusCode: 400,
    });
  }
}

async function syncMediaRefs(
  tx: Parameters<Parameters<AppDb['transaction']>[0]>[0],
  contentItemId: string,
  revisionId: string,
  refs: ReadonlyArray<{ mediaAssetId: string; refRole: 'body' | 'cover' | 'og' | 'document' }>,
): Promise<void> {
  if (refs.length === 0) return;
  const seen = new Set<string>();
  for (const ref of refs) {
    const key = `${ref.mediaAssetId}:${ref.refRole}`;
    if (seen.has(key)) continue;
    seen.add(key);
    await tx.insert(contentMediaRefs).values({
      id: `cmr_${randomUUID().replace(/-/g, '')}`,
      mediaAssetId: ref.mediaAssetId,
      contentItemId,
      revisionId,
      refRole: ref.refRole,
      isActivePin: true,
    });
  }
}

async function pruneOrdinarySnapshots(
  tx: Parameters<Parameters<AppDb['transaction']>[0]>[0],
  contentItemId: string,
  currentPublishedRevisionId: string,
): Promise<number> {
  const snapshots = await tx
    .select({ id: contentRevisions.id })
    .from(contentRevisions)
    .where(
      and(
        eq(contentRevisions.contentItemId, contentItemId),
        eq(contentRevisions.isPublishedSnapshot, true),
        isNull(contentRevisions.prunedAtUtc),
      ),
    )
    .orderBy(desc(contentRevisions.publishedAtUtc), desc(contentRevisions.revisionNumber));

  if (snapshots.length <= ORDINARY_PUBLISHED_SNAPSHOT_LIMIT) return 0;

  // Protect revisions pinned by active approval requests or pending schedules (D-38).
  // Execute sequentially on `tx` to avoid `pg@9` concurrent-query deprecation warnings.
  const activeApprovals = await tx
    .select({ revisionId: contentApprovalRequests.revisionId })
    .from(contentApprovalRequests)
    .where(
      and(
        eq(contentApprovalRequests.contentItemId, contentItemId),
        inArray(contentApprovalRequests.status, ['pending', 'changes_requested', 'approved']),
      ),
    );
  const activeSchedules = await tx
    .select({ revisionId: contentSchedules.revisionId })
    .from(contentSchedules)
    .where(
      and(
        eq(contentSchedules.contentItemId, contentItemId),
        eq(contentSchedules.status, 'pending'),
      ),
    );

  const protectedIds = new Set<string>([
    currentPublishedRevisionId,
    ...activeApprovals.map((a) => a.revisionId),
    ...activeSchedules.map((s) => s.revisionId),
  ]);

  const candidates = snapshots.slice(ORDINARY_PUBLISHED_SNAPSHOT_LIMIT);
  let prunedCount = 0;
  const now = new Date();
  for (const snap of candidates) {
    if (protectedIds.has(snap.id)) continue;
    await tx
      .update(contentRevisions)
      .set({ prunedAtUtc: now, bodyAstJson: {} })
      .where(eq(contentRevisions.id, snap.id));
    prunedCount += 1;
  }
  return prunedCount;
}

export async function createContentDraft(
  db: AppDb,
  actor: ActorContext,
  rawInput: unknown,
): Promise<{ contentItemId: string; revisionId: string; payloadHash: string; version: number }> {
  await requirePermission(db, actor, 'content:write');
  const input = parseOrThrow(CreateContentDraftInputSchema.safeParse(rawInput));
  const sectionVisibility = wrapSectionVisibility(input.contentType, input.sectionVisibility);

  const effectiveClassification: ContentClassification =
    input.contentType === 'legal_policy' && input.classification === 'ordinary'
      ? 'legal'
      : input.classification;

  const contentItemId = `ci_${randomUUID().replace(/-/g, '')}`;
  const revisionId = `crev_${randomUUID().replace(/-/g, '')}`;
  const payloadHash = computeContentPayloadHash({
    contentType: input.contentType,
    slug: input.slug,
    bodyAst: input.bodyAst,
    sectionVisibility,
    seoMeta: input.seoMeta,
  });

  await db.transaction(async (tx) => {
    await tx.insert(contentItems).values({
      id: contentItemId,
      contentType: input.contentType,
      slug: input.slug,
      classification: effectiveClassification,
      sectionVisibilityJson: sectionVisibility,
      seoMetaJson: input.seoMeta,
      status: 'draft',
      version: 1,
      createdByUserId: actor.userId,
    });
    await tx.insert(contentRevisions).values({
      id: revisionId,
      contentItemId,
      revisionNumber: 1,
      isPublishedSnapshot: false,
      bodyAstJson: input.bodyAst,
      sectionVisibilitySnapshotJson: sectionVisibility,
      seoSnapshotJson: input.seoMeta,
      payloadHash,
      changeSummary: input.changeSummary,
      authorId: actor.userId,
      version: 1,
    });
    await syncMediaRefs(tx, contentItemId, revisionId, input.mediaAssetIds);
  });

  await recordAuditEvent(db, {
    actorId: actor.userId,
    actorRole: actor.role,
    category: 'content',
    action: 'content.draft_created',
    outcome: 'success',
    entityType: 'content_item',
    entityId: contentItemId,
    revision: 1,
    correlationId: actor.correlationId,
    after: {
      contentType: input.contentType,
      slug: input.slug,
      classification: effectiveClassification,
      payloadHash,
    },
  });

  return { contentItemId, revisionId, payloadHash, version: 1 };
}

export async function saveContentDraftRevision(
  db: AppDb,
  actor: ActorContext,
  rawInput: unknown,
): Promise<{ revisionId: string; revisionNumber: number; payloadHash: string; version: number }> {
  await requirePermission(db, actor, 'content:write');
  const input = parseOrThrow(SaveContentRevisionInputSchema.safeParse(rawInput));

  const [item] = await db
    .select()
    .from(contentItems)
    .where(eq(contentItems.id, input.contentItemId))
    .limit(1);
  if (!item) {
    throw new AppError({
      code: 'NOT_FOUND',
      message: 'Content item not found.',
      statusCode: 404,
    });
  }

  const nextSectionVisibility = wrapSectionVisibility(
    item.contentType as ContentType,
    input.sectionVisibility ?? item.sectionVisibilityJson,
  );
  const nextSeoMeta = input.seoMeta ?? item.seoMetaJson;
  const payloadHash = computeContentPayloadHash({
    contentType: item.contentType as ContentType,
    slug: item.slug,
    bodyAst: input.bodyAst,
    sectionVisibility: nextSectionVisibility,
    seoMeta: nextSeoMeta,
  });

  const revisionId = `crev_${randomUUID().replace(/-/g, '')}`;
  const outcome = await db.transaction(async (tx) => {
    const updatedItem = await tx
      .update(contentItems)
      .set({
        sectionVisibilityJson: nextSectionVisibility,
        seoMetaJson: nextSeoMeta,
        // Preserve current_published_revision_id and published status while editing a new draft.
        version: sql`${contentItems.version} + 1`,
        updatedAt: new Date(),
      })
      .where(and(eq(contentItems.id, item.id), eq(contentItems.version, input.expectedVersion)))
      .returning({ version: contentItems.version });

    if (updatedItem.length === 0) {
      return null;
    }

    const [maxRev] = await tx
      .select({ maxNum: sql<number>`coalesce(max(${contentRevisions.revisionNumber}), 0)::int` })
      .from(contentRevisions)
      .where(eq(contentRevisions.contentItemId, item.id));
    const revisionNumber = Number(maxRev?.maxNum ?? 0) + 1;

    await tx.insert(contentRevisions).values({
      id: revisionId,
      contentItemId: item.id,
      revisionNumber,
      isPublishedSnapshot: false,
      bodyAstJson: input.bodyAst,
      sectionVisibilitySnapshotJson: nextSectionVisibility,
      seoSnapshotJson: nextSeoMeta,
      payloadHash,
      changeSummary: input.changeSummary,
      authorId: actor.userId,
      version: 1,
    });

    await syncMediaRefs(tx, item.id, revisionId, input.mediaAssetIds);

    // Invalidate open approvals tied to older payload hashes.
    await tx
      .update(contentApprovalRequests)
      .set({ status: 'invalidated', updatedAtUtc: new Date() })
      .where(
        and(
          eq(contentApprovalRequests.contentItemId, item.id),
          inArray(contentApprovalRequests.status, ['pending', 'approved']),
          ne(contentApprovalRequests.boundPayloadHash, payloadHash),
        ),
      );

    // Cancel pending schedules tied to older payload hashes and mark their jobs stale.
    const staleSchedules = await tx
      .update(contentSchedules)
      .set({ status: 'cancelled', updatedAtUtc: new Date() })
      .where(
        and(
          eq(contentSchedules.contentItemId, item.id),
          eq(contentSchedules.status, 'pending'),
          ne(contentSchedules.boundPayloadHash, payloadHash),
        ),
      )
      .returning({ jobId: contentSchedules.jobId });

    for (const sch of staleSchedules) {
      if (sch.jobId) {
        await tx
          .update(backgroundJobs)
          .set({ status: 'cancelled_stale', updatedAtUtc: new Date() })
          .where(and(eq(backgroundJobs.id, sch.jobId), eq(backgroundJobs.status, 'queued')));
      }
    }

    return { revisionNumber, version: updatedItem[0]!.version };
  });

  if (!outcome) {
    throw new AppError({
      code: 'CONFLICT',
      message: 'Content item was modified concurrently. Reload and retry.',
      statusCode: 409,
    });
  }

  await recordAuditEvent(db, {
    actorId: actor.userId,
    actorRole: actor.role,
    category: 'content',
    action: 'content.revision_saved',
    outcome: 'success',
    entityType: 'content_item',
    entityId: item.id,
    revision: outcome.revisionNumber,
    correlationId: actor.correlationId,
    after: { revisionId, revisionNumber: outcome.revisionNumber, payloadHash },
  });

  return {
    revisionId,
    revisionNumber: outcome.revisionNumber,
    payloadHash,
    version: outcome.version,
  };
}

export async function requestContentApproval(
  db: AppDb,
  actor: ActorContext,
  rawInput: unknown,
): Promise<{ requestId: string; boundPayloadHash: string }> {
  await requirePermission(db, actor, 'content:write');
  const input = parseOrThrow(RequestContentApprovalInputSchema.safeParse(rawInput));

  const [item] = await db
    .select()
    .from(contentItems)
    .where(eq(contentItems.id, input.contentItemId))
    .limit(1);
  if (!item) {
    throw new AppError({ code: 'NOT_FOUND', message: 'Content item not found.', statusCode: 404 });
  }

  const [rev] = await db
    .select()
    .from(contentRevisions)
    .where(
      and(eq(contentRevisions.id, input.revisionId), eq(contentRevisions.contentItemId, item.id)),
    )
    .limit(1);
  if (!rev || rev.prunedAtUtc) {
    throw new AppError({
      code: 'NOT_FOUND',
      message: 'Active content revision not found.',
      statusCode: 404,
    });
  }

  if (item.classification !== 'ordinary') {
    if (!input.linkedGovernanceRequestId) {
      throw new AppError({
        code: 'APPROVAL_REQUIRED',
        message:
          'Legal and critical content approval requests must link to a 2-director M04 governance request.',
        statusCode: 400,
      });
    }
    const [gov] = await db
      .select()
      .from(approvalRequests)
      .where(eq(approvalRequests.id, input.linkedGovernanceRequestId))
      .limit(1);
    if (
      !gov ||
      gov.targetResourceType !== 'content_item' ||
      gov.targetResourceId !== item.id ||
      gov.payloadHash !== rev.payloadHash ||
      gov.quorumRequired < 2
    ) {
      throw new AppError({
        code: 'VALIDATION_ERROR',
        message:
          'Linked governance request must target this exact content item and payload hash with dual-director quorum.',
        statusCode: 400,
      });
    }
  }

  const requestId = `car_${randomUUID().replace(/-/g, '')}`;
  await db.insert(contentApprovalRequests).values({
    id: requestId,
    contentItemId: item.id,
    revisionId: rev.id,
    boundPayloadHash: rev.payloadHash,
    classification: item.classification,
    linkedGovernanceRequestId: input.linkedGovernanceRequestId ?? null,
    status: 'pending',
    requestedByUserId: actor.userId,
    urgentBypassUsed: false,
  });

  await recordAuditEvent(db, {
    actorId: actor.userId,
    actorRole: actor.role,
    category: item.classification === 'ordinary' ? 'content' : 'legal',
    action: 'content.approval_requested',
    outcome: 'success',
    entityType: 'content_approval_request',
    entityId: requestId,
    revision: rev.revisionNumber,
    correlationId: actor.correlationId,
    after: {
      contentItemId: item.id,
      revisionId: rev.id,
      classification: item.classification,
      boundPayloadHash: rev.payloadHash,
      linkedGovernanceRequestId: input.linkedGovernanceRequestId ?? null,
    },
  });

  return { requestId, boundPayloadHash: rev.payloadHash };
}

export async function submitContentApprovalDecision(
  db: AppDb,
  actor: ActorContext,
  rawInput: unknown,
): Promise<{ status: 'approved' | 'rejected' | 'changes_requested' }> {
  await requirePermission(db, actor, 'content:approve_ordinary');
  const input = parseOrThrow(SubmitContentApprovalDecisionInputSchema.safeParse(rawInput));

  const [req] = await db
    .select()
    .from(contentApprovalRequests)
    .where(eq(contentApprovalRequests.id, input.requestId))
    .limit(1);
  if (!req) {
    throw new AppError({
      code: 'NOT_FOUND',
      message: 'Content approval request not found.',
      statusCode: 404,
    });
  }

  if (req.classification !== 'ordinary') {
    await recordAuditEvent(db, {
      actorId: actor.userId,
      actorRole: actor.role,
      category: 'legal',
      action: 'content.legal_editorial_approval_blocked',
      outcome: 'denied',
      entityType: 'content_approval_request',
      entityId: req.id,
      correlationId: actor.correlationId,
    });
    throw new AppError({
      code: 'FORBIDDEN',
      message: 'Legal and critical content must be approved through 2-director M04 governance.',
      statusCode: 403,
    });
  }

  const [rev] = await db
    .select({ authorId: contentRevisions.authorId })
    .from(contentRevisions)
    .where(eq(contentRevisions.id, req.revisionId))
    .limit(1);

  if (req.requestedByUserId === actor.userId || rev?.authorId === actor.userId) {
    // Persist denial audit strictly outside any rolled-back transaction.
    await recordAuditEvent(db, {
      actorId: actor.userId,
      actorRole: actor.role,
      category: 'content',
      action: 'content.self_approval_blocked',
      outcome: 'denied',
      entityType: 'content_approval_request',
      entityId: req.id,
      correlationId: actor.correlationId,
    });
    throw new AppError({
      code: 'FORBIDDEN',
      message: 'Authors cannot approve their own content submissions.',
      statusCode: 403,
    });
  }

  if (req.status !== 'pending' && req.status !== 'changes_requested') {
    throw new AppError({
      code: 'CONFLICT',
      message: `Cannot submit decision on request in status "${req.status}".`,
      statusCode: 409,
    });
  }

  if (req.boundPayloadHash !== input.expectedPayloadHash) {
    throw new AppError({
      code: 'CONFLICT',
      message: 'Content revision hash changed since review opened. Reload and review again.',
      statusCode: 409,
    });
  }

  const nextStatus =
    input.decision === 'approve'
      ? 'approved'
      : input.decision === 'reject'
        ? 'rejected'
        : 'changes_requested';

  const applied = await db.transaction(async (tx) => {
    // Conditional transition prevents concurrent edits from being reverted to approved.
    const updatedReq = await tx
      .update(contentApprovalRequests)
      .set({ status: nextStatus, updatedAtUtc: new Date() })
      .where(
        and(
          eq(contentApprovalRequests.id, req.id),
          inArray(contentApprovalRequests.status, ['pending', 'changes_requested']),
          eq(contentApprovalRequests.boundPayloadHash, input.expectedPayloadHash),
        ),
      )
      .returning({ id: contentApprovalRequests.id });

    if (updatedReq.length === 0) {
      return false;
    }

    await tx.insert(contentApprovalDecisions).values({
      id: `cad_${randomUUID().replace(/-/g, '')}`,
      requestId: req.id,
      reviewerUserId: actor.userId,
      boundPayloadHash: req.boundPayloadHash,
      decision: input.decision,
      comment: input.comment,
    });
    return true;
  });

  if (!applied) {
    throw new AppError({
      code: 'CONFLICT',
      message: 'Approval request changed or was invalidated concurrently. Reload and retry.',
      statusCode: 409,
    });
  }

  await recordAuditEvent(db, {
    actorId: actor.userId,
    actorRole: actor.role,
    category: 'content',
    action: `content.approval_${nextStatus}`,
    outcome: 'success',
    entityType: 'content_approval_request',
    entityId: req.id,
    correlationId: actor.correlationId,
    after: { decision: input.decision, boundPayloadHash: req.boundPayloadHash },
  });

  return { status: nextStatus };
}

export async function publishContentRevision(
  db: AppDb,
  actor: ActorContext,
  rawInput: unknown,
  options: { envMarker?: string; sessionGuard?: SessionGuardResult } = {},
): Promise<{
  publishedVersionNumber: number;
  legalVersionId: string | null;
  prunedCount: number;
  invalidationEventId: string;
}> {
  const input = parseOrThrow(PublishContentInputSchema.safeParse(rawInput));
  const envMarker = options.envMarker ?? process.env.APP_ENV ?? 'development';

  const [item] = await db
    .select()
    .from(contentItems)
    .where(eq(contentItems.id, input.contentItemId))
    .limit(1);
  if (!item) {
    throw new AppError({ code: 'NOT_FOUND', message: 'Content item not found.', statusCode: 404 });
  }

  const [rev] = await db
    .select()
    .from(contentRevisions)
    .where(
      and(eq(contentRevisions.id, input.revisionId), eq(contentRevisions.contentItemId, item.id)),
    )
    .limit(1);
  if (!rev || rev.prunedAtUtc) {
    throw new AppError({
      code: 'NOT_FOUND',
      message: 'Active content revision not found.',
      statusCode: 404,
    });
  }

  const isLegalOrCritical = item.classification !== 'ordinary';
  let legalGovernanceRequestId: string | null = null;
  let approvalRequestIdForUrgent: string | null = null;

  if (isLegalOrCritical) {
    if (input.urgentBypass) {
      await recordAuditEvent(db, {
        actorId: actor.userId,
        actorRole: actor.role,
        category: 'legal',
        action: 'content.legal_bypass_blocked',
        outcome: 'denied',
        entityType: 'content_item',
        entityId: item.id,
        correlationId: actor.correlationId,
      });
      throw new AppError({
        code: 'FORBIDDEN',
        message: 'Urgent publishing bypass is strictly prohibited for legal and critical content.',
        statusCode: 403,
      });
    }

    await requirePermission(db, actor, 'content:publish_legal');
    assertFreshIfProvided(options.sessionGuard, 'content.publish_legal');

    if (input.confirmationPhrase?.trim() !== CRITICAL_CONFIRMATION_PHRASE) {
      throw new AppError({
        code: 'VALIDATION_ERROR',
        message: `Type "${CRITICAL_CONFIRMATION_PHRASE}" to publish legal or critical content.`,
        statusCode: 400,
      });
    }
    if (!input.legalVersionLabel || !input.approvalRequestId) {
      throw new AppError({
        code: 'APPROVAL_REQUIRED',
        message:
          'Legal/critical publishing requires legalVersionLabel and an approved content approval request linked to executed 2-director quorum.',
        statusCode: 400,
      });
    }

    const [contentReq] = await db
      .select()
      .from(contentApprovalRequests)
      .where(
        and(
          eq(contentApprovalRequests.id, input.approvalRequestId),
          eq(contentApprovalRequests.contentItemId, item.id),
          eq(contentApprovalRequests.revisionId, rev.id),
        ),
      )
      .limit(1);

    if (
      !contentReq ||
      !contentReq.linkedGovernanceRequestId ||
      contentReq.classification === 'ordinary' ||
      contentReq.boundPayloadHash !== rev.payloadHash ||
      contentReq.status === 'invalidated' ||
      contentReq.status === 'rejected'
    ) {
      throw new AppError({
        code: 'APPROVAL_REQUIRED',
        message: 'No valid linked M04 governance request found for this legal/critical revision.',
        statusCode: 403,
      });
    }

    const [gov] = await db
      .select()
      .from(approvalRequests)
      .where(eq(approvalRequests.id, contentReq.linkedGovernanceRequestId))
      .limit(1);

    if (
      !gov ||
      gov.status !== 'executed' ||
      gov.targetResourceType !== 'content_item' ||
      gov.targetResourceId !== item.id ||
      gov.payloadHash !== rev.payloadHash ||
      gov.quorumRequired < 2
    ) {
      await recordAuditEvent(db, {
        actorId: actor.userId,
        actorRole: actor.role,
        category: 'legal',
        action: 'content.legal_quorum_missing',
        outcome: 'denied',
        entityType: 'content_item',
        entityId: item.id,
        correlationId: actor.correlationId,
      });
      throw new AppError({
        code: 'APPROVAL_REQUIRED',
        message:
          'Legal/critical publishing requires an executed 2-director M04 governance request matching this exact payload hash.',
        statusCode: 403,
      });
    }

    legalGovernanceRequestId = gov.id;
  } else if (input.urgentBypass) {
    await requirePermission(db, actor, 'content:publish_urgent');
    assertFreshIfProvided(options.sessionGuard, 'content.publish_urgent');

    if (input.urgentAckPhrase !== URGENT_PUBLISH_ACK_PHRASE) {
      throw new AppError({
        code: 'VALIDATION_ERROR',
        message: `Type "${URGENT_PUBLISH_ACK_PHRASE}" to authorize urgent publishing.`,
        statusCode: 400,
      });
    }
    if (!input.urgentReason || input.urgentReason.trim().length < 10) {
      throw new AppError({
        code: 'VALIDATION_ERROR',
        message: 'Urgent bypass requires a justification of at least 10 characters.',
        statusCode: 400,
      });
    }
    approvalRequestIdForUrgent = `car_${randomUUID().replace(/-/g, '')}`;
  } else {
    await requirePermission(db, actor, 'content:publish_ordinary');
    assertFreshIfProvided(options.sessionGuard, 'content.publish_ordinary');

    if (!input.approvalRequestId) {
      throw new AppError({
        code: 'APPROVAL_REQUIRED',
        message: 'Ordinary content publishing requires an independent peer-approved request.',
        statusCode: 403,
      });
    }

    const [contentReq] = await db
      .select()
      .from(contentApprovalRequests)
      .where(
        and(
          eq(contentApprovalRequests.id, input.approvalRequestId),
          eq(contentApprovalRequests.contentItemId, item.id),
          eq(contentApprovalRequests.revisionId, rev.id),
        ),
      )
      .limit(1);

    if (
      !contentReq ||
      contentReq.status !== 'approved' ||
      contentReq.boundPayloadHash !== rev.payloadHash
    ) {
      throw new AppError({
        code: 'APPROVAL_REQUIRED',
        message: 'Approval request is missing, stale, or not yet approved for this revision hash.',
        statusCode: 403,
      });
    }

    const decisions = await db
      .select()
      .from(contentApprovalDecisions)
      .where(
        and(
          eq(contentApprovalDecisions.requestId, contentReq.id),
          eq(contentApprovalDecisions.boundPayloadHash, rev.payloadHash),
          eq(contentApprovalDecisions.decision, 'approve'),
        ),
      );
    const hasIndependentApprover = decisions.some(
      (d) => d.reviewerUserId !== contentReq.requestedByUserId,
    );
    if (!hasIndependentApprover) {
      throw new AppError({
        code: 'FORBIDDEN',
        message: 'At least one independent peer approval is required before publishing.',
        statusCode: 403,
      });
    }
  }

  const now = new Date();
  const invalidationEventId = `inv_${randomUUID().replace(/-/g, '')}`;
  const outboxEventId = `evt_${randomUUID().replace(/-/g, '')}`;
  const tags = buildContentCacheTags(item.contentType as ContentType, item.slug);
  let legalVersionId: string | null = null;
  let prunedCount = 0;

  const txResult = await db
    .transaction(async (tx) => {
      const updated = await tx
        .update(contentItems)
        .set({
          status: 'published',
          currentPublishedRevisionId: rev.id,
          publishedVersionNumber: sql`${contentItems.publishedVersionNumber} + 1`,
          version: sql`${contentItems.version} + 1`,
          updatedAt: now,
        })
        .where(and(eq(contentItems.id, item.id), eq(contentItems.version, input.expectedVersion)))
        .returning({ publishedVersionNumber: contentItems.publishedVersionNumber });

      if (updated.length === 0) {
        return { ok: false as const, reason: 'version_conflict' as const };
      }
      const nextPubVersion = updated[0]!.publishedVersionNumber;

      await tx
        .update(contentRevisions)
        .set({
          isPublishedSnapshot: true,
          publishedAtUtc: now,
        })
        .where(eq(contentRevisions.id, rev.id));

      if (input.urgentBypass && approvalRequestIdForUrgent) {
        await tx.insert(contentApprovalRequests).values({
          id: approvalRequestIdForUrgent,
          contentItemId: item.id,
          revisionId: rev.id,
          boundPayloadHash: rev.payloadHash,
          classification: 'ordinary',
          status: 'published',
          requestedByUserId: actor.userId,
          urgentBypassUsed: true,
          urgentBypassReason: input.urgentReason!.trim(),
          urgentAckPhrase: URGENT_PUBLISH_ACK_PHRASE,
        });
      } else if (input.approvalRequestId) {
        const consumedReq = await tx
          .update(contentApprovalRequests)
          .set({ status: 'published', updatedAtUtc: now })
          .where(
            isLegalOrCritical
              ? and(
                  eq(contentApprovalRequests.id, input.approvalRequestId),
                  eq(contentApprovalRequests.contentItemId, item.id),
                  eq(contentApprovalRequests.revisionId, rev.id),
                  eq(contentApprovalRequests.boundPayloadHash, rev.payloadHash),
                  inArray(contentApprovalRequests.status, ['pending', 'approved']),
                )
              : and(
                  eq(contentApprovalRequests.id, input.approvalRequestId),
                  eq(contentApprovalRequests.contentItemId, item.id),
                  eq(contentApprovalRequests.revisionId, rev.id),
                  eq(contentApprovalRequests.boundPayloadHash, rev.payloadHash),
                  eq(contentApprovalRequests.status, 'approved'),
                ),
          )
          .returning({ id: contentApprovalRequests.id });
        if (consumedReq.length === 0) {
          throw new Error('APPROVAL_CONSUMED_CONFLICT');
        }
      }

      if (isLegalOrCritical && legalGovernanceRequestId && input.legalVersionLabel) {
        const [prevLegal] = await tx
          .select({ id: legalContentVersions.id })
          .from(legalContentVersions)
          .where(eq(legalContentVersions.contentItemId, item.id))
          .orderBy(desc(legalContentVersions.publishedAtUtc))
          .limit(1);

        legalVersionId = `lcv_${randomUUID().replace(/-/g, '')}`;
        await tx.insert(legalContentVersions).values({
          id: legalVersionId,
          contentItemId: item.id,
          previousVersionId: prevLegal?.id ?? null,
          versionLabel: input.legalVersionLabel,
          effectiveAtUtc: input.legalEffectiveAtUtc ? new Date(input.legalEffectiveAtUtc) : now,
          bodyAstJson: rev.bodyAstJson,
          contentHash: rev.payloadHash,
          approvalRequestId: legalGovernanceRequestId,
          publishedByUserId: actor.userId,
          publishedAtUtc: now,
        });
      } else {
        prunedCount = await pruneOrdinarySnapshots(tx, item.id, rev.id);
      }

      await tx.insert(cacheInvalidationEvents).values({
        id: `cie_${randomUUID().replace(/-/g, '')}`,
        eventId: invalidationEventId,
        contentItemId: item.id,
        revisionVersion: nextPubVersion,
        tagsJson: tags,
        pathsJson: [],
        urgency: 'immediate',
        status: 'pending',
      });

      await tx.insert(outboxEvents).values({
        id: `ob_${randomUUID().replace(/-/g, '')}`,
        eventId: outboxEventId,
        aggregateType: 'content_item',
        aggregateId: item.id,
        eventType: input.urgentBypass ? 'content.published_urgent' : 'content.published',
        envMarker,
        payloadJson: {
          contentItemId: item.id,
          revisionId: rev.id,
          publishedVersionNumber: nextPubVersion,
          invalidationEventId,
          tags,
        },
        status: 'pending',
      });

      await tx
        .insert(backgroundJobs)
        .values({
          id: `job_${randomUUID().replace(/-/g, '')}`,
          idempotencyKey: `cache_inv:${invalidationEventId}`,
          jobType: 'cache.invalidate_public',
          envMarker,
          payloadJson: { invalidationEventId, expireZero: false, tags },
          status: 'queued',
        })
        .onConflictDoNothing({ target: backgroundJobs.idempotencyKey });

      return { ok: true as const, nextPubVersion };
    })
    .catch((err: unknown) => {
      if (err instanceof Error && err.message === 'APPROVAL_CONSUMED_CONFLICT') {
        return { ok: false as const, reason: 'approval_conflict' as const };
      }
      throw err;
    });

  if (!txResult.ok) {
    throw new AppError({
      code: 'CONFLICT',
      message:
        txResult.reason === 'approval_conflict'
          ? 'Approval request was already consumed, invalidated, or rejected concurrently.'
          : 'Content item changed concurrently before publishing completed.',
      statusCode: 409,
    });
  }
  const publishedVersionNumber = txResult.nextPubVersion;

  await recordAuditEvent(db, {
    actorId: actor.userId,
    actorRole: actor.role,
    category: isLegalOrCritical ? 'legal' : 'content',
    action: input.urgentBypass ? 'content.published_urgent_bypass' : 'content.published',
    outcome: 'success',
    entityType: 'content_item',
    entityId: item.id,
    revision: rev.revisionNumber,
    correlationId: actor.correlationId,
    after: {
      revisionId: rev.id,
      publishedVersionNumber,
      payloadHash: rev.payloadHash,
      legalVersionId,
      prunedCount,
      urgentBypass: input.urgentBypass,
      urgentReason: input.urgentBypass ? input.urgentReason?.trim() : undefined,
    },
  });

  if (input.urgentBypass) {
    const directorTargets = await resolvePeerDirectors(db, actor.userId);
    if (directorTargets.length > 0) {
      await enqueueNotification(db, {
        templateKey: 'content.urgent_publish_bypass',
        dedupKey: `urgent_pub:${item.id}:${publishedVersionNumber}`,
        severity: 'warning',
        title: `Urgent publish bypass used on "${item.slug}"`,
        body: `Ordinary content item "${item.slug}" was published urgently (v${publishedVersionNumber}) with typed acknowledgement.`,
        actorId: actor.userId,
        resourceType: 'content_item',
        resourceId: item.id,
        correlationId: actor.correlationId,
        channels: ['in_app'],
        recipients: directorTargets,
        containsCustomerPii: false,
      });
    }
  }

  return { publishedVersionNumber, legalVersionId, prunedCount, invalidationEventId };
}

export async function unpublishContent(
  db: AppDb,
  actor: ActorContext,
  rawInput: unknown,
  options: { envMarker?: string; sessionGuard?: SessionGuardResult } = {},
): Promise<{ invalidationEventId: string; cancelledScheduleCount: number }> {
  await requirePermission(db, actor, 'content:unpublish');
  const input = parseOrThrow(UnpublishContentInputSchema.safeParse(rawInput));
  const envMarker = options.envMarker ?? process.env.APP_ENV ?? 'development';

  const [item] = await db
    .select()
    .from(contentItems)
    .where(eq(contentItems.id, input.contentItemId))
    .limit(1);
  if (!item) {
    throw new AppError({ code: 'NOT_FOUND', message: 'Content item not found.', statusCode: 404 });
  }

  if (item.classification !== 'ordinary') {
    await requirePermission(db, actor, 'content:publish_legal');
    assertFreshIfProvided(options.sessionGuard, 'content.unpublish_legal');
    if (input.confirmationPhrase?.trim() !== CRITICAL_CONFIRMATION_PHRASE) {
      throw new AppError({
        code: 'VALIDATION_ERROR',
        message: `Type "${CRITICAL_CONFIRMATION_PHRASE}" to withdraw legal or critical content.`,
        statusCode: 400,
      });
    }
  } else {
    assertFreshIfProvided(options.sessionGuard, 'content.unpublish_ordinary');
  }

  const invalidationEventId = `inv_${randomUUID().replace(/-/g, '')}`;
  const tags = buildContentCacheTags(item.contentType as ContentType, item.slug);
  const now = new Date();

  const updated = await db.transaction(async (tx) => {
    const res = await tx
      .update(contentItems)
      .set({ status: 'unpublished', version: sql`${contentItems.version} + 1`, updatedAt: now })
      .where(and(eq(contentItems.id, item.id), eq(contentItems.version, input.expectedVersion)))
      .returning({ publishedVersionNumber: contentItems.publishedVersionNumber });

    if (res.length === 0) return null;

    // Owner-approved improvement (M05 Batch C §9): transactionally cancel all pending
    // publication schedules and mark their queued jobs stale so emergency withdrawal
    // cannot be reversed by a previously scheduled job.
    const cancelledSchedules = await tx
      .update(contentSchedules)
      .set({ status: 'cancelled', updatedAtUtc: now })
      .where(
        and(eq(contentSchedules.contentItemId, item.id), eq(contentSchedules.status, 'pending')),
      )
      .returning({ id: contentSchedules.id, jobId: contentSchedules.jobId });

    const cancelledJobIds: string[] = [];
    for (const sch of cancelledSchedules) {
      if (sch.jobId) {
        const cancelledJobs = await tx
          .update(backgroundJobs)
          .set({ status: 'cancelled_stale', updatedAtUtc: now })
          .where(and(eq(backgroundJobs.id, sch.jobId), eq(backgroundJobs.status, 'queued')))
          .returning({ id: backgroundJobs.id });
        if (cancelledJobs[0]) cancelledJobIds.push(cancelledJobs[0].id);
      }
    }

    await tx.insert(cacheInvalidationEvents).values({
      id: `cie_${randomUUID().replace(/-/g, '')}`,
      eventId: invalidationEventId,
      contentItemId: item.id,
      revisionVersion: item.publishedVersionNumber + 1,
      tagsJson: tags,
      pathsJson: [],
      urgency: 'immediate',
      status: 'pending',
    });

    await tx
      .insert(backgroundJobs)
      .values({
        id: `job_${randomUUID().replace(/-/g, '')}`,
        idempotencyKey: `cache_inv:${invalidationEventId}`,
        jobType: 'cache.invalidate_public',
        envMarker,
        // Withdrawn content MUST trigger `{ expire: 0 }` immediate eviction (D-42).
        payloadJson: { invalidationEventId, expireZero: true, tags },
        status: 'queued',
      })
      .onConflictDoNothing({ target: backgroundJobs.idempotencyKey });

    return {
      publishedVersionNumber: res[0]!.publishedVersionNumber,
      cancelledScheduleCount: cancelledSchedules.length,
      cancelledJobIds,
    };
  });

  if (!updated) {
    throw new AppError({
      code: 'CONFLICT',
      message: 'Content item changed concurrently before unpublish completed.',
      statusCode: 409,
    });
  }

  await recordAuditEvent(db, {
    actorId: actor.userId,
    actorRole: actor.role,
    category: item.classification === 'ordinary' ? 'content' : 'legal',
    action: 'content.unpublished',
    outcome: 'success',
    entityType: 'content_item',
    entityId: item.id,
    correlationId: actor.correlationId,
    after: {
      status: 'unpublished',
      reason: input.reason,
      invalidationEventId,
      cancelledScheduleCount: updated.cancelledScheduleCount,
      cancelledJobIds: updated.cancelledJobIds,
    },
  });

  return { invalidationEventId, cancelledScheduleCount: updated.cancelledScheduleCount };
}

/**
 * Rollback creates a brand-new DRAFT revision from a historical snapshot (`04-N02`, `D-37`).
 * Never bypasses governance or directly overwrites `current_published_revision_id`.
 */
export async function rollbackContentToDraft(
  db: AppDb,
  actor: ActorContext,
  rawInput: unknown,
): Promise<{ revisionId: string; revisionNumber: number; payloadHash: string }> {
  await requirePermission(db, actor, 'content:rollback');
  await requirePermission(db, actor, 'content:write');
  const input = parseOrThrow(RollbackContentToDraftInputSchema.safeParse(rawInput));

  const [item] = await db
    .select()
    .from(contentItems)
    .where(eq(contentItems.id, input.contentItemId))
    .limit(1);
  if (!item) {
    throw new AppError({ code: 'NOT_FOUND', message: 'Content item not found.', statusCode: 404 });
  }

  if (
    item.classification !== 'ordinary' &&
    !input.sourceLegalVersionId &&
    !input.sourceRevisionId
  ) {
    throw new AppError({
      code: 'VALIDATION_ERROR',
      message: 'Specify sourceLegalVersionId or sourceRevisionId for rollback.',
      statusCode: 400,
    });
  }

  let bodyAst: Record<string, unknown>;
  let sectionVis = item.sectionVisibilityJson;
  let seoMeta = item.seoMetaJson;

  if (input.sourceLegalVersionId) {
    const [lv] = await db
      .select()
      .from(legalContentVersions)
      .where(
        and(
          eq(legalContentVersions.id, input.sourceLegalVersionId),
          eq(legalContentVersions.contentItemId, item.id),
        ),
      )
      .limit(1);
    if (!lv) {
      throw new AppError({
        code: 'NOT_FOUND',
        message: 'Legal archive version not found for this item.',
        statusCode: 404,
      });
    }
    bodyAst = lv.bodyAstJson;
  } else if (input.sourceRevisionId) {
    const [src] = await db
      .select()
      .from(contentRevisions)
      .where(
        and(
          eq(contentRevisions.id, input.sourceRevisionId),
          eq(contentRevisions.contentItemId, item.id),
        ),
      )
      .limit(1);
    if (!src || src.prunedAtUtc) {
      throw new AppError({
        code: 'NOT_FOUND',
        message: 'Unpruned historical revision not found for this item.',
        statusCode: 404,
      });
    }
    bodyAst = src.bodyAstJson;
    sectionVis = src.sectionVisibilitySnapshotJson;
    seoMeta = src.seoSnapshotJson;
  } else {
    throw new AppError({
      code: 'VALIDATION_ERROR',
      message: 'Either sourceRevisionId or sourceLegalVersionId is required.',
      statusCode: 400,
    });
  }

  const payloadHash = computeContentPayloadHash({
    contentType: item.contentType as ContentType,
    slug: item.slug,
    bodyAst,
    sectionVisibility: sectionVis,
    seoMeta,
  });

  const revisionId = `crev_${randomUUID().replace(/-/g, '')}`;
  const outcome = await db.transaction(async (tx) => {
    const bumped = await tx
      .update(contentItems)
      .set({ version: sql`${contentItems.version} + 1`, updatedAt: new Date() })
      .where(and(eq(contentItems.id, item.id), eq(contentItems.version, input.expectedVersion)))
      .returning({ version: contentItems.version });
    if (bumped.length === 0) return null;

    const [maxRev] = await tx
      .select({ maxNum: sql<number>`coalesce(max(${contentRevisions.revisionNumber}), 0)::int` })
      .from(contentRevisions)
      .where(eq(contentRevisions.contentItemId, item.id));
    const revisionNumber = Number(maxRev?.maxNum ?? 0) + 1;

    await tx.insert(contentRevisions).values({
      id: revisionId,
      contentItemId: item.id,
      revisionNumber,
      isPublishedSnapshot: false,
      bodyAstJson: bodyAst,
      sectionVisibilitySnapshotJson: sectionVis,
      seoSnapshotJson: seoMeta,
      payloadHash,
      changeSummary: `Rollback draft: ${input.changeSummary}`,
      authorId: actor.userId,
      version: 1,
    });
    return { revisionNumber };
  });

  if (!outcome) {
    throw new AppError({
      code: 'CONFLICT',
      message: 'Content item changed concurrently during rollback.',
      statusCode: 409,
    });
  }

  await recordAuditEvent(db, {
    actorId: actor.userId,
    actorRole: actor.role,
    category: item.classification === 'ordinary' ? 'content' : 'legal',
    action: 'content.rollback_draft_created',
    outcome: 'success',
    entityType: 'content_item',
    entityId: item.id,
    revision: outcome.revisionNumber,
    correlationId: actor.correlationId,
    after: {
      revisionId,
      sourceRevisionId: input.sourceRevisionId ?? null,
      sourceLegalVersionId: input.sourceLegalVersionId ?? null,
      payloadHash,
    },
  });

  return { revisionId, revisionNumber: outcome.revisionNumber, payloadHash };
}

export async function scheduleContentPublication(
  db: AppDb,
  actor: ActorContext,
  rawInput: unknown,
  options: { envMarker?: string; now?: Date } = {},
): Promise<{ scheduleId: string; jobId: string; scheduleVersion: number }> {
  await requirePermission(db, actor, 'content:schedule');
  const input = parseOrThrow(ScheduleContentPublicationInputSchema.safeParse(rawInput));
  assertValidTimezone(input.displayTimezone);

  const now = options.now ?? new Date();
  const scheduledFor = new Date(input.scheduledForUtc);
  if (scheduledFor.getTime() <= now.getTime()) {
    throw new AppError({
      code: 'VALIDATION_ERROR',
      message: 'Scheduled publication timestamp must be in the future.',
      statusCode: 400,
    });
  }

  const [item] = await db
    .select()
    .from(contentItems)
    .where(eq(contentItems.id, input.contentItemId))
    .limit(1);
  if (!item) {
    throw new AppError({ code: 'NOT_FOUND', message: 'Content item not found.', statusCode: 404 });
  }

  const [rev] = await db
    .select()
    .from(contentRevisions)
    .where(
      and(eq(contentRevisions.id, input.revisionId), eq(contentRevisions.contentItemId, item.id)),
    )
    .limit(1);
  if (!rev || rev.prunedAtUtc) {
    throw new AppError({
      code: 'NOT_FOUND',
      message: 'Active revision not found.',
      statusCode: 404,
    });
  }

  // Legal/critical scheduling requires content:publish_legal + executed M04 quorum.
  if (item.classification !== 'ordinary') {
    await requirePermission(db, actor, 'content:publish_legal');
  }
  if (!input.approvalRequestId) {
    throw new AppError({
      code: 'APPROVAL_REQUIRED',
      message: 'Scheduled publishing requires an approved request bound to this revision hash.',
      statusCode: 403,
    });
  }

  const [contentReq] = await db
    .select()
    .from(contentApprovalRequests)
    .where(
      and(
        eq(contentApprovalRequests.id, input.approvalRequestId),
        eq(contentApprovalRequests.contentItemId, item.id),
        eq(contentApprovalRequests.revisionId, rev.id),
      ),
    )
    .limit(1);
  if (
    !contentReq ||
    contentReq.boundPayloadHash !== rev.payloadHash ||
    contentReq.classification !== item.classification ||
    contentReq.status === 'invalidated' ||
    contentReq.status === 'rejected'
  ) {
    throw new AppError({
      code: 'APPROVAL_REQUIRED',
      message: 'Approval request is invalid, stale, or does not match this revision payload hash.',
      statusCode: 403,
    });
  }
  if (item.classification === 'ordinary' && contentReq.status !== 'approved') {
    throw new AppError({
      code: 'APPROVAL_REQUIRED',
      message: 'Ordinary scheduled publishing requires an approved peer review request.',
      statusCode: 403,
    });
  }
  if (item.classification !== 'ordinary') {
    if (!contentReq.linkedGovernanceRequestId) {
      throw new AppError({
        code: 'APPROVAL_REQUIRED',
        message:
          'Legal/critical scheduled publishing requires a linked 2-director M04 governance request.',
        statusCode: 403,
      });
    }
    const [gov] = await db
      .select()
      .from(approvalRequests)
      .where(eq(approvalRequests.id, contentReq.linkedGovernanceRequestId))
      .limit(1);
    if (
      !gov ||
      gov.status !== 'executed' ||
      gov.targetResourceType !== 'content_item' ||
      gov.targetResourceId !== item.id ||
      gov.payloadHash !== rev.payloadHash ||
      gov.quorumRequired < 2
    ) {
      throw new AppError({
        code: 'APPROVAL_REQUIRED',
        message:
          'Legal/critical scheduled publishing requires an executed 2-director M04 governance request matching this payload hash.',
        statusCode: 403,
      });
    }
  }

  const envMarker = options.envMarker ?? process.env.APP_ENV ?? 'development';
  const scheduleId = `sch_${randomUUID().replace(/-/g, '')}`;
  const jobId = `job_${randomUUID().replace(/-/g, '')}`;

  const scheduleVersion = await db.transaction(async (tx) => {
    const existingPending = await tx
      .update(contentSchedules)
      .set({ status: 'cancelled', updatedAtUtc: now })
      .where(
        and(eq(contentSchedules.contentItemId, item.id), eq(contentSchedules.status, 'pending')),
      )
      .returning({
        jobId: contentSchedules.jobId,
        scheduleVersion: contentSchedules.scheduleVersion,
      });

    let nextVer = 1;
    for (const prev of existingPending) {
      nextVer = Math.max(nextVer, prev.scheduleVersion + 1);
      if (prev.jobId) {
        await tx
          .update(backgroundJobs)
          .set({ status: 'cancelled_stale', updatedAtUtc: now })
          .where(and(eq(backgroundJobs.id, prev.jobId), eq(backgroundJobs.status, 'queued')));
      }
    }

    await tx.insert(backgroundJobs).values({
      id: jobId,
      idempotencyKey: `sched:${scheduleId}:v${nextVer}`,
      jobType: 'content.publish_scheduled',
      envMarker,
      runAfterUtc: scheduledFor,
      scheduleVersion: nextVer,
      payloadJson: {
        scheduleId,
        contentItemId: item.id,
        revisionId: rev.id,
        approvalRequestId: contentReq.id,
        boundPayloadHash: rev.payloadHash,
        createdByUserId: actor.userId,
        actorRole: actor.role,
      },
      status: 'queued',
    });

    await tx.insert(contentSchedules).values({
      id: scheduleId,
      contentItemId: item.id,
      revisionId: rev.id,
      boundPayloadHash: rev.payloadHash,
      scheduledForUtc: scheduledFor,
      displayTimezone: input.displayTimezone,
      reminderMinutesBefore: input.reminderMinutesBefore,
      scheduleVersion: nextVer,
      status: 'pending',
      jobId,
      createdByUserId: actor.userId,
    });

    return nextVer;
  });

  await recordAuditEvent(db, {
    actorId: actor.userId,
    actorRole: actor.role,
    category: item.classification === 'ordinary' ? 'content' : 'legal',
    action: 'content.scheduled',
    outcome: 'success',
    entityType: 'content_schedule',
    entityId: scheduleId,
    revision: rev.revisionNumber,
    correlationId: actor.correlationId,
    after: {
      contentItemId: item.id,
      revisionId: rev.id,
      scheduledForUtc: scheduledFor.toISOString(),
      displayTimezone: input.displayTimezone,
      scheduleVersion,
    },
  });

  return { scheduleId, jobId, scheduleVersion };
}

/**
 * Execution-time revalidation handler for `content.publish_scheduled` durable jobs.
 * Never trusts queued state alone: re-checks schedule version, payload hash, active/allowlisted
 * creator permissions, and approval validity at execution time.
 */
export async function executeScheduledPublicationJob(
  db: AppDb,
  job: {
    id: string;
    envMarker: string;
    scheduleVersion: number;
    payloadJson: Record<string, unknown>;
  },
): Promise<{ status: 'succeeded' } | { status: 'cancelled_stale'; reason: string }> {
  const scheduleId = String(job.payloadJson.scheduleId ?? '');
  const [schedule] = await db
    .select()
    .from(contentSchedules)
    .where(eq(contentSchedules.id, scheduleId))
    .limit(1);

  if (
    !schedule ||
    schedule.status !== 'pending' ||
    schedule.scheduleVersion !== job.scheduleVersion
  ) {
    return { status: 'cancelled_stale', reason: 'Schedule was cancelled or superseded.' };
  }

  const [item] = await db
    .select()
    .from(contentItems)
    .where(eq(contentItems.id, schedule.contentItemId))
    .limit(1);
  const [rev] = await db
    .select()
    .from(contentRevisions)
    .where(eq(contentRevisions.id, schedule.revisionId))
    .limit(1);

  if (!item || !rev || rev.prunedAtUtc || rev.payloadHash !== schedule.boundPayloadHash) {
    await db
      .update(contentSchedules)
      .set({ status: 'cancelled', updatedAtUtc: new Date() })
      .where(eq(contentSchedules.id, schedule.id));
    return {
      status: 'cancelled_stale',
      reason: 'Target revision missing, pruned, or hash changed.',
    };
  }

  const requiredPerm =
    item.classification === 'ordinary' ? 'content:publish_ordinary' : 'content:publish_legal';
  const creatorStillAuthorized = await hasPermission(db, schedule.createdByUserId, requiredPerm);
  if (!creatorStillAuthorized) {
    await db
      .update(contentSchedules)
      .set({ status: 'cancelled', updatedAtUtc: new Date() })
      .where(eq(contentSchedules.id, schedule.id));
    await recordAuditEvent(db, {
      actorId: 'system',
      actorRole: 'system',
      category: item.classification === 'ordinary' ? 'content' : 'legal',
      action: 'content.scheduled_publish_denied_authz',
      outcome: 'denied',
      entityType: 'content_schedule',
      entityId: schedule.id,
      metadata: { reason: 'Creator no longer active, allowlisted, or authorized.' },
    });
    return { status: 'cancelled_stale', reason: 'Creator is no longer authorized to publish.' };
  }

  const approvalRequestId = String(job.payloadJson.approvalRequestId ?? '');
  const now = new Date();
  const invalidationEventId = `inv_${randomUUID().replace(/-/g, '')}`;
  const tags = buildContentCacheTags(item.contentType as ContentType, item.slug);

  const ok = await db
    .transaction(async (tx) => {
      // Re-read & validate approval/quorum inside the transaction before mutating schedule or item.
      const [req] = await tx
        .select()
        .from(contentApprovalRequests)
        .where(
          and(
            eq(contentApprovalRequests.id, approvalRequestId),
            eq(contentApprovalRequests.contentItemId, item.id),
            eq(contentApprovalRequests.revisionId, rev.id),
          ),
        )
        .limit(1);
      if (
        !req ||
        req.boundPayloadHash !== rev.payloadHash ||
        req.classification !== item.classification
      ) {
        return { ok: false as const, reason: 'Approval request missing or stale.' };
      }
      if (item.classification === 'ordinary') {
        if (req.status !== 'approved') {
          return { ok: false as const, reason: 'Ordinary approval request is no longer approved.' };
        }
        const decisions = await tx
          .select({ reviewerUserId: contentApprovalDecisions.reviewerUserId })
          .from(contentApprovalDecisions)
          .where(
            and(
              eq(contentApprovalDecisions.requestId, req.id),
              eq(contentApprovalDecisions.boundPayloadHash, rev.payloadHash),
              eq(contentApprovalDecisions.decision, 'approve'),
            ),
          );
        if (!decisions.some((d) => d.reviewerUserId !== req.requestedByUserId)) {
          return { ok: false as const, reason: 'Independent peer approval decision missing.' };
        }
      } else {
        if (
          !req.linkedGovernanceRequestId ||
          req.status === 'invalidated' ||
          req.status === 'rejected' ||
          req.status === 'published'
        ) {
          return { ok: false as const, reason: 'Linked governance request missing or invalid.' };
        }
        const [gov] = await tx
          .select()
          .from(approvalRequests)
          .where(eq(approvalRequests.id, req.linkedGovernanceRequestId))
          .limit(1);
        if (
          !gov ||
          gov.status !== 'executed' ||
          gov.targetResourceType !== 'content_item' ||
          gov.targetResourceId !== item.id ||
          gov.payloadHash !== rev.payloadHash ||
          gov.quorumRequired < 2
        ) {
          return {
            ok: false as const,
            reason: 'Linked M04 director quorum is not executed or hash changed.',
          };
        }
      }

      // Atomically claim the pending schedule row to prevent duplicate concurrent execution.
      const claimedSchedule = await tx
        .update(contentSchedules)
        .set({ status: 'executed', updatedAtUtc: now })
        .where(
          and(
            eq(contentSchedules.id, schedule.id),
            eq(contentSchedules.status, 'pending'),
            eq(contentSchedules.scheduleVersion, job.scheduleVersion),
            eq(contentSchedules.boundPayloadHash, rev.payloadHash),
          ),
        )
        .returning({ id: contentSchedules.id });
      if (claimedSchedule.length === 0) {
        return {
          ok: false as const,
          reason: 'Schedule was cancelled, superseded, or already executed.',
        };
      }

      const consumedReq = await tx
        .update(contentApprovalRequests)
        .set({ status: 'published', updatedAtUtc: now })
        .where(
          item.classification === 'ordinary'
            ? and(
                eq(contentApprovalRequests.id, req.id),
                eq(contentApprovalRequests.status, 'approved'),
                eq(contentApprovalRequests.boundPayloadHash, rev.payloadHash),
              )
            : and(
                eq(contentApprovalRequests.id, req.id),
                inArray(contentApprovalRequests.status, ['pending', 'approved']),
                eq(contentApprovalRequests.boundPayloadHash, rev.payloadHash),
              ),
        )
        .returning({ id: contentApprovalRequests.id });
      if (consumedReq.length === 0) {
        throw new Error('SCHEDULE_APPROVAL_CONFLICT');
      }

      // Atomic publishedVersionNumber & version increment avoids stale-read collisions.
      const [updatedItem] = await tx
        .update(contentItems)
        .set({
          status: 'published',
          currentPublishedRevisionId: rev.id,
          publishedVersionNumber: sql`${contentItems.publishedVersionNumber} + 1`,
          version: sql`${contentItems.version} + 1`,
          updatedAt: now,
        })
        .where(eq(contentItems.id, item.id))
        .returning({ publishedVersionNumber: contentItems.publishedVersionNumber });
      const nextPubVersion = updatedItem!.publishedVersionNumber;

      await tx
        .update(contentRevisions)
        .set({ isPublishedSnapshot: true, publishedAtUtc: now })
        .where(eq(contentRevisions.id, rev.id));
      await tx.insert(cacheInvalidationEvents).values({
        id: `cie_${randomUUID().replace(/-/g, '')}`,
        eventId: invalidationEventId,
        contentItemId: item.id,
        revisionVersion: nextPubVersion,
        tagsJson: tags,
        pathsJson: [],
        urgency: 'immediate',
        status: 'pending',
      });
      await tx.insert(outboxEvents).values({
        id: `ob_${randomUUID().replace(/-/g, '')}`,
        eventId: `evt_${randomUUID().replace(/-/g, '')}`,
        aggregateType: 'content_item',
        aggregateId: item.id,
        eventType: 'content.scheduled_published',
        envMarker: job.envMarker,
        payloadJson: {
          contentItemId: item.id,
          revisionId: rev.id,
          scheduleId: schedule.id,
          publishedVersionNumber: nextPubVersion,
          invalidationEventId,
          tags,
        },
        status: 'pending',
      });
      await tx
        .insert(backgroundJobs)
        .values({
          id: `job_${randomUUID().replace(/-/g, '')}`,
          idempotencyKey: `cache_inv:${invalidationEventId}`,
          jobType: 'cache.invalidate_public',
          envMarker: job.envMarker,
          payloadJson: { invalidationEventId, expireZero: false, tags },
          status: 'queued',
        })
        .onConflictDoNothing({ target: backgroundJobs.idempotencyKey });

      if (item.classification === 'ordinary') {
        await pruneOrdinarySnapshots(tx, item.id, rev.id);
      } else if (req.linkedGovernanceRequestId) {
        const [prevLegal] = await tx
          .select({ id: legalContentVersions.id })
          .from(legalContentVersions)
          .where(eq(legalContentVersions.contentItemId, item.id))
          .orderBy(desc(legalContentVersions.publishedAtUtc))
          .limit(1);
        const label =
          typeof job.payloadJson.legalVersionLabel === 'string' &&
          job.payloadJson.legalVersionLabel.trim().length > 0
            ? job.payloadJson.legalVersionLabel.trim().slice(0, 64)
            : `scheduled-v${nextPubVersion}`;
        await tx.insert(legalContentVersions).values({
          id: `lcv_${randomUUID().replace(/-/g, '')}`,
          contentItemId: item.id,
          previousVersionId: prevLegal?.id ?? null,
          versionLabel: label,
          effectiveAtUtc: now,
          bodyAstJson: rev.bodyAstJson,
          contentHash: rev.payloadHash,
          approvalRequestId: req.linkedGovernanceRequestId,
          publishedByUserId: schedule.createdByUserId,
          publishedAtUtc: now,
        });
      }

      return { ok: true as const, nextPubVersion };
    })
    .catch((err: unknown) => {
      if (err instanceof Error && err.message === 'SCHEDULE_APPROVAL_CONFLICT') {
        return {
          ok: false as const,
          reason: 'Approval request was already consumed or invalidated concurrently.',
        };
      }
      throw err;
    });

  if (!ok.ok) {
    await db
      .update(contentSchedules)
      .set({ status: 'cancelled', updatedAtUtc: now })
      .where(
        and(
          eq(contentSchedules.id, schedule.id),
          eq(contentSchedules.status, 'pending'),
          eq(contentSchedules.scheduleVersion, job.scheduleVersion),
        ),
      );
    return { status: 'cancelled_stale', reason: ok.reason };
  }

  await recordAuditEvent(db, {
    actorId: 'system',
    actorRole: 'system',
    category: item.classification === 'ordinary' ? 'content' : 'legal',
    action: 'content.scheduled_published',
    outcome: 'success',
    entityType: 'content_item',
    entityId: item.id,
    revision: rev.revisionNumber,
    after: { scheduleId: schedule.id, publishedVersionNumber: ok.nextPubVersion },
  });

  return { status: 'succeeded' };
}

/**
 * Cancels a pending scheduled publication and marks its queued durable job `cancelled_stale`.
 */
export async function cancelContentSchedule(
  db: AppDb,
  actor: ActorContext,
  scheduleId: string,
  reason = 'Cancelled by authorised operator.',
): Promise<{ cancelledJobId: string | null }> {
  await requirePermission(db, actor, 'content:schedule');
  const now = new Date();
  const [existing] = await db
    .select()
    .from(contentSchedules)
    .where(eq(contentSchedules.id, scheduleId))
    .limit(1);
  if (!existing) {
    throw new AppError({
      code: 'NOT_FOUND',
      message: 'Scheduled publication not found.',
      statusCode: 404,
    });
  }

  const cancelledJobId = await db.transaction(async (tx) => {
    const updated = await tx
      .update(contentSchedules)
      .set({ status: 'cancelled', updatedAtUtc: now })
      .where(and(eq(contentSchedules.id, scheduleId), eq(contentSchedules.status, 'pending')))
      .returning({ jobId: contentSchedules.jobId });
    if (updated.length === 0) return undefined;

    const jobId = updated[0]!.jobId;
    if (jobId) {
      await tx
        .update(backgroundJobs)
        .set({ status: 'cancelled_stale', updatedAtUtc: now })
        .where(and(eq(backgroundJobs.id, jobId), eq(backgroundJobs.status, 'queued')));
      return jobId;
    }
    return null;
  });

  if (cancelledJobId === undefined) {
    throw new AppError({
      code: 'CONFLICT',
      message: 'Only pending schedules can be cancelled.',
      statusCode: 409,
    });
  }

  await recordAuditEvent(db, {
    actorId: actor.userId,
    actorRole: actor.role,
    category: 'content',
    action: 'content.schedule_cancelled',
    outcome: 'success',
    entityType: 'content_schedule',
    entityId: scheduleId,
    correlationId: actor.correlationId,
    after: { contentItemId: existing.contentItemId, reason, cancelledJobId },
  });

  return { cancelledJobId };
}
