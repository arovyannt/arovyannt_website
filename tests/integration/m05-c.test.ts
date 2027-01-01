import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { asc, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  InMemoryMediaStorageAdapter,
  cancelContentSchedule,
  canonicalJson,
  createContentDraft,
  executeCacheInvalidationJob,
  executeScheduledPublicationJob,
  publishContentRevision,
  registerMediaAsset,
  requestContentApproval,
  rollbackContentToDraft,
  saveContentDraftRevision,
  scheduleContentPublication,
  sha256Hex,
  submitContentApprovalDecision,
  unpublishContent,
  verifyInternalRequestSignature,
  type ActorContext,
} from '@arovyannt/auth';
import {
  auditEvents,
  backgroundJobs,
  contentSchedules,
  emailAllowlist,
  seedDatabase,
  userRoles,
  users,
  type AppDb,
} from '@arovyannt/db';
import * as schema from '@arovyannt/db/schema';
import {
  getContentDetail,
  listContentInventory,
  listMediaInventory,
} from '../../apps/admin/src/lib/cms-queries';

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const DOC = (text: string) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

async function setupDb() {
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

  for (const u of [
    {
      id: 'u_cm1',
      email: 'cm1@test.arovyannt.invalid',
      role: 'content_manager' as const,
      name: 'CM One',
    },
    {
      id: 'u_cm2',
      email: 'cm2@test.arovyannt.invalid',
      role: 'content_manager' as const,
      name: 'CM Two',
    },
  ]) {
    await db.insert(users).values({ id: u.id, name: u.name, email: u.email, status: 'active' });
    await db
      .insert(emailAllowlist)
      .values({ id: `al_${u.id}`, email: u.email, roleKey: u.role, status: 'allowed' });
    await db.insert(userRoles).values({ userId: u.id, roleKey: u.role });
  }

  const cm1: ActorContext = {
    userId: 'u_cm1',
    email: 'cm1@test.arovyannt.invalid',
    role: 'content_manager',
  };
  const cm2: ActorContext = {
    userId: 'u_cm2',
    email: 'cm2@test.arovyannt.invalid',
    role: 'content_manager',
  };
  return { client, db, cm1, cm2 };
}

