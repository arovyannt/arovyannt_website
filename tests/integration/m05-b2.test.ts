import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  InMemoryMediaStorageAdapter,
  applyCacheInvalidationEvent,
  claimDueJobs,
  consumeInternalReplayNonce,
  createContentDraft,
  deleteMediaAssetSafely,
  enqueueDurableJob,
  executeScheduledPublicationJob,
  processClaimedJob,
  publishContentRevision,
  registerMediaAsset,
  requestContentApproval,
  rollbackContentToDraft,
  runInternalJobTick,
  saveContentDraftRevision,
  scheduleContentPublication,
  submitContentApprovalDecision,
  unpublishContent,
  type ActorContext,
} from '@arovyannt/auth';
import {
  type AppDb,
  type PublicReaderExecutor,
  approvalRequests,
  assertPublicReaderEnvironmentMatch,
  auditEvents,
  backgroundJobs,
  cacheInvalidationEvents,
  contentRevisions,
  contentSchedules,
  emailAllowlist,
  getPublishedContentBySlug,
  legalContentVersions,
  listPublishedMedia,
  mediaAssets,
  seedDatabase,
  userRoles,
  users,
} from '@arovyannt/db';
import * as schema from '@arovyannt/db/schema';

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const DOC = (text: string) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

function preparePsqlFileForPglite(filePath: string, vars: Record<string, string>): string {
  let sql = fs.readFileSync(filePath, 'utf8');
  sql = sql.replace(/\\if\s+:\{\?[^}]+\}[\s\S]*?\\endif/gm, '');
  for (const [varName, value] of Object.entries(vars)) {
    sql = sql.replace(
      new RegExp(
        `SELECT format\\('CREATE ROLE %I NOINHERIT LOGIN', :'${varName}'\\)\\s*WHERE NOT EXISTS \\(SELECT 1 FROM pg_roles WHERE rolname = :'${varName}'\\) \\\\gexec`,
      ),
      () =>
        `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${value}') THEN EXECUTE format('CREATE ROLE %I NOINHERIT LOGIN', '${value}'); END IF; END $$;`,
    );
    sql = sql.replaceAll(`:'${varName}'`, `'${value}'`);
    sql = sql.replaceAll(`:"${varName}"`, `"${value}"`);
  }
  return sql;
}

async function setupEnv() {
  const client = new PGlite();
  await client.waitReady;
  const dir = path.resolve(process.cwd(), 'packages/db/drizzle');
  for (const file of fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    const raw = fs.readFileSync(path.join(dir, file), 'utf8');
    for (const stmt of raw
      .split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter(Boolean)) {
      await client.exec(stmt);
    }
  }
  const db = drizzlePglite(client, { schema }) as unknown as AppDb;
  await seedDatabase(db, { appEnv: 'test' });

  const syntheticUsers: Array<{
    id: string;
    email: string;
    role: 'super_administrator' | 'director' | 'administrator' | 'content_manager' | 'viewer';
    name: string;
  }> = [
    { id: 'u_sa', email: 'sa@test.arovyannt.invalid', role: 'super_administrator', name: 'SA' },
    { id: 'u_d1', email: 'd1@test.arovyannt.invalid', role: 'director', name: 'Dir 1' },
    { id: 'u_d2', email: 'd2@test.arovyannt.invalid', role: 'director', name: 'Dir 2' },
    { id: 'u_cm1', email: 'cm1@test.arovyannt.invalid', role: 'content_manager', name: 'CM 1' },
    { id: 'u_cm2', email: 'cm2@test.arovyannt.invalid', role: 'content_manager', name: 'CM 2' },
    { id: 'u_view', email: 'v@test.arovyannt.invalid', role: 'viewer', name: 'Viewer' },
  ];

  for (const u of syntheticUsers) {
    await db.insert(users).values({ id: u.id, name: u.name, email: u.email, status: 'active' });
    await db
      .insert(emailAllowlist)
      .values({ id: `allow_${u.id}`, email: u.email, roleKey: u.role, status: 'allowed' });
    await db.insert(userRoles).values({ userId: u.id, roleKey: u.role });
  }

  await client.exec(
    preparePsqlFileForPglite(
      path.resolve(process.cwd(), 'packages/db/sql/public-reader-grants.sql'),
      { public_reader_role: 'arovyannt_public_reader_b2' },
    ),
  );

  const actors: Record<string, ActorContext> = {
    sa: { userId: 'u_sa', email: 'sa@test.arovyannt.invalid', role: 'super_administrator' },
    d1: { userId: 'u_d1', email: 'd1@test.arovyannt.invalid', role: 'director' },
    d2: { userId: 'u_d2', email: 'd2@test.arovyannt.invalid', role: 'director' },
    cm1: { userId: 'u_cm1', email: 'cm1@test.arovyannt.invalid', role: 'content_manager' },
    cm2: { userId: 'u_cm2', email: 'cm2@test.arovyannt.invalid', role: 'content_manager' },
    viewer: { userId: 'u_view', email: 'v@test.arovyannt.invalid', role: 'viewer' },
  };

  const readerExec: PublicReaderExecutor = {
    async query<R extends Record<string, unknown>>(text: string, values?: readonly unknown[]) {
      await client.exec(`SET ROLE arovyannt_public_reader_b2`);
      try {
        const res = await client.query<R>(text, values ? [...values] : undefined);
        return { rows: res.rows };
      } finally {
        await client.exec(`RESET ROLE`);
      }
    },
  };

  return { client, db, actors, readerExec };
}

