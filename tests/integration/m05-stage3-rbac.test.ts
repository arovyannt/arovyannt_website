import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/pglite/migrator';
import {
  InMemoryMediaStorageAdapter,
  createApprovalRequest,
  createContentDraft,
  createServerSession,
  deleteMediaAssetSafely,
  enqueueNotification,
  executeApprovedRequest,
  getEffectivePermissions,
  markNotificationRead,
  publishContentRevision,
  reassignUserRole,
  requestContentApproval,
  setUserPermissionOverride,
  submitContentApprovalDecision,
  submitGovernanceDecision,
  upsertAllowlistEntry,
  type ActorContext,
} from '@arovyannt/auth';
import {
  CRITICAL_CONFIRMATION_PHRASE,
  URGENT_PUBLISH_ACK_PHRASE,
  type RoleKey,
} from '@arovyannt/contracts';
import {
  auditEvents,
  contentMediaRefs,
  createPgliteDatabase,
  emailAllowlist,
  mediaAssets,
  notificationRecipients,
  rolePermissions,
  seedDatabase,
  sessions,
  userRoles,
  users,
  type AppDb,
} from '@arovyannt/db';

async function setupDb(): Promise<{ db: AppDb; close: () => Promise<void> }> {
  const handle = await createPgliteDatabase();
  const migrationsFolder = path.resolve(process.cwd(), 'packages/db/drizzle');
  await migrate(handle.db as unknown as Parameters<typeof migrate>[0], { migrationsFolder });
  await seedDatabase(handle.db, { appEnv: 'test', includeSyntheticAllowlist: false });
  return { db: handle.db, close: handle.close };
}

async function addUser(
  db: AppDb,
  opts: { id: string; email: string; name: string; role: RoleKey },
): Promise<ActorContext> {
  await db.insert(emailAllowlist).values({
    id: `alw_${opts.id}`,
    email: opts.email,
    status: 'allowed',
    roleKey: opts.role,
    note: 'Stage 3 test fixture',
  });
  await db.insert(users).values({
    id: opts.id,
    email: opts.email,
    name: opts.name,
    emailVerified: true,
    status: 'active',
    twoFactorEnabled: true,
  });
  await db.insert(userRoles).values({ userId: opts.id, roleKey: opts.role });
  return { userId: opts.id, email: opts.email, role: opts.role };
}