describe('M05 Batch C — Withdrawal schedule cancellation, CMS queries & audit linearity', () => {
  it('transactionally cancels pending schedules on emergency withdrawal, blocks racing execution, and preserves linear audit chain', async () => {
    const { client, db, cm1, cm2 } = await setupDb();
    try {
      const storage = new InMemoryMediaStorageAdapter();
      const media = await registerMediaAsset(db, cm1, storage, {
        bytes: PNG_BYTES,
        declaredMimeType: 'image/png',
        filename: 'cover.png',
        envPrefix: 'test',
        altText: 'Cover graphic',
        skipOptimization: true,
      });

      const draft = await createContentDraft(db, cm1, {
        contentType: 'insight',
        slug: 'withdrawal-race-test',
        bodyAst: DOC('Initial live body'),
        seoMeta: { title: 'Withdrawal Test' },
        mediaAssetIds: [{ mediaAssetId: media.id, refRole: 'cover' }],
      });

      const req1 = await requestContentApproval(db, cm1, {
        contentItemId: draft.contentItemId,
        revisionId: draft.revisionId,
      });
      await submitContentApprovalDecision(db, cm2, {
        requestId: req1.requestId,
        expectedPayloadHash: req1.boundPayloadHash,
        decision: 'approve',
      });
      await publishContentRevision(
        db,
        cm1,
        {
          contentItemId: draft.contentItemId,
          revisionId: draft.revisionId,
          expectedVersion: draft.version,
          approvalRequestId: req1.requestId,
        },
        { envMarker: 'test' },
      );

      // Prepare a future approved revision and schedule it while v1 is live
      const rev2 = await saveContentDraftRevision(db, cm1, {
        contentItemId: draft.contentItemId,
        expectedVersion: draft.version + 1,
        bodyAst: DOC('Scheduled v2 body'),
        changeSummary: 'Future update',
      });
      const req2 = await requestContentApproval(db, cm1, {
        contentItemId: draft.contentItemId,
        revisionId: rev2.revisionId,
      });
      await submitContentApprovalDecision(db, cm2, {
        requestId: req2.requestId,
        expectedPayloadHash: req2.boundPayloadHash,
        decision: 'approve',
      });
      const sched = await scheduleContentPublication(
        db,
        cm1,
        {
          contentItemId: draft.contentItemId,
          revisionId: rev2.revisionId,
          approvalRequestId: req2.requestId,
          scheduledForUtc: new Date(Date.now() + 3600_000).toISOString(),
          displayTimezone: 'Asia/Kolkata',
        },
        { envMarker: 'test' },
      );

      // Emergency withdrawal MUST cancel pending schedule & mark job cancelled_stale
      const unpub = await unpublishContent(
        db,
        cm1,
        {
          contentItemId: draft.contentItemId,
          expectedVersion: rev2.version,
          reason: 'Emergency withdrawal during pending schedule',
        },
        { envMarker: 'test' },
      );
      expect(unpub.cancelledScheduleCount).toBe(1);

      const [schedRow] = await db
        .select()
        .from(contentSchedules)
        .where(eq(contentSchedules.id, sched.scheduleId));
      expect(schedRow?.status).toBe('cancelled');
      const [jobRow] = await db
        .select()
        .from(backgroundJobs)
        .where(eq(backgroundJobs.id, sched.jobId));
      expect(jobRow?.status).toBe('cancelled_stale');

      // Racing execution of the old schedule job MUST NOT republish withdrawn content
      const raceExec = await executeScheduledPublicationJob(db, {
        id: sched.jobId,
        envMarker: 'test',
        scheduleVersion: sched.scheduleVersion,
        payloadJson: {
          scheduleId: sched.scheduleId,
          approvalRequestId: req2.requestId,
        },
      });
      expect(raceExec.status).toBe('cancelled_stale');

      // Rollback creates draft-only revision; explicit cancelContentSchedule works & blocks double-cancel
      await rollbackContentToDraft(db, cm1, {
        contentItemId: draft.contentItemId,
        expectedVersion: rev2.version + 1,
        sourceRevisionId: draft.revisionId,
        changeSummary: 'Draft restore',
      });
      const req3 = await requestContentApproval(db, cm1, {
        contentItemId: draft.contentItemId,
        revisionId: draft.revisionId,
      });
      await submitContentApprovalDecision(db, cm2, {
        requestId: req3.requestId,
        expectedPayloadHash: req3.boundPayloadHash,
        decision: 'approve',
      });
      const sched2 = await scheduleContentPublication(
        db,
        cm1,
        {
          contentItemId: draft.contentItemId,
          revisionId: draft.revisionId,
          approvalRequestId: req3.requestId,
          scheduledForUtc: new Date(Date.now() + 7200_000).toISOString(),
          displayTimezone: 'UTC',
        },
        { envMarker: 'test' },
      );
      await cancelContentSchedule(db, cm1, sched2.scheduleId, 'Manual cancel test');
      await expect(cancelContentSchedule(db, cm1, sched2.scheduleId)).rejects.toThrow(/pending/i);

      // Verify CMS & media query helpers (filtered/paginated + references)
      const inv = await listContentInventory(db, { q: 'withdrawal', status: 'unpublished' });
      expect(inv.total).toBe(1);
      expect(inv.items[0]?.title).toBe('Withdrawal Test');
      const detail = await getContentDetail(db, draft.contentItemId);
      expect(detail?.revisions.length).toBeGreaterThanOrEqual(3);
      expect(detail?.mediaRefs).toHaveLength(1);
      const medInv = await listMediaInventory(db, { mediaKind: 'image' });
      expect(medInv.items[0]?.references).toHaveLength(1);

      // Verify outbound HMAC-signed cache.invalidate_public job execution end-to-end
      const testSecret = 'r'.repeat(48);
      const [invJob] = await db
        .select()
        .from(backgroundJobs)
        .where(eq(backgroundJobs.jobType, 'cache.invalidate_public'))
        .limit(1);
      expect(invJob).toBeDefined();

      // 1. Non-2xx marks event failed & throws so durable queue retries with backoff
      await expect(
        executeCacheInvalidationJob(
          db,
          {
            id: invJob!.id,
            idempotencyKey: invJob!.idempotencyKey,
            jobType: 'cache.invalidate_public',
            envMarker: 'test',
            payloadJson: invJob!.payloadJson as Record<string, unknown>,
            attemptCount: 1,
            maxAttempts: 5,
            scheduleVersion: 1,
            lockedBy: 'test-worker',
          },
          {
            targetUrl: 'http://127.0.0.1:3100/api/internal/revalidate',
            secret: testSecret,
            appEnv: 'test',
            fetchImpl: async () => new Response('upstream error', { status: 502 }),
          },
        ),
      ).rejects.toThrow(/HTTP 502/);

      // 2. Valid 200 verifies exact HMAC headers, contentItemId & tags forwarding
      const verifiedBodies: Array<Record<string, unknown>> = [];
      const okOutcome = await executeCacheInvalidationJob(
        db,
        {
          id: invJob!.id,
          idempotencyKey: invJob!.idempotencyKey,
          jobType: 'cache.invalidate_public',
          envMarker: 'test',
          payloadJson: invJob!.payloadJson as Record<string, unknown>,
          attemptCount: 2,
          maxAttempts: 5,
          scheduleVersion: 1,
          lockedBy: 'test-worker',
        },
        {
          targetUrl: 'http://127.0.0.1:3100/api/internal/revalidate',
          secret: testSecret,
          appEnv: 'test',
          fetchImpl: async (_input, init) => {
            const rawBody = String(init?.body ?? '');
            const headers = init?.headers as Record<string, string>;
            verifyInternalRequestSignature({
              secret: testSecret,
              signature: headers['x-arovyannt-signature'],
              timestampHeader: headers['x-arovyannt-timestamp'],
              nonce: headers['x-arovyannt-nonce'],
              rawBody,
            });
            verifiedBodies.push(JSON.parse(rawBody) as Record<string, unknown>);
            return new Response(JSON.stringify({ status: 'revalidated' }), { status: 200 });
          },
        },
      );
      expect(okOutcome.status).toBe('succeeded');
      expect(verifiedBodies[0]?.contentItemId).toBe(draft.contentItemId);
      expect(Array.isArray(verifiedBodies[0]?.tags)).toBe(true);

      // 3. Generic transport header attached strictly alongside HMAC with redirect:'error',
      //    and transport secret is redacted if fetch throws an error containing it!
      const [invJob2] = await db
        .select()
        .from(backgroundJobs)
        .where(eq(backgroundJobs.jobType, 'cache.invalidate_public'))
        .orderBy(asc(backgroundJobs.createdAtUtc))
        .limit(2);
      const transportTarget = invJob2 ?? invJob!;
      const transportSecret = 'TRANSPORT_SECRET_CANARY_9876543210';
      await db
        .update(schema.cacheInvalidationEvents)
        .set({ status: 'pending' })
        .where(
          eq(
            schema.cacheInvalidationEvents.eventId,
            String((transportTarget.payloadJson as Record<string, unknown>).invalidationEventId),
          ),
        );
      let sawTransportHeader = false;
      let sawRedirectError = false;
      const tOutcome = await executeCacheInvalidationJob(
        db,
        {
          id: transportTarget.id,
          idempotencyKey: transportTarget.idempotencyKey,
          jobType: 'cache.invalidate_public',
          envMarker: 'test',
          payloadJson: transportTarget.payloadJson as Record<string, unknown>,
          attemptCount: 1,
          maxAttempts: 5,
          scheduleVersion: 1,
          lockedBy: 'test-worker',
        },
        {
          targetUrl: 'https://preview-target.example/api/internal/revalidate',
          secret: testSecret,
          appEnv: 'preview',
          transportHeaderName: 'X-Custom-Transport-Auth',
          transportHeaderValue: transportSecret,
          fetchImpl: async (_input, init) => {
            const headers = init?.headers as Record<string, string>;
            sawTransportHeader = headers['x-custom-transport-auth'] === transportSecret;
            sawRedirectError = init?.redirect === 'error';
            verifyInternalRequestSignature({
              secret: testSecret,
              signature: headers['x-arovyannt-signature'],
              timestampHeader: headers['x-arovyannt-timestamp'],
              nonce: headers['x-arovyannt-nonce'],
              rawBody: String(init?.body ?? ''),
            });
            return new Response(JSON.stringify({ status: 'revalidated' }), { status: 200 });
          },
        },
      );
      expect(tOutcome.status).toBe('succeeded');
      expect(sawTransportHeader).toBe(true);
      expect(sawRedirectError).toBe(true);

      // Network error echoing secret -> redacted before escaping
      await db
        .update(schema.cacheInvalidationEvents)
        .set({ status: 'pending' })
        .where(
          eq(
            schema.cacheInvalidationEvents.eventId,
            String((transportTarget.payloadJson as Record<string, unknown>).invalidationEventId),
          ),
        );
      try {
        await executeCacheInvalidationJob(
          db,
          {
            id: transportTarget.id,
            idempotencyKey: transportTarget.idempotencyKey,
            jobType: 'cache.invalidate_public',
            envMarker: 'test',
            payloadJson: transportTarget.payloadJson as Record<string, unknown>,
            attemptCount: 2,
            maxAttempts: 5,
            scheduleVersion: 1,
            lockedBy: 'test-worker',
          },
          {
            targetUrl: 'https://preview-target.example/api/internal/revalidate',
            secret: testSecret,
            appEnv: 'preview',
            transportHeaderName: 'X-Custom-Transport-Auth',
            transportHeaderValue: transportSecret,
            fetchImpl: async () => {
              throw new Error(`redirect blocked with header ${transportSecret}`);
            },
          },
        );
        expect.unreachable('Should have thrown redacted error');
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        expect(msg).not.toContain(transportSecret);
        expect(msg).toContain('[REDACTED]');
      }

      // Verify complete audit hash-chain linearity across the entire CMS workflow
      const rows = await db
        .select()
        .from(auditEvents)
        .orderBy(asc(auditEvents.occurredAtUtc), asc(auditEvents.id));
      expect(rows.length).toBeGreaterThan(5);
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i]!;
        if (i === 0) expect(r.previousEventHash).toBeNull();
        else expect(r.previousEventHash).toBe(rows[i - 1]!.eventHash);
        const recomputed = sha256Hex(
          canonicalJson({
            id: r.id,
            occurredAtUtc: r.occurredAtUtc.toISOString(),
            actorId: r.actorId,
            actorRole: r.actorRole,
            category: r.category,
            action: r.action,
            outcome: r.outcome,
            entityType: r.entityType ?? null,
            entityId: r.entityId ?? null,
            revision: r.revision ?? null,
            correlationId: r.correlationId,
            changedFields: r.changedFieldsJson ?? [],
            referenceHash: r.referenceHash ?? null,
            previousEventHash: r.previousEventHash ?? null,
          }),
        );
        expect(r.eventHash).toBe(recomputed);
      }
    } finally {
      await client.close();
    }
  });
});
