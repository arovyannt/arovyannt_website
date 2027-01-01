import 'server-only';
import { and, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import type { ContentClassification, ContentStatus, ContentType } from '@arovyannt/contracts';
import {
  approvalRequests,
  contentApprovalDecisions,
  contentApprovalRequests,
  contentItems,
  contentMediaRefs,
  contentRevisions,
  contentSchedules,
  legalContentVersions,
  mediaAssets,
  users,
  type AppDb,
} from '@arovyannt/db';

export interface ContentInventoryFilters {
  q?: string;
  contentType?: ContentType;
  status?: ContentStatus;
  classification?: ContentClassification;
  page?: number;
  pageSize?: number;
}

export interface ContentInventoryRow {
  id: string;
  contentType: ContentType;
  slug: string;
  title: string;
  classification: ContentClassification;
  status: ContentStatus;
  version: number;
  publishedVersionNumber: number;
  hasPublishedSnapshot: boolean;
  latestRevisionNumber: number;
  latestAuthorName: string;
  openApprovalStatus: string | null;
  pendingScheduleForUtc: string | null;
  updatedAtUtc: string;
}

function deriveTitle(seoMeta: Record<string, unknown> | null | undefined, slug: string): string {
  const title = seoMeta?.title;
  if (typeof title === 'string' && title.trim().length > 0) {
    return title.trim();
  }
  return slug
    .split('-')
    .map((part) => (part ? part[0]!.toUpperCase() + part.slice(1) : ''))
    .join(' ');
}

export async function listContentInventory(
  db: AppDb,
  filters: ContentInventoryFilters = {},
): Promise<{ items: ContentInventoryRow[]; total: number; page: number; pageSize: number }> {
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(50, Math.max(1, filters.pageSize ?? 12));
  const conds = [];

  if (filters.contentType) conds.push(eq(contentItems.contentType, filters.contentType));
  if (filters.status) conds.push(eq(contentItems.status, filters.status));
  if (filters.classification) conds.push(eq(contentItems.classification, filters.classification));
  if (filters.q?.trim()) {
    const pattern = `%${filters.q.trim()}%`;
    conds.push(
      or(
        ilike(contentItems.slug, pattern),
        sql`${contentItems.seoMetaJson}->>'title' ILIKE ${pattern}`,
      ),
    );
  }

  const whereClause = conds.length > 0 ? and(...conds) : undefined;
  const [countRow] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(contentItems)
    .where(whereClause);

  const rows = await db
    .select()
    .from(contentItems)
    .where(whereClause)
    .orderBy(desc(contentItems.updatedAt), desc(contentItems.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  if (rows.length === 0) {
    return { items: [], total: Number(countRow?.total ?? 0), page, pageSize };
  }

  const itemIds = rows.map((r) => r.id);
  const [revs, openApprovals, pendingSchedules, authorRows] = await Promise.all([
    db
      .select({
        contentItemId: contentRevisions.contentItemId,
        revisionNumber: contentRevisions.revisionNumber,
        authorId: contentRevisions.authorId,
      })
      .from(contentRevisions)
      .where(inArray(contentRevisions.contentItemId, itemIds))
      .orderBy(desc(contentRevisions.revisionNumber)),
    db
      .select({
        contentItemId: contentApprovalRequests.contentItemId,
        status: contentApprovalRequests.status,
      })
      .from(contentApprovalRequests)
      .where(
        and(
          inArray(contentApprovalRequests.contentItemId, itemIds),
          inArray(contentApprovalRequests.status, ['pending', 'changes_requested', 'approved']),
        ),
      )
      .orderBy(desc(contentApprovalRequests.updatedAtUtc)),
    db
      .select({
        contentItemId: contentSchedules.contentItemId,
        scheduledForUtc: contentSchedules.scheduledForUtc,
      })
      .from(contentSchedules)
      .where(
        and(
          inArray(contentSchedules.contentItemId, itemIds),
          eq(contentSchedules.status, 'pending'),
        ),
      ),
    db.select({ id: users.id, name: users.name }).from(users),
  ]);

  const userNameById = new Map(authorRows.map((u) => [u.id, u.name]));
  const latestRevByItem = new Map<string, { revisionNumber: number; authorId: string | null }>();
  for (const rv of revs) {
    if (!latestRevByItem.has(rv.contentItemId)) {
      latestRevByItem.set(rv.contentItemId, {
        revisionNumber: rv.revisionNumber,
        authorId: rv.authorId,
      });
    }
  }
  const approvalByItem = new Map<string, string>();
  for (const ap of openApprovals) {
    if (!approvalByItem.has(ap.contentItemId)) {
      approvalByItem.set(ap.contentItemId, ap.status);
    }
  }
  const scheduleByItem = new Map<string, string>();
  for (const sc of pendingSchedules) {
    scheduleByItem.set(sc.contentItemId, sc.scheduledForUtc.toISOString());
  }

  return {
    items: rows.map((r) => {
      const latestRev = latestRevByItem.get(r.id);
      return {
        id: r.id,
        contentType: r.contentType as ContentType,
        slug: r.slug,
        title: deriveTitle(r.seoMetaJson, r.slug),
        classification: r.classification as ContentClassification,
        status: r.status as ContentStatus,
        version: r.version,
        publishedVersionNumber: r.publishedVersionNumber,
        hasPublishedSnapshot: Boolean(r.currentPublishedRevisionId),
        latestRevisionNumber: latestRev?.revisionNumber ?? 1,
        latestAuthorName:
          (latestRev?.authorId ? userNameById.get(latestRev.authorId) : undefined) ?? 'Author',
        openApprovalStatus: approvalByItem.get(r.id) ?? null,
        pendingScheduleForUtc: scheduleByItem.get(r.id) ?? null,
        updatedAtUtc: r.updatedAt.toISOString(),
      };
    }),
    total: Number(countRow?.total ?? 0),
    page,
    pageSize,
  };
}

export async function getContentDetail(db: AppDb, contentItemId: string) {
  const [item] = await db
    .select()
    .from(contentItems)
    .where(eq(contentItems.id, contentItemId))
    .limit(1);
  if (!item) return null;

  const [revs, approvals, schedules, legalVersions, mediaRefRows, allUsers, linkedGov] =
    await Promise.all([
      db
        .select()
        .from(contentRevisions)
        .where(eq(contentRevisions.contentItemId, item.id))
        .orderBy(desc(contentRevisions.revisionNumber)),
      db
        .select()
        .from(contentApprovalRequests)
        .where(eq(contentApprovalRequests.contentItemId, item.id))
        .orderBy(desc(contentApprovalRequests.createdAtUtc)),
      db
        .select()
        .from(contentSchedules)
        .where(eq(contentSchedules.contentItemId, item.id))
        .orderBy(desc(contentSchedules.createdAtUtc)),
      db
        .select()
        .from(legalContentVersions)
        .where(eq(legalContentVersions.contentItemId, item.id))
        .orderBy(desc(legalContentVersions.publishedAtUtc)),
      db
        .select({
          refId: contentMediaRefs.id,
          mediaAssetId: contentMediaRefs.mediaAssetId,
          revisionId: contentMediaRefs.revisionId,
          refRole: contentMediaRefs.refRole,
          mimeType: mediaAssets.mimeType,
          mediaKind: mediaAssets.mediaKind,
          altText: mediaAssets.altText,
          byteSize: mediaAssets.byteSize,
          visibility: mediaAssets.visibility,
        })
        .from(contentMediaRefs)
        .innerJoin(mediaAssets, eq(mediaAssets.id, contentMediaRefs.mediaAssetId))
        .where(eq(contentMediaRefs.contentItemId, item.id)),
      db.select({ id: users.id, name: users.name }).from(users),
      db
        .select({
          id: approvalRequests.id,
          title: approvalRequests.title,
          status: approvalRequests.status,
          payloadHash: approvalRequests.payloadHash,
          quorumRequired: approvalRequests.quorumRequired,
          targetResourceId: approvalRequests.targetResourceId,
          targetResourceType: approvalRequests.targetResourceType,
        })
        .from(approvalRequests)
        .where(
          and(
            eq(approvalRequests.targetResourceType, 'content_item'),
            eq(approvalRequests.targetResourceId, item.id),
          ),
        )
        .orderBy(desc(approvalRequests.createdAt)),
    ]);

  const approvalIds = approvals.map((a) => a.id);
  const decisions =
    approvalIds.length > 0
      ? await db
          .select()
          .from(contentApprovalDecisions)
          .where(inArray(contentApprovalDecisions.requestId, approvalIds))
          .orderBy(desc(contentApprovalDecisions.createdAtUtc))
      : [];

  const userNameById = new Map(allUsers.map((u) => [u.id, u.name]));
  const decisionsByReq = new Map<
    string,
    Array<{
      id: string;
      reviewerUserId: string;
      reviewerName: string;
      decision: string;
      comment: string;
      boundPayloadHash: string;
      decidedAtUtc: string;
    }>
  >();
  for (const d of decisions) {
    const list = decisionsByReq.get(d.requestId) ?? [];
    list.push({
      id: d.id,
      reviewerUserId: d.reviewerUserId,
      reviewerName: userNameById.get(d.reviewerUserId) ?? 'Reviewer',
      decision: d.decision,
      comment: d.comment,
      boundPayloadHash: d.boundPayloadHash,
      decidedAtUtc: d.createdAtUtc.toISOString(),
    });
    decisionsByReq.set(d.requestId, list);
  }

  return {
    item: {
      id: item.id,
      contentType: item.contentType as ContentType,
      slug: item.slug,
      title: deriveTitle(item.seoMetaJson, item.slug),
      classification: item.classification as ContentClassification,
      status: item.status as ContentStatus,
      version: item.version,
      currentPublishedRevisionId: item.currentPublishedRevisionId,
      publishedVersionNumber: item.publishedVersionNumber,
      sectionVisibilityJson: item.sectionVisibilityJson,
      seoMetaJson: item.seoMetaJson,
      updatedAtUtc: item.updatedAt.toISOString(),
    },
    revisions: revs.map((r) => ({
      id: r.id,
      revisionNumber: r.revisionNumber,
      isPublishedSnapshot: r.isPublishedSnapshot,
      isCurrentPublished: r.id === item.currentPublishedRevisionId,
      isPruned: Boolean(r.prunedAtUtc),
      prunedAtUtc: r.prunedAtUtc?.toISOString() ?? null,
      bodyAstJson: r.bodyAstJson,
      sectionVisibilitySnapshotJson: r.sectionVisibilitySnapshotJson,
      seoSnapshotJson: r.seoSnapshotJson,
      payloadHash: r.payloadHash,
      changeSummary: r.changeSummary,
      authorId: r.authorId ?? '',
      authorName: (r.authorId ? userNameById.get(r.authorId) : undefined) ?? 'Author',
      publishedAtUtc: r.publishedAtUtc?.toISOString() ?? null,
      createdAtUtc: r.createdAt.toISOString(),
    })),
    approvals: approvals.map((a) => ({
      id: a.id,
      revisionId: a.revisionId,
      boundPayloadHash: a.boundPayloadHash,
      classification: a.classification,
      linkedGovernanceRequestId: a.linkedGovernanceRequestId,
      status: a.status,
      requestedByUserId: a.requestedByUserId,
      requestedByName: userNameById.get(a.requestedByUserId) ?? 'Requester',
      urgentBypassUsed: a.urgentBypassUsed,
      urgentBypassReason: a.urgentBypassReason,
      createdAtUtc: a.createdAtUtc.toISOString(),
      decisions: decisionsByReq.get(a.id) ?? [],
    })),
    schedules: schedules.map((s) => ({
      id: s.id,
      revisionId: s.revisionId,
      boundPayloadHash: s.boundPayloadHash,
      scheduledForUtc: s.scheduledForUtc.toISOString(),
      displayTimezone: s.displayTimezone,
      reminderMinutesBefore: s.reminderMinutesBefore,
      scheduleVersion: s.scheduleVersion,
      status: s.status,
      createdByName: userNameById.get(s.createdByUserId) ?? 'Author',
      createdAtUtc: s.createdAtUtc.toISOString(),
    })),
    legalVersions: legalVersions.map((lv) => ({
      id: lv.id,
      versionLabel: lv.versionLabel,
      previousVersionId: lv.previousVersionId,
      effectiveAtUtc: lv.effectiveAtUtc.toISOString(),
      bodyAstJson: lv.bodyAstJson,
      contentHash: lv.contentHash,
      approvalRequestId: lv.approvalRequestId,
      publishedByName: userNameById.get(lv.publishedByUserId) ?? 'Publisher',
      publishedAtUtc: lv.publishedAtUtc.toISOString(),
    })),
    mediaRefs: mediaRefRows,
    linkedGovernanceRequests: linkedGov,
  };
}

export async function listMediaInventory(
  db: AppDb,
  filters: { q?: string; mediaKind?: 'image' | 'pdf'; page?: number; pageSize?: number } = {},
) {
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(50, Math.max(1, filters.pageSize ?? 12));
  const conds = [];

  if (filters.mediaKind) conds.push(eq(mediaAssets.mediaKind, filters.mediaKind));
  if (filters.q?.trim()) {
    const pattern = `%${filters.q.trim()}%`;
    conds.push(
      or(
        ilike(mediaAssets.altText, pattern),
        ilike(mediaAssets.caption, pattern),
        ilike(mediaAssets.objectKey, pattern),
      ),
    );
  }

  const whereClause = conds.length > 0 ? and(...conds) : undefined;
  const [countRow] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(mediaAssets)
    .where(whereClause);

  const rows = await db
    .select()
    .from(mediaAssets)
    .where(whereClause)
    .orderBy(desc(mediaAssets.createdAt), desc(mediaAssets.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  if (rows.length === 0) {
    return { items: [], total: Number(countRow?.total ?? 0), page, pageSize };
  }

  const ids = rows.map((r) => r.id);
  const [refRows, allUsers] = await Promise.all([
    db
      .select({
        mediaAssetId: contentMediaRefs.mediaAssetId,
        contentItemId: contentMediaRefs.contentItemId,
        slug: contentItems.slug,
        refRole: contentMediaRefs.refRole,
      })
      .from(contentMediaRefs)
      .innerJoin(contentItems, eq(contentItems.id, contentMediaRefs.contentItemId))
      .where(inArray(contentMediaRefs.mediaAssetId, ids)),
    db.select({ id: users.id, name: users.name }).from(users),
  ]);

  const userNameById = new Map(allUsers.map((u) => [u.id, u.name]));
  const refsByMedia = new Map<
    string,
    Array<{ contentItemId: string; slug: string; refRole: string }>
  >();
  for (const rf of refRows) {
    const list = refsByMedia.get(rf.mediaAssetId) ?? [];
    if (!list.some((x) => x.contentItemId === rf.contentItemId && x.refRole === rf.refRole)) {
      list.push({ contentItemId: rf.contentItemId, slug: rf.slug, refRole: rf.refRole });
    }
    refsByMedia.set(rf.mediaAssetId, list);
  }

  return {
    items: rows.map((r) => ({
      id: r.id,
      objectKey: r.objectKey,
      envPrefix: r.envPrefix,
      bucketScope: r.bucketScope,
      mediaKind: r.mediaKind as 'image' | 'pdf',
      mimeType: r.mimeType,
      byteSize: r.byteSize,
      width: r.width,
      height: r.height,
      altText: r.altText,
      caption: r.caption,
      visibility: r.visibility,
      status: r.status,
      uploadedByUserId: r.uploadedByUserId ?? '',
      uploadedByName:
        (r.uploadedByUserId ? userNameById.get(r.uploadedByUserId) : undefined) ?? 'Author',
      createdAtUtc: r.createdAt.toISOString(),
      references: refsByMedia.get(r.id) ?? [],
    })),
    total: Number(countRow?.total ?? 0),
    page,
    pageSize,
  };
}