describe('M05 Stage 3 — Four-Role Permission Realignment', () => {
  it('enforces exact aligned permission counts and boundaries across all 4 roles', async () => {
    const { db, close } = await setupDb();
    try {
      const sa = await addUser(db, {
        id: 'usr_s3_sa',
        email: 'sa-s3@test.arovyannt.invalid',
        name: 'SA',
        role: 'super_administrator',
      });
      const d1 = await addUser(db, {
        id: 'usr_s3_d1',
        email: 'd1-s3@test.arovyannt.invalid',
        name: 'Director 1',
        role: 'director',
      });
      const cm = await addUser(db, {
        id: 'usr_s3_cm',
        email: 'cm-s3@test.arovyannt.invalid',
        name: 'CM',
        role: 'content_manager',
      });
      const vw = await addUser(db, {
        id: 'usr_s3_vw',
        email: 'vw-s3@test.arovyannt.invalid',
        name: 'Viewer',
        role: 'viewer',
      });

      const allMappings = await db.select().from(rolePermissions);
      expect(allMappings).toHaveLength(86);

      const saPerms = await getEffectivePermissions(db, sa.userId);
      const d1Perms = await getEffectivePermissions(db, d1.userId);
      const cmPerms = await getEffectivePermissions(db, cm.userId);
      const vwPerms = await getEffectivePermissions(db, vw.userId);

      expect(saPerms.size).toBe(28);
      expect(d1Perms.size).toBe(35);
      expect(cmPerms.size).toBe(19);
      expect(vwPerms.size).toBe(4);

      // Super Administrator: technical/admin + maintenance media:read/media:delete + subscriptions + analytics;
      // NO media:upload, editorial, newsletter, voter, execution, or urgent publish rights.
      expect(saPerms.has('subscriptions:manage')).toBe(true);
      expect(saPerms.has('analytics:read')).toBe(true);
      expect(saPerms.has('governance:requests:create')).toBe(true);
      expect(saPerms.has('media:read')).toBe(true);
      expect(saPerms.has('media:delete')).toBe(true);
      for (const denied of [
        'content:read',
        'content:write',
        'content:approve_ordinary',
        'content:publish_urgent',
        'media:upload',
        'newsletter:manage',
        'governance:requests:review',
        'governance:requests:execute',
      ] as const) {
        expect(saPerms.has(denied), `SA must NOT hold ${denied}`).toBe(false);
      }

      // Director: full ordinary editorial/media, approval, urgent default, critical/legal voting & exec.
      for (const allowed of [
        'content:write',
        'content:approve_ordinary',
        'content:publish_urgent',
        'content:publish_legal',
        'media:upload',
        'media:delete',
        'newsletter:manage',
        'newsletter:export_delete',
        'subscriptions:manage',
        'governance:requests:review',
        'governance:requests:execute',
        'audit:events:read',
        'system:diagnostics:read',
        'analytics:read',
      ] as const) {
        expect(d1Perms.has(allowed), `Director MUST hold ${allowed}`).toBe(true);
      }

      // Content Manager: editorial + media + newsletter + analytics; NO urgent default or voter rights.
      for (const allowed of [
        'content:write',
        'content:approve_ordinary',
        'content:publish_ordinary',
        'media:upload',
        'media:delete',
        'newsletter:read',
        'newsletter:manage',
        'analytics:read',
      ] as const) {
        expect(cmPerms.has(allowed), `CM MUST hold ${allowed}`).toBe(true);
      }
      for (const denied of [
        'content:publish_urgent',
        'content:publish_legal',
        'governance:requests:review',
        'governance:requests:execute',
        'audit:events:read',
        'access:users:read',
        'system:diagnostics:read',
      ] as const) {
        expect(cmPerms.has(denied), `CM must NOT hold ${denied}`).toBe(false);
      }

      // Viewer: read-only dashboard + analytics + personal notifications + own security ONLY.
      expect(Array.from(vwPerms).sort()).toEqual([
        'admin:overview:read',
        'analytics:read',
        'notifications:read',
        'settings:security:manage',
      ]);
    } finally {
      await close();
    }
  });

  it('enforces Director authoring, independent ordinary approval, author self-approval block, and media ownership', async () => {
    const { db, close } = await setupDb();
    try {
      const sa = await addUser(db, {
        id: 'usr_s3_sa2',
        email: 'sa2@test.arovyannt.invalid',
        name: 'SA',
        role: 'super_administrator',
      });
      const d1 = await addUser(db, {
        id: 'usr_s3_d1b',
        email: 'd1b@test.arovyannt.invalid',
        name: 'Director 1',
        role: 'director',
      });
      const cm = await addUser(db, {
        id: 'usr_s3_cm2',
        email: 'cm2@test.arovyannt.invalid',
        name: 'CM',
        role: 'content_manager',
      });

      // SA cannot author content.
      await expect(
        createContentDraft(db, sa, {
          contentType: 'insight',
          slug: 'sa-blocked',
          classification: 'ordinary',
          bodyAst: {
            type: 'doc',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Test' }] }],
          },
        }),
      ).rejects.toMatchObject({ statusCode: 403 });

      // Director authors ordinary draft.
      const draft = await createContentDraft(db, d1, {
        contentType: 'insight',
        slug: 'director-authored',
        classification: 'ordinary',
        bodyAst: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello AROVYANNT' }] }],
        },
      });

      // CM submits Director's draft for approval; Director (original author!) MUST still be blocked from approving.
      const req = await requestContentApproval(db, cm, {
        contentItemId: draft.contentItemId,
        revisionId: draft.revisionId,
        comment: 'Submitting for independent review',
      });
      await expect(
        submitContentApprovalDecision(db, d1, {
          requestId: req.requestId,
          decision: 'approve',
          expectedPayloadHash: req.boundPayloadHash,
        }),
      ).rejects.toMatchObject({ statusCode: 403 });

      // CM (requester) is also blocked from self-approving.
      await expect(
        submitContentApprovalDecision(db, cm, {
          requestId: req.requestId,
          decision: 'approve',
          expectedPayloadHash: req.boundPayloadHash,
        }),
      ).rejects.toMatchObject({ statusCode: 403 });

      // Second independent Director approves cleanly!
      const d2 = await addUser(db, {
        id: 'usr_s3_d2b',
        email: 'd2b@test.arovyannt.invalid',
        name: 'Director 2',
        role: 'director',
      });
      const approved = await submitContentApprovalDecision(db, d2, {
        requestId: req.requestId,
        decision: 'approve',
        expectedPayloadHash: req.boundPayloadHash,
      });
      expect(approved.status).toBe('approved');

      // Media ownership: Director CANNOT delete CM's unreferenced media asset.
      const storage = new InMemoryMediaStorageAdapter();
      await storage.putObject({
        objectKey: 'test/cm-own.webp',
        bytes: Buffer.from('fake-webp'),
        contentType: 'image/webp',
        cacheControl: 'private, max-age=3600',
      });
      await db.insert(mediaAssets).values({
        id: 'med_cm_own',
        envPrefix: 'test',
        objectKey: 'test/cm-own.webp',
        mediaKind: 'image',
        mimeType: 'image/webp',
        byteSize: 9,
        sha256Hash: 'a'.repeat(64),
        altText: 'CM asset',
        status: 'ready',
        uploadedByUserId: cm.userId,
      });
      await expect(deleteMediaAssetSafely(db, d1, storage, 'med_cm_own')).rejects.toMatchObject({
        statusCode: 403,
      });
      // Owner (CM) CAN delete own unreferenced media asset.
      await expect(deleteMediaAssetSafely(db, cm, storage, 'med_cm_own')).resolves.toMatchObject({
        physicalObjectDeleted: true,
      });

      // SA CAN delete unreferenced orphaned media (uploadedByUserId = null) and cross-user unreferenced media,
      // but CANNOT delete media referenced by any content revision (409).
      await storage.putObject({
        objectKey: 'test/orphan.webp',
        bytes: Buffer.from('orphan-webp'),
        contentType: 'image/webp',
        cacheControl: 'private, max-age=3600',
      });
      await db.insert(mediaAssets).values({
        id: 'med_orphan',
        envPrefix: 'test',
        objectKey: 'test/orphan.webp',
        mediaKind: 'image',
        mimeType: 'image/webp',
        byteSize: 11,
        sha256Hash: 'b'.repeat(64),
        altText: 'Orphan asset',
        status: 'ready',
        uploadedByUserId: null,
      });
      await expect(deleteMediaAssetSafely(db, d1, storage, 'med_orphan')).rejects.toMatchObject({
        statusCode: 403,
      });
      await expect(deleteMediaAssetSafely(db, sa, storage, 'med_orphan')).resolves.toMatchObject({
        physicalObjectDeleted: true,
      });

      // Referenced media MUST be blocked even for Super Administrator (409).
      await storage.putObject({
        objectKey: 'test/pinned.webp',
        bytes: Buffer.from('pinned-webp'),
        contentType: 'image/webp',
        cacheControl: 'private, max-age=3600',
      });
      await db.insert(mediaAssets).values({
        id: 'med_pinned',
        envPrefix: 'test',
        objectKey: 'test/pinned.webp',
        mediaKind: 'image',
        mimeType: 'image/webp',
        byteSize: 11,
        sha256Hash: 'c'.repeat(64),
        altText: 'Pinned asset',
        status: 'ready',
        uploadedByUserId: cm.userId,
      });
      await db.insert(contentMediaRefs).values({
        id: 'cmr_pinned_sa_test',
        mediaAssetId: 'med_pinned',
        contentItemId: draft.contentItemId,
        revisionId: draft.revisionId,
        refRole: 'cover',
        isActivePin: true,
      });
      await expect(deleteMediaAssetSafely(db, sa, storage, 'med_pinned')).rejects.toMatchObject({
        statusCode: 409,
      });
      expect((await storage.headObject('test/pinned.webp')).exists).toBe(true);
    } finally {
      await close();
    }
  });

  it('blocks unilateral urgent-publish override even in initial_delivery, supports governed grant/revoke, and isolates personal notifications', async () => {
    const { db, close } = await setupDb();
    try {
      const sa = await addUser(db, {
        id: 'usr_s3_sa3',
        email: 'sa3@test.arovyannt.invalid',
        name: 'SA',
        role: 'super_administrator',
      });
      const d1 = await addUser(db, {
        id: 'usr_s3_d1c',
        email: 'd1c@test.arovyannt.invalid',
        name: 'D1',
        role: 'director',
      });
      const d2 = await addUser(db, {
        id: 'usr_s3_d2c',
        email: 'd2c@test.arovyannt.invalid',
        name: 'D2',
        role: 'director',
      });
      const d3 = await addUser(db, {
        id: 'usr_s3_d3c',
        email: 'd3c@test.arovyannt.invalid',
        name: 'D3',
        role: 'director',
      });
      const cm = await addUser(db, {
        id: 'usr_s3_cm3',
        email: 'cm3@test.arovyannt.invalid',
        name: 'CM',
        role: 'content_manager',
      });
      const vw = await addUser(db, {
        id: 'usr_s3_vw3',
        email: 'vw3@test.arovyannt.invalid',
        name: 'Viewer',
        role: 'viewer',
      });

      // Unilateral SA grant of content:publish_urgent to CM MUST be blocked even in initial_delivery!
      await expect(
        setUserPermissionOverride(
          db,
          sa,
          cm.userId,
          'content:publish_urgent',
          'grant',
          'Attempt unilateral urgent grant',
          CRITICAL_CONFIRMATION_PHRASE,
        ),
      ).rejects.toMatchObject({ statusCode: 403 });

      const blockedAudits = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.action, 'rbac.permission_override_blocked_governance_required'));
      expect(blockedAudits.length).toBeGreaterThanOrEqual(1);

      // CM cannot urgent-publish without governed grant.
      const draft = await createContentDraft(db, cm, {
        contentType: 'insight',
        slug: 'urgent-test',
        classification: 'ordinary',
        bodyAst: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Urgent copy' }] }],
        },
      });
      await expect(
        publishContentRevision(db, cm, {
          contentItemId: draft.contentItemId,
          revisionId: draft.revisionId,
          expectedVersion: 1,
          urgentBypass: true,
          urgentAckPhrase: URGENT_PUBLISH_ACK_PHRASE,
          urgentReason: 'Emergency update needed now',
        }),
      ).rejects.toMatchObject({ statusCode: 403 });

      // Governed grant via critical_access_change (2 of 3 independent directors approve).
      const grantReq = await createApprovalRequest(db, d1, {
        requestType: 'critical_access_change',
        title: 'Grant urgent publish to CM',
        summary: 'Temporary urgent publication grant for campaign launch.',
        targetResourceType: 'user',
        targetResourceId: cm.userId,
        payload: {
          action: 'grant_permission',
          targetUserId: cm.userId,
          permissionKey: 'content:publish_urgent',
          reason: 'Approved launch window',
        },
      });
      await submitGovernanceDecision(db, d2, {
        requestId: grantReq.id,
        decision: 'approve',
        expectedPayloadHash: grantReq.payloadHash,
      });
      await submitGovernanceDecision(db, d3, {
        requestId: grantReq.id,
        decision: 'approve',
        expectedPayloadHash: grantReq.payloadHash,
      });
      await executeApprovedRequest(db, d2, grantReq.id, CRITICAL_CONFIRMATION_PHRASE);
      expect((await getEffectivePermissions(db, cm.userId)).has('content:publish_urgent')).toBe(
        true,
      );

      // Governed revoke invalidates CM permission AND active sessions.
      const cmSes = await createServerSession(db, cm.userId, { mfaVerified: true });
      const revokeReq = await createApprovalRequest(db, d1, {
        requestType: 'critical_access_change',
        title: 'Revoke urgent publish from CM',
        summary: 'End of approved launch window — revoke urgent publish.',
        targetResourceType: 'user',
        targetResourceId: cm.userId,
        payload: {
          action: 'revoke_permission',
          targetUserId: cm.userId,
          permissionKey: 'content:publish_urgent',
          reason: 'Launch window ended',
        },
      });
      await submitGovernanceDecision(db, d2, {
        requestId: revokeReq.id,
        decision: 'approve',
        expectedPayloadHash: revokeReq.payloadHash,
      });
      await submitGovernanceDecision(db, d3, {
        requestId: revokeReq.id,
        decision: 'approve',
        expectedPayloadHash: revokeReq.payloadHash,
      });
      await executeApprovedRequest(db, d3, revokeReq.id, CRITICAL_CONFIRMATION_PHRASE);
      expect((await getEffectivePermissions(db, cm.userId)).has('content:publish_urgent')).toBe(
        false,
      );
      const remainingSes = await db.select().from(sessions).where(eq(sessions.id, cmSes.sessionId));
      expect(remainingSes).toHaveLength(0);

      // Personal notification read-state isolation (Viewer cannot mark CM's alert read).
      await enqueueNotification(db, {
        dedupKey: 's3-notif-cm-only',
        templateKey: 'system.notice',
        title: 'CM notice',
        body: 'Personal notice for CM',
        resourceType: 'system',
        resourceId: 'sys-1',
        channels: ['in_app'],
        recipients: [{ userId: cm.userId, email: cm.email }],
      });
      const [cmRec] = await db
        .select({ id: notificationRecipients.id })
        .from(notificationRecipients)
        .where(eq(notificationRecipients.recipientEmail, cm.email))
        .limit(1);
      expect(cmRec?.id).toBeTruthy();
      expect(await markNotificationRead(db, cmRec!.id, vw.email)).toBe(false);
      expect(await markNotificationRead(db, cmRec!.id, cm.email)).toBe(true);
    } finally {
      await close();
    }
  });

  it('restricts Content Manager governance request types and enforces 2-director legal quorum in initial_delivery', async () => {
    const { db, close } = await setupDb();
    try {
      const d1 = await addUser(db, {
        id: 'usr_s3_d1q',
        email: 'd1q@test.arovyannt.invalid',
        name: 'D1',
        role: 'director',
      });
      const d2 = await addUser(db, {
        id: 'usr_s3_d2q',
        email: 'd2q@test.arovyannt.invalid',
        name: 'D2',
        role: 'director',
      });
      const d3 = await addUser(db, {
        id: 'usr_s3_d3q',
        email: 'd3q@test.arovyannt.invalid',
        name: 'D3',
        role: 'director',
      });
      const cm = await addUser(db, {
        id: 'usr_s3_cmq',
        email: 'cmq@test.arovyannt.invalid',
        name: 'CM',
        role: 'content_manager',
      });

      // CM MUST be denied critical_deletion, critical_policy_change, policy_toggle, and non-urgent critical_access_change.
      for (const reqType of [
        'critical_deletion',
        'critical_policy_change',
        'policy_toggle',
      ] as const) {
        await expect(
          createApprovalRequest(db, cm, {
            requestType: reqType,
            title: `Blocked ${reqType}`,
            summary: 'CM must not initiate restricted request types.',
            targetResourceType: 'system',
            targetResourceId: 'sys-1',
            payload: { test: true },
          }),
        ).rejects.toMatchObject({ statusCode: 403 });
      }
      await expect(
        createApprovalRequest(db, cm, {
          requestType: 'critical_access_change',
          title: 'Blocked non-urgent access request',
          summary: 'CM must not request arbitrary permission overrides.',
          targetResourceType: 'user',
          targetResourceId: cm.userId,
          payload: {
            action: 'grant_permission',
            targetUserId: cm.userId,
            permissionKey: 'audit:events:read',
          },
        }),
      ).rejects.toMatchObject({ statusCode: 403 });

      const deniedTypeAudits = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.action, 'governance.request_type_denied'));
      expect(deniedTypeAudits.length).toBe(4);

      // CM IS allowed to initiate urgent-publish access change requests (still requires >=2 directors).
      const cmUrgentReq = await createApprovalRequest(db, cm, {
        requestType: 'critical_access_change',
        title: 'Request urgent publish access',
        summary: 'Legitimate CM request for governed urgent publish access.',
        targetResourceType: 'user',
        targetResourceId: cm.userId,
        payload: {
          action: 'grant_permission',
          targetUserId: cm.userId,
          permissionKey: 'content:publish_urgent',
        },
      });
      expect(cmUrgentReq.quorumRequired).toBeGreaterThanOrEqual(2);
      expect(cmUrgentReq.operatingMode).toBe('initial_delivery');

      // Legal/critical quorum remains strictly 2 independent Directors even in initial_delivery.
      const legalDraft = await createContentDraft(db, d1, {
        contentType: 'legal_policy',
        slug: 'terms-initial-delivery',
        classification: 'legal',
        bodyAst: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Legal terms v1' }] }],
        },
      });

      // Urgent bypass on legal item is strictly blocked even for Director in initial_delivery.
      await expect(
        publishContentRevision(db, d1, {
          contentItemId: legalDraft.contentItemId,
          revisionId: legalDraft.revisionId,
          expectedVersion: 1,
          urgentBypass: true,
          urgentAckPhrase: URGENT_PUBLISH_ACK_PHRASE,
          urgentReason: 'Attempting legal bypass in initial delivery',
        }),
      ).rejects.toMatchObject({ statusCode: 403 });

      const govLegal = await createApprovalRequest(db, d1, {
        requestType: 'critical_policy_change',
        title: 'Approve legal policy terms',
        summary: 'Two independent directors required even in initial delivery.',
        targetResourceType: 'content_item',
        targetResourceId: legalDraft.contentItemId,
        payload: {
          contentType: 'legal_policy',
          slug: 'terms-initial-delivery',
          bodyAst: {
            type: 'doc',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Legal terms v1' }] }],
          },
          sectionVisibility: {},
          seoMeta: {},
        },
      });
      expect(govLegal.operatingMode).toBe('initial_delivery');
      expect(govLegal.quorumRequired).toBe(2);

      // Single approval MUST NOT allow execution.
      const oneApproval = await submitGovernanceDecision(db, d2, {
        requestId: govLegal.id,
        decision: 'approve',
        expectedPayloadHash: govLegal.payloadHash,
      });
      expect(oneApproval.status).toBe('pending');
      expect(oneApproval.approvalsCount).toBe(1);
      await expect(
        executeApprovedRequest(db, d2, govLegal.id, CRITICAL_CONFIRMATION_PHRASE),
      ).rejects.toMatchObject({ statusCode: 409 });

      // Second independent Director completes quorum and enables execution.
      const twoApprovals = await submitGovernanceDecision(db, d3, {
        requestId: govLegal.id,
        decision: 'approve',
        expectedPayloadHash: govLegal.payloadHash,
      });
      expect(twoApprovals.status).toBe('approved');
      expect(twoApprovals.approvalsCount).toBe(2);
      const executed = await executeApprovedRequest(
        db,
        d3,
        govLegal.id,
        CRITICAL_CONFIRMATION_PHRASE,
      );
      expect(executed.executed).toBe(true);

      // Unilateral promotion of existing CM to Director MUST be blocked even in initial_delivery.
      await expect(
        reassignUserRole(
          db,
          d1,
          cm.userId,
          'director',
          'Attempt unilateral promotion',
          CRITICAL_CONFIRMATION_PHRASE,
        ),
      ).rejects.toMatchObject({ statusCode: 403 });

      const saProm = await addUser(db, {
        id: 'usr_s3_sa_prom',
        email: 'sa-prom@test.arovyannt.invalid',
        name: 'SA Prom',
        role: 'super_administrator',
      });
      await expect(
        reassignUserRole(
          db,
          saProm,
          cm.userId,
          'director',
          'Attempt SA unilateral promotion',
          CRITICAL_CONFIRMATION_PHRASE,
        ),
      ).rejects.toMatchObject({ statusCode: 403 });

      const blockedPromAudits = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.action, 'user.role_reassignment_blocked_governance_required'));
      expect(blockedPromAudits.length).toBeGreaterThanOrEqual(1);

      // Revoking a registered CM's allowlist entry with roleKey='director' MUST NOT mutate allowlist role_key.
      await upsertAllowlistEntry(
        db,
        saProm,
        cm.email,
        'director',
        'revoked',
        'Attempt role swap on revoke',
        CRITICAL_CONFIRMATION_PHRASE,
      );
      const [allowAfterRevoke] = await db
        .select({ roleKey: emailAllowlist.roleKey })
        .from(emailAllowlist)
        .where(eq(emailAllowlist.email, cm.email))
        .limit(1);
      expect(allowAfterRevoke?.roleKey).toBe('content_manager');

      // Governed promotion via critical_access_change (2 independent Directors) succeeds & revokes sessions.
      const cmSesBefore = await createServerSession(db, cm.userId, { mfaVerified: true });
      const promReq = await createApprovalRequest(db, d1, {
        requestType: 'critical_access_change',
        title: 'Promote CM to Director',
        summary: 'Governed peer-approved Director promotion.',
        targetResourceType: 'user',
        targetResourceId: cm.userId,
        payload: {
          action: 'promote_to_director',
          targetUserId: cm.userId,
          reason: 'Board appointment approved',
        },
      });
      await submitGovernanceDecision(db, d2, {
        requestId: promReq.id,
        decision: 'approve',
        expectedPayloadHash: promReq.payloadHash,
      });
      await submitGovernanceDecision(db, d3, {
        requestId: promReq.id,
        decision: 'approve',
        expectedPayloadHash: promReq.payloadHash,
      });
      await executeApprovedRequest(db, d2, promReq.id, CRITICAL_CONFIRMATION_PHRASE);

      const [promotedRole] = await db
        .select({ roleKey: userRoles.roleKey })
        .from(userRoles)
        .where(eq(userRoles.userId, cm.userId))
        .limit(1);
      expect(promotedRole?.roleKey).toBe('director');
      const [promotedAllow] = await db
        .select({ roleKey: emailAllowlist.roleKey })
        .from(emailAllowlist)
        .where(eq(emailAllowlist.email, cm.email))
        .limit(1);
      expect(promotedAllow?.roleKey).toBe('director');
      expect(
        await db.select().from(sessions).where(eq(sessions.id, cmSesBefore.sessionId)),
      ).toHaveLength(0);
    } finally {
      await close();
    }
  });
});