describe('M05 Batch B2 — CMS, Governance, Public Reader, Media & Durable Jobs (PGlite)', () => {
  it('enforces draft isolation, concurrency 409, self-approval block, urgent bypass rules, dual retention, rollback-to-draft & public reader', async () => {
    const { client, db, actors, readerExec } = await setupEnv();
    try {
      // Public reader marker guard works & rejects mismatches
      await expect(assertPublicReaderEnvironmentMatch(readerExec, 'test')).resolves.toBeUndefined();
      await expect(assertPublicReaderEnvironmentMatch(readerExec, 'production')).rejects.toThrow(
        /ENVIRONMENT_MISMATCH/,
      );

      // Viewer cannot create drafts
      await expect(
        createContentDraft(db, actors.viewer!, {
          contentType: 'service',
          slug: 'nope',
          bodyAst: DOC('blocked'),
        }),
      ).rejects.toThrow(/Missing required permission/i);

      // Create ordinary draft v1
      const draft1 = await createContentDraft(db, actors.cm1!, {
        contentType: 'service',
        slug: 'cloud-eng',
        classification: 'ordinary',
        sectionVisibility: { faq: false },
        seoMeta: { title: 'Cloud v1' },
        bodyAst: DOC('v1 body'),
      });

      // Draft is invisible to public reader
      expect(await getPublishedContentBySlug(readerExec, 'service', 'cloud-eng')).toBeNull();

      // Concurrency: stale expectedVersion triggers 409
      await expect(
        saveContentDraftRevision(db, actors.cm1!, {
          contentItemId: draft1.contentItemId,
          expectedVersion: 99,
          bodyAst: DOC('stale'),
          changeSummary: 'stale save',
        }),
      ).rejects.toThrow(/concurrently/i);

      // Request approval & prove self-approval is blocked with persisted denial audit
      const req1 = await requestContentApproval(db, actors.cm1!, {
        contentItemId: draft1.contentItemId,
        revisionId: draft1.revisionId,
      });
      await expect(
        submitContentApprovalDecision(db, actors.cm1!, {
          requestId: req1.requestId,
          expectedPayloadHash: req1.boundPayloadHash,
          decision: 'approve',
        }),
      ).rejects.toThrow(/own content/i);
      const deniedAudits = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.action, 'content.self_approval_blocked'));
      expect(deniedAudits).toHaveLength(1);
      expect(deniedAudits[0]?.outcome).toBe('denied');

      // Peer CM approves & publishes v1
      await submitContentApprovalDecision(db, actors.cm2!, {
        requestId: req1.requestId,
        expectedPayloadHash: req1.boundPayloadHash,
        decision: 'approve',
      });
      const pub1 = await publishContentRevision(
        db,
        actors.cm1!,
        {
          contentItemId: draft1.contentItemId,
          revisionId: draft1.revisionId,
          expectedVersion: 1,
          approvalRequestId: req1.requestId,
        },
        { envMarker: 'test' },
      );
      expect(pub1.publishedVersionNumber).toBe(1);

      const live1 = await getPublishedContentBySlug(readerExec, 'service', 'cloud-eng');
      expect(live1?.seoMetaJson).toEqual({ title: 'Cloud v1' });
      expect(live1?.sectionVisibilityJson).toEqual({ faq: false });

      // Saving draft v2 preserves live v1 snapshot in public reader!
      const rev2 = await saveContentDraftRevision(db, actors.cm1!, {
        contentItemId: draft1.contentItemId,
        expectedVersion: 2,
        seoMeta: { title: 'UNAPPROVED v2' },
        sectionVisibility: { faq: true },
        bodyAst: DOC('v2 body'),
        changeSummary: 'Draft v2',
      });
      const stillLive1 = await getPublishedContentBySlug(readerExec, 'service', 'cloud-eng');
      expect(stillLive1?.seoMetaJson).toEqual({ title: 'Cloud v1' });
      expect(stillLive1?.sectionVisibilityJson).toEqual({ faq: false });

      // Super Admin cannot use urgent bypass; CM urgent bypass works with I AM RESPONSIBLE + reason >= 10 chars
      await expect(
        publishContentRevision(db, actors.sa!, {
          contentItemId: draft1.contentItemId,
          revisionId: rev2.revisionId,
          expectedVersion: rev2.version,
          urgentBypass: true,
          urgentAckPhrase: 'I AM RESPONSIBLE',
          urgentReason: 'Emergency typo fix on live page',
        }),
      ).rejects.toThrow(/Missing required permission/i);
      await expect(
        publishContentRevision(db, actors.cm1!, {
          contentItemId: draft1.contentItemId,
          revisionId: rev2.revisionId,
          expectedVersion: rev2.version,
          urgentBypass: true,
          urgentAckPhrase: 'I CONFIRM',
          urgentReason: 'Emergency typo fix on live page',
        }),
      ).rejects.toThrow(/I AM RESPONSIBLE/i);

      // Publish 4 more ordinary revisions via urgent bypass to verify retention prunes to latest 3
      let curVersion = rev2.version;
      let curRevId = rev2.revisionId;
      for (let i = 2; i <= 5; i++) {
        await publishContentRevision(
          db,
          actors.cm1!,
          {
            contentItemId: draft1.contentItemId,
            revisionId: curRevId,
            expectedVersion: curVersion,
            urgentBypass: true,
            urgentAckPhrase: 'I AM RESPONSIBLE',
            urgentReason: `Urgent operational update #${i}`,
          },
          { envMarker: 'test' },
        );
        curVersion += 1;
        if (i < 5) {
          const next = await saveContentDraftRevision(db, actors.cm1!, {
            contentItemId: draft1.contentItemId,
            expectedVersion: curVersion,
            seoMeta: { title: `Cloud v${i + 1}` },
            bodyAst: DOC(`v${i + 1} body`),
            changeSummary: `Update v${i + 1}`,
          });
          curVersion = next.version;
          curRevId = next.revisionId;
        }
      }

      const activeSnapshots = await db
        .select()
        .from(contentRevisions)
        .where(
          and(
            eq(contentRevisions.contentItemId, draft1.contentItemId),
            eq(contentRevisions.isPublishedSnapshot, true),
          ),
        );
      expect(activeSnapshots.filter((s) => !s.prunedAtUtc)).toHaveLength(3);
      expect(activeSnapshots.filter((s) => Boolean(s.prunedAtUtc))).toHaveLength(2);

      // Rollback creates a new draft revision WITHOUT overwriting live published revision!
      const newestSnap = activeSnapshots
        .filter((s) => !s.prunedAtUtc)
        .sort((a, b) => a.revisionNumber - b.revisionNumber)[0]!;
      const rolled = await rollbackContentToDraft(db, actors.cm1!, {
        contentItemId: draft1.contentItemId,
        expectedVersion: curVersion,
        sourceRevisionId: newestSnap.id,
        changeSummary: 'Revert to earlier snapshot',
      });
      expect(rolled.revisionNumber).toBe(6);
      const stillV5 = await getPublishedContentBySlug(readerExec, 'service', 'cloud-eng');
      expect(stillV5?.publishedVersionNumber).toBe(5);

      // Unpublish withdraws immediately from public reader and flags expireZero: true
      const unpub = await unpublishContent(
        db,
        actors.cm1!,
        {
          contentItemId: draft1.contentItemId,
          expectedVersion: curVersion + 1,
          reason: 'Service retired for revision',
        },
        { envMarker: 'test' },
      );
      expect(await getPublishedContentBySlug(readerExec, 'service', 'cloud-eng')).toBeNull();
      const [unpubJob] = await db
        .select()
        .from(backgroundJobs)
        .where(eq(backgroundJobs.idempotencyKey, `cache_inv:${unpub.invalidationEventId}`));
      expect((unpubJob?.payloadJson as { expireZero?: boolean })?.expireZero).toBe(true);
    } finally {
      await client.close();
    }
  });

  it('enforces legal 2-director quorum, zero bypass, immutable archive, scheduling revalidation & media reference safety', async () => {
    const { client, db, actors, readerExec } = await setupEnv();
    try {
      const storage = new InMemoryMediaStorageAdapter();
      const uploaded = await registerMediaAsset(db, actors.cm1!, storage, {
        bytes: PNG_BYTES,
        declaredMimeType: 'image/png',
        filename: 'policy.png',
        envPrefix: 'test',
        altText: 'Policy banner',
        skipOptimization: true,
      });
      // Private by default: absent from public_published_media_v
      expect(await listPublishedMedia(readerExec)).toHaveLength(0);

      // Legal draft created by content_manager (director lacks content:write by default per §10)
      const legal = await createContentDraft(db, actors.cm1!, {
        contentType: 'legal_policy',
        slug: 'privacy-policy',
        classification: 'legal',
        bodyAst: DOC('Privacy v1'),
        mediaAssetIds: [{ mediaAssetId: uploaded.id, refRole: 'cover' }],
      });

      // Deleting referenced media is blocked (409)
      await expect(deleteMediaAssetSafely(db, actors.sa!, storage, uploaded.id)).rejects.toThrow(
        /referenced/i,
      );

      // Urgent bypass on legal item MUST fail with denial audit
      await expect(
        publishContentRevision(db, actors.d1!, {
          contentItemId: legal.contentItemId,
          revisionId: legal.revisionId,
          expectedVersion: 1,
          urgentBypass: true,
          urgentAckPhrase: 'I AM RESPONSIBLE',
          urgentReason: 'Attempted legal bypass',
        }),
      ).rejects.toThrow(/prohibited/i);

      // CM cannot publish legal content even with confirmation phrase
      await expect(
        publishContentRevision(db, actors.cm1!, {
          contentItemId: legal.contentItemId,
          revisionId: legal.revisionId,
          expectedVersion: 1,
          confirmationPhrase: 'I CONFIRM',
          legalVersionLabel: 'v1.0',
        }),
      ).rejects.toThrow(/Missing required permission/i);

      // Create executed 2-director M04 governance request matching exact item & payload hash
      await db.insert(approvalRequests).values({
        id: 'gov_legal_exec',
        requestType: 'critical_policy_change',
        title: 'Approve Privacy v1',
        summary: 'Synthetic executed quorum request.',
        targetResourceType: 'content_item',
        targetResourceId: legal.contentItemId,
        payloadJson: { slug: 'privacy-policy' },
        payloadHash: legal.payloadHash,
        requestedByUserId: actors.d1!.userId,
        quorumRequired: 2,
        thresholdMode: 'all_other_active_directors',
        votingPopulation: 'active_directors_excluding_requester',
        eligibleVoterCount: 2,
        eligibleDenominator: 2,
        status: 'executed',
      });

      const legalReq = await requestContentApproval(db, actors.cm1!, {
        contentItemId: legal.contentItemId,
        revisionId: legal.revisionId,
        linkedGovernanceRequestId: 'gov_legal_exec',
      });

      // Editorial approval on legal content is forbidden
      await expect(
        submitContentApprovalDecision(db, actors.cm2!, {
          requestId: legalReq.requestId,
          expectedPayloadHash: legalReq.boundPayloadHash,
          decision: 'approve',
        }),
      ).rejects.toThrow(/2-director/i);

      // Publish legal content writes immutable archive row
      const pubLegal = await publishContentRevision(
        db,
        actors.d1!,
        {
          contentItemId: legal.contentItemId,
          revisionId: legal.revisionId,
          expectedVersion: 1,
          approvalRequestId: legalReq.requestId,
          confirmationPhrase: 'I CONFIRM',
          legalVersionLabel: 'v1.0',
        },
        { envMarker: 'test' },
      );
      expect(pubLegal.legalVersionId).toBeTruthy();
      const archived = await db.select().from(legalContentVersions);
      expect(archived).toHaveLength(1);

      // Unreferenced media deletes cleanly
      const unref = await registerMediaAsset(db, actors.cm1!, storage, {
        bytes: PNG_BYTES,
        declaredMimeType: 'image/png',
        filename: 'unused.png',
        envPrefix: 'test',
        skipOptimization: true,
      });
      // Another CM cannot delete cm1's media
      await expect(deleteMediaAssetSafely(db, actors.cm2!, storage, unref.id)).rejects.toThrow(
        /own unreferenced/i,
      );
      await deleteMediaAssetSafely(db, actors.cm1!, storage, unref.id);
      const remaining = await db.select().from(mediaAssets).where(eq(mediaAssets.id, unref.id));
      expect(remaining).toHaveLength(0);

      // Scheduling + execution-time revocation check
      const ord = await createContentDraft(db, actors.cm1!, {
        contentType: 'insight',
        slug: 'sched-post',
        bodyAst: DOC('Scheduled body'),
      });
      const ordReq = await requestContentApproval(db, actors.cm1!, {
        contentItemId: ord.contentItemId,
        revisionId: ord.revisionId,
      });
      await submitContentApprovalDecision(db, actors.cm2!, {
        requestId: ordReq.requestId,
        expectedPayloadHash: ordReq.boundPayloadHash,
        decision: 'approve',
      });

      const sched1 = await scheduleContentPublication(
        db,
        actors.cm1!,
        {
          contentItemId: ord.contentItemId,
          revisionId: ord.revisionId,
          scheduledForUtc: new Date(Date.now() + 60_000).toISOString(),
          displayTimezone: 'Asia/Kolkata',
          approvalRequestId: ordReq.requestId,
        },
        { envMarker: 'test' },
      );
      // Rescheduling supersedes previous schedule and marks old job cancelled_stale
      const sched2 = await scheduleContentPublication(
        db,
        actors.cm1!,
        {
          contentItemId: ord.contentItemId,
          revisionId: ord.revisionId,
          scheduledForUtc: new Date(Date.now() + 120_000).toISOString(),
          displayTimezone: 'Asia/Kolkata',
          approvalRequestId: ordReq.requestId,
        },
        { envMarker: 'test' },
      );
      expect(sched2.scheduleVersion).toBe(2);
      const [oldJob] = await db
        .select()
        .from(backgroundJobs)
        .where(eq(backgroundJobs.id, sched1.jobId));
      expect(oldJob?.status).toBe('cancelled_stale');

      // Suspend creator before scheduled job executes → MUST cancel stale, NOT publish!
      await db.update(users).set({ status: 'suspended' }).where(eq(users.id, actors.cm1!.userId));
      const [newJob] = await db
        .select()
        .from(backgroundJobs)
        .where(eq(backgroundJobs.id, sched2.jobId));
      const execOut = await executeScheduledPublicationJob(db, {
        id: newJob!.id,
        envMarker: 'test',
        scheduleVersion: newJob!.scheduleVersion,
        payloadJson: newJob!.payloadJson,
      });
      expect(execOut.status).toBe('cancelled_stale');
      const [schRow] = await db
        .select()
        .from(contentSchedules)
        .where(eq(contentSchedules.id, sched2.scheduleId));
      expect(schRow?.status).toBe('cancelled');
      expect(await getPublishedContentBySlug(readerExec, 'insight', 'sched-post')).toBeNull();
    } finally {
      await client.close();
    }
  });

  it('guarantees job idempotency, env isolation, expired lease recovery, dead-lettering, monotonic invalidation & HMAC nonce replay defense', async () => {
    const { client, db } = await setupEnv();
    try {
      // Idempotency deduplication
      const j1 = await enqueueDurableJob(db, {
        idempotencyKey: 'dup_key_1',
        jobType: 'cache.maintenance_sweep',
        envMarker: 'test',
        payloadJson: { n: 1 },
        maxAttempts: 2,
      });
      const j2 = await enqueueDurableJob(db, {
        idempotencyKey: 'dup_key_1',
        jobType: 'cache.maintenance_sweep',
        envMarker: 'test',
        payloadJson: { n: 2 },
      });
      expect(j1.deduplicated).toBe(false);
      expect(j2.deduplicated).toBe(true);
      expect(j2.jobId).toBe(j1.jobId);

      // Cross-env job MUST NOT be claimed by 'test' worker
      await enqueueDurableJob(db, {
        idempotencyKey: 'prod_only_job',
        jobType: 'cache.maintenance_sweep',
        envMarker: 'production',
        payloadJson: {},
      });
      const claimed = await claimDueJobs(db, { workerId: 'w1', envMarker: 'test', limit: 10 });
      expect(claimed.map((c) => c.id)).toEqual([j1.jobId]);

      // Simulate worker crash (expired lease) → reclaimed & dead-lettered after maxAttempts=2
      await db
        .update(backgroundJobs)
        .set({ leaseExpiresAtUtc: new Date(Date.now() - 10_000) })
        .where(eq(backgroundJobs.id, j1.jobId));
      const tick = await runInternalJobTick(db, {
        workerId: 'w2',
        envMarker: 'test',
        handlers: {
          'cache.maintenance_sweep': async () => {
            throw new Error('Bearer secret-token-value failure');
          },
        },
      });
      expect(tick.deadLettered).toBe(1);
      const [dead] = await db.select().from(backgroundJobs).where(eq(backgroundJobs.id, j1.jobId));
      expect(dead?.status).toBe('dead_letter');
      expect(dead?.lastErrorRedacted).toContain('[REDACTED]');
      expect(dead?.lastErrorRedacted).not.toContain('secret-token-value');

      // Ensure cancelled_stale works with explicit handler outcome
      const stale = await enqueueDurableJob(db, {
        idempotencyKey: 'stale_1',
        jobType: 'content.publish_scheduled',
        envMarker: 'test',
        payloadJson: {},
      });
      const [staleClaim] = await claimDueJobs(db, { workerId: 'w3', envMarker: 'test' });
      expect(staleClaim?.id).toBe(stale.jobId);
      const out = await processClaimedJob(db, staleClaim!, {
        'content.publish_scheduled': async () => ({
          status: 'cancelled_stale',
          reason: 'superseded',
        }),
      });
      expect(out).toBe('cancelled_stale');

      // Monotonic cache invalidation ignores older revisionVersion
      await db.insert(cacheInvalidationEvents).values([
        {
          id: 'cie_hi',
          eventId: 'evt_hi',
          contentItemId: null,
          revisionVersion: 5,
          tagsJson: ['cms:home'],
          pathsJson: [],
          urgency: 'immediate',
          status: 'applied',
        },
        {
          id: 'cie_lo',
          eventId: 'evt_lo',
          contentItemId: null,
          revisionVersion: 2,
          tagsJson: ['cms:home'],
          pathsJson: [],
          urgency: 'immediate',
          status: 'pending',
        },
      ]);
      // Create a dummy content item to test per-item monotonic skip
      const ci = 'ci_mono';
      await db.insert(schema.contentItems).values({
        id: ci,
        contentType: 'homepage',
        slug: 'home',
        classification: 'ordinary',
        status: 'draft',
      });
      await db.insert(cacheInvalidationEvents).values([
        {
          id: 'cie_m5',
          eventId: 'evt_m5',
          contentItemId: ci,
          revisionVersion: 5,
          tagsJson: ['cms:home'],
          pathsJson: [],
          urgency: 'immediate',
          status: 'applied',
        },
        {
          id: 'cie_m2',
          eventId: 'evt_m2',
          contentItemId: ci,
          revisionVersion: 2,
          tagsJson: ['cms:home'],
          pathsJson: [],
          urgency: 'immediate',
          status: 'pending',
        },
      ]);
      let called = false;
      const skipRes = await applyCacheInvalidationEvent(db, 'evt_m2', async () => {
        called = true;
      });
      expect(skipRes).toBe('skipped_stale');
      expect(called).toBe(false);

      // Durable HMAC replay nonce rejection
      const nowSec = Math.floor(Date.now() / 1000);
      await expect(
        consumeInternalReplayNonce(db, {
          scope: 'jobs_tick:test',
          nonce: 'unique_nonce_12345678',
          timestampSec: nowSec,
        }),
      ).resolves.toBeUndefined();
      await expect(
        consumeInternalReplayNonce(db, {
          scope: 'jobs_tick:test',
          nonce: 'unique_nonce_12345678',
          timestampSec: nowSec,
        }),
      ).rejects.toThrow(/Replayed/i);

      // Additive seed preserves custom role_permissions rows without wiping.
      await db
        .insert(schema.rolePermissions)
        .values({ roleKey: 'viewer', permissionKey: 'audit:events:read' })
        .onConflictDoNothing();
      await seedDatabase(db, { appEnv: 'test' });
      const customKept = await db
        .select()
        .from(schema.rolePermissions)
        .where(
          and(
            eq(schema.rolePermissions.roleKey, 'viewer'),
            eq(schema.rolePermissions.permissionKey, 'audit:events:read'),
          ),
        );
      expect(customKept).toHaveLength(1);

      // Stale worker finishing after lease reclaim must not overwrite active owner's state.
      const raceJob = await enqueueDurableJob(db, {
        idempotencyKey: 'lease_race_1',
        jobType: 'cache.invalidate_public',
        envMarker: 'test_race',
        payloadJson: {},
      });
      const [claimOne] = await claimDueJobs(db, {
        workerId: 'worker-old',
        envMarker: 'test_race',
      });
      expect(claimOne?.lockedBy).toBe('worker-old');
      await db
        .update(backgroundJobs)
        .set({ leaseExpiresAtUtc: new Date(Date.now() - 60_000) })
        .where(eq(backgroundJobs.id, raceJob.jobId));
      const [claimTwo] = await claimDueJobs(db, {
        workerId: 'worker-new',
        envMarker: 'test_race',
      });
      expect(claimTwo?.lockedBy).toBe('worker-new');
      const staleResult = await processClaimedJob(db, claimOne!, {
        'cache.invalidate_public': async () => ({ status: 'succeeded' }),
      });
      expect(staleResult).toBe('cancelled_stale');
      const [stillOwned] = await db
        .select()
        .from(backgroundJobs)
        .where(eq(backgroundJobs.id, raceJob.jobId));
      expect(stillOwned?.status).toBe('running');
      expect(stillOwned?.lockedBy).toBe('worker-new');
    } finally {
      await client.close();
    }
  });
});
