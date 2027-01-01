import 'server-only';
import { randomUUID } from 'node:crypto';
import { and, desc, eq, ne, sql } from 'drizzle-orm';
import type { JobType } from '@arovyannt/contracts';
import { backgroundJobs, cacheInvalidationEvents, jobAttempts, type AppDb } from '@arovyannt/db';
import { AppError, redactValue } from '@arovyannt/utils';
import {
  INTERNAL_HEADER_NONCE,
  INTERNAL_HEADER_SIGNATURE,
  INTERNAL_HEADER_TIMESTAMP,
  signInternalRequest,
} from './internal-hmac';

/**
 * Provider-independent durable PostgreSQL job queue & cache-invalidation processor.
 * - Atomic `FOR UPDATE SKIP LOCKED` claiming + expired lease recovery.
 * - Idempotency uniqueness, bounded exponential backoff, dead-letter transitions,
 *   per-attempt audit ledger, and environment-marker scoping.
 * - Monotonic `revision_version` guard prevents older invalidations from regressing fresh content.
 * Requirement refs: 04-S07, 16-S08 (D-33, D-42, D-46).
 */

export interface ClaimedJob {
  id: string;
  idempotencyKey: string;
  jobType: JobType;
  envMarker: string;
  payloadJson: Record<string, unknown>;
  attemptCount: number;
  maxAttempts: number;
  scheduleVersion: number;
  lockedBy: string;
}

export type JobHandlerOutcome =
  { status: 'succeeded' } | { status: 'cancelled_stale'; reason: string };

export type JobHandler = (
  db: AppDb,
  job: ClaimedJob,
  signal: AbortSignal,
) => Promise<JobHandlerOutcome | void>;

function redactErrorText(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  const redacted = redactValue(raw);
  return String(redacted).slice(0, 500);
}

export async function enqueueDurableJob(
  db: AppDb,
  input: {
    idempotencyKey: string;
    jobType: JobType;
    envMarker: string;
    payloadJson: Record<string, unknown>;
    runAfterUtc?: Date;
    maxAttempts?: number;
    scheduleVersion?: number;
  },
): Promise<{ jobId: string; deduplicated: boolean }> {
  const candidateId = `job_${randomUUID().replace(/-/g, '')}`;
  const inserted = await db
    .insert(backgroundJobs)
    .values({
      id: candidateId,
      idempotencyKey: input.idempotencyKey,
      jobType: input.jobType,
      envMarker: input.envMarker,
      payloadJson: input.payloadJson,
      runAfterUtc: input.runAfterUtc ?? new Date(),
      maxAttempts: Math.min(20, Math.max(1, input.maxAttempts ?? 5)),
      scheduleVersion: Math.max(1, input.scheduleVersion ?? 1),
      status: 'queued',
    })
    .onConflictDoNothing({ target: backgroundJobs.idempotencyKey })
    .returning({ id: backgroundJobs.id });

  if (inserted[0]) {
    return { jobId: inserted[0].id, deduplicated: false };
  }

  const [existing] = await db
    .select({ id: backgroundJobs.id })
    .from(backgroundJobs)
    .where(eq(backgroundJobs.idempotencyKey, input.idempotencyKey))
    .limit(1);

  return { jobId: existing?.id ?? candidateId, deduplicated: true };
}

/**
 * Atomically claims due queued jobs OR expired running leases strictly matching `envMarker`
 * using PostgreSQL `FOR UPDATE SKIP LOCKED` to avoid duplicate concurrent worker execution.
 */
export async function claimDueJobs(
  db: AppDb,
  options: {
    workerId: string;
    envMarker: string;
    limit?: number;
    leaseSeconds?: number;
    now?: Date;
  },
): Promise<ClaimedJob[]> {
  const limit = Math.min(25, Math.max(1, options.limit ?? 10));
  const leaseSec = Math.min(600, Math.max(15, options.leaseSeconds ?? 120));
  const now = options.now ?? new Date();
  const leaseExpiresAt = new Date(now.getTime() + leaseSec * 1000);

  return db.transaction(async (tx) => {
    const res = await tx.execute(sql`
      WITH claimable AS (
        SELECT id
        FROM public.background_jobs
        WHERE env_marker = ${options.envMarker}
          AND (
            (status = 'queued' AND run_after_utc <= ${now})
            OR (status = 'running' AND lease_expires_at_utc IS NOT NULL AND lease_expires_at_utc <= ${now})
          )
        ORDER BY run_after_utc ASC, created_at_utc ASC
        LIMIT ${limit}
        FOR UPDATE SKIP LOCKED
      )
      UPDATE public.background_jobs j
      SET status = 'running',
          locked_at_utc = ${now},
          lease_expires_at_utc = ${leaseExpiresAt},
          locked_by = ${options.workerId},
          attempt_count = j.attempt_count + 1,
          updated_at_utc = ${now}
      FROM claimable c
      WHERE j.id = c.id
      RETURNING
        j.id,
        j.idempotency_key,
        j.job_type,
        j.env_marker,
        j.payload_json,
        j.attempt_count,
        j.max_attempts,
        j.schedule_version,
        j.locked_by
    `);

    const rows = (res as { rows?: Array<Record<string, unknown>> }).rows ?? [];
    return rows.map((r) => ({
      id: String(r.id),
      idempotencyKey: String(r.idempotency_key),
      jobType: String(r.job_type) as JobType,
      envMarker: String(r.env_marker),
      payloadJson: (r.payload_json ?? {}) as Record<string, unknown>,
      attemptCount: Number(r.attempt_count),
      maxAttempts: Number(r.max_attempts),
      scheduleVersion: Number(r.schedule_version),
      lockedBy: String(r.locked_by ?? options.workerId),
    }));
  });
}

function computeBackoffMs(attemptCount: number): number {
  const base = 30_000; // 30s
  const cap = 30 * 60_000; // 30m
  return Math.min(cap, base * Math.pow(2, Math.max(0, attemptCount - 1)));
}

export async function processClaimedJob(
  db: AppDb,
  job: ClaimedJob,
  handlers: Partial<Record<JobType, JobHandler>>,
  options: { timeoutMs?: number; now?: Date } = {},
): Promise<'succeeded' | 'failed' | 'dead_letter' | 'cancelled_stale'> {
  const startedAt = options.now ?? new Date();
  const timeoutMs = Math.min(60_000, Math.max(500, options.timeoutMs ?? 20_000));
  const handler = handlers[job.jobType];

  const ownedLeaseWhere = and(
    eq(backgroundJobs.id, job.id),
    eq(backgroundJobs.status, 'running'),
    eq(backgroundJobs.attemptCount, job.attemptCount),
    eq(backgroundJobs.lockedBy, job.lockedBy),
  );

  if (!handler) {
    const finishedAt = new Date();
    const errText = `No registered handler for job_type "${job.jobType}".`;
    await db.transaction(async (tx) => {
      const updated = await tx
        .update(backgroundJobs)
        .set({
          status: 'dead_letter',
          lastErrorRedacted: errText,
          lockedAtUtc: null,
          leaseExpiresAtUtc: null,
          lockedBy: null,
          updatedAtUtc: finishedAt,
        })
        .where(ownedLeaseWhere)
        .returning({ id: backgroundJobs.id });
      if (updated.length === 0) return;
      await tx.insert(jobAttempts).values({
        id: `ja_${randomUUID().replace(/-/g, '')}`,
        jobId: job.id,
        attemptNumber: job.attemptCount,
        startedAtUtc: startedAt,
        finishedAtUtc: finishedAt,
        durationMs: Math.max(0, finishedAt.getTime() - startedAt.getTime()),
        outcome: 'failed',
        errorSummaryRedacted: errText,
      });
    });
    return 'dead_letter';
  }

  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new Error('Job execution timed out.')),
    timeoutMs,
  );

  try {
    const result = await handler(db, job, controller.signal);
    const finishedAt = new Date();
    const outcome = result?.status === 'cancelled_stale' ? 'cancelled_stale' : 'succeeded';
    const note = result?.status === 'cancelled_stale' ? result.reason.slice(0, 500) : null;

    const committed = await db.transaction(async (tx) => {
      const updated = await tx
        .update(backgroundJobs)
        .set({
          status: outcome,
          lastErrorRedacted: note,
          lockedAtUtc: null,
          leaseExpiresAtUtc: null,
          lockedBy: null,
          updatedAtUtc: finishedAt,
        })
        .where(ownedLeaseWhere)
        .returning({ id: backgroundJobs.id });
      if (updated.length === 0) return false;
      await tx.insert(jobAttempts).values({
        id: `ja_${randomUUID().replace(/-/g, '')}`,
        jobId: job.id,
        attemptNumber: job.attemptCount,
        startedAtUtc: startedAt,
        finishedAtUtc: finishedAt,
        durationMs: Math.max(0, finishedAt.getTime() - startedAt.getTime()),
        outcome,
        errorSummaryRedacted: note,
      });
      return true;
    });

    return committed ? outcome : 'cancelled_stale';
  } catch (err) {
    const finishedAt = new Date();
    const errText = redactErrorText(err);
    const isTimeout = controller.signal.aborted;
    const exhausted = job.attemptCount >= job.maxAttempts;
    const nextStatus = exhausted ? 'dead_letter' : 'queued';
    const nextRunAfter = exhausted
      ? startedAt
      : new Date(finishedAt.getTime() + computeBackoffMs(job.attemptCount));

    const committed = await db.transaction(async (tx) => {
      const updated = await tx
        .update(backgroundJobs)
        .set({
          status: nextStatus,
          runAfterUtc: nextRunAfter,
          lastErrorRedacted: errText,
          lockedAtUtc: null,
          leaseExpiresAtUtc: null,
          lockedBy: null,
          updatedAtUtc: finishedAt,
        })
        .where(ownedLeaseWhere)
        .returning({ id: backgroundJobs.id });
      if (updated.length === 0) return false;
      await tx.insert(jobAttempts).values({
        id: `ja_${randomUUID().replace(/-/g, '')}`,
        jobId: job.id,
        attemptNumber: job.attemptCount,
        startedAtUtc: startedAt,
        finishedAtUtc: finishedAt,
        durationMs: Math.max(0, finishedAt.getTime() - startedAt.getTime()),
        outcome: isTimeout ? 'timed_out' : 'failed',
        errorSummaryRedacted: errText,
      });
      return true;
    });

    if (!committed) return 'cancelled_stale';
    return exhausted ? 'dead_letter' : 'failed';
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Applies a queued `cache_invalidation_events` entry with monotonic `revision_version` guard.
 * Older/replayed revision events are marked `applied` without invoking the downstream callback
 * so fresh public content can never regress to stale versions (`D-42`).
 */
export async function applyCacheInvalidationEvent(
  db: AppDb,
  eventId: string,
  dispatchRevalidate: (payload: {
    eventId: string;
    contentItemId?: string;
    tags: string[];
    paths: string[];
    expireZero: boolean;
    revisionVersion: number;
  }) => Promise<void>,
  expireZero = false,
): Promise<'applied' | 'skipped_stale' | 'not_found'> {
  const [evt] = await db
    .select()
    .from(cacheInvalidationEvents)
    .where(eq(cacheInvalidationEvents.eventId, eventId))
    .limit(1);

  if (!evt) return 'not_found';
  if (evt.status === 'applied') return 'skipped_stale';

  if (evt.contentItemId) {
    const [latestApplied] = await db
      .select({ revisionVersion: cacheInvalidationEvents.revisionVersion })
      .from(cacheInvalidationEvents)
      .where(
        and(
          eq(cacheInvalidationEvents.contentItemId, evt.contentItemId),
          eq(cacheInvalidationEvents.status, 'applied'),
          ne(cacheInvalidationEvents.eventId, evt.eventId),
        ),
      )
      .orderBy(desc(cacheInvalidationEvents.revisionVersion))
      .limit(1);

    if (latestApplied && evt.revisionVersion < latestApplied.revisionVersion) {
      await db
        .update(cacheInvalidationEvents)
        .set({ status: 'applied', appliedAtUtc: new Date() })
        .where(
          and(
            eq(cacheInvalidationEvents.id, evt.id),
            ne(cacheInvalidationEvents.status, 'applied'),
          ),
        );
      return 'skipped_stale';
    }
  }

  try {
    await dispatchRevalidate({
      eventId: evt.eventId,
      contentItemId: evt.contentItemId ?? undefined,
      tags: evt.tagsJson,
      paths: evt.pathsJson,
      expireZero: expireZero || evt.urgency === 'immediate',
      revisionVersion: evt.revisionVersion,
    });
    await db
      .update(cacheInvalidationEvents)
      .set({
        status: 'applied',
        attemptCount: evt.attemptCount + 1,
        appliedAtUtc: new Date(),
        lastErrorRedacted: null,
      })
      .where(
        and(eq(cacheInvalidationEvents.id, evt.id), ne(cacheInvalidationEvents.status, 'applied')),
      );
    return 'applied';
  } catch (err) {
    await db
      .update(cacheInvalidationEvents)
      .set({
        status: 'failed',
        attemptCount: evt.attemptCount + 1,
        lastErrorRedacted: redactErrorText(err),
      })
      .where(eq(cacheInvalidationEvents.id, evt.id));
    throw err;
  }
}

/**
 * Validates the outbound Public Web revalidation endpoint URL to block SSRF,
 * embedded credentials, and plaintext HTTP outside local dev/test hosts (`D-33`, `D-42`).
 */
export function validateRevalidateTargetUrl(rawUrl: string | undefined, appEnv: string): URL {
  if (!rawUrl || !rawUrl.trim()) {
    throw new AppError({
      code: 'DEPENDENCY_UNAVAILABLE',
      message: 'PUBLIC_WEB_REVALIDATE_URL is not configured.',
      statusCode: 503,
    });
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new AppError({
      code: 'DEPENDENCY_UNAVAILABLE',
      message: 'PUBLIC_WEB_REVALIDATE_URL is not a valid URL.',
      statusCode: 503,
    });
  }
  if (parsed.username || parsed.password) {
    throw new AppError({
      code: 'DEPENDENCY_UNAVAILABLE',
      message: 'PUBLIC_WEB_REVALIDATE_URL must not embed credentials.',
      statusCode: 503,
    });
  }
  const isLocalHost = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  const allowHttp = (appEnv === 'development' || appEnv === 'test') && isLocalHost;
  if (parsed.protocol !== 'https:' && !(allowHttp && parsed.protocol === 'http:')) {
    throw new AppError({
      code: 'DEPENDENCY_UNAVAILABLE',
      message: 'PUBLIC_WEB_REVALIDATE_URL must use HTTPS outside local development/test.',
      statusCode: 503,
    });
  }
  return parsed;
}

const RESERVED_TRANSPORT_HEADER_NAMES = new Set([
  'host',
  'content-type',
  'content-length',
  'content-encoding',
  'content-language',
  'transfer-encoding',
  'connection',
  'keep-alive',
  'upgrade',
  'te',
  'trailer',
  'proxy-connection',
  'proxy-authenticate',
  'origin',
  'referer',
  'cookie',
  'set-cookie',
  'user-agent',
  'accept',
  'accept-encoding',
  'accept-language',
  'forwarded',
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-proto',
  'x-real-ip',
  'x-http-method-override',
  'x-method-override',
  'x-original-url',
  'x-rewrite-url',
  'cache-control',
  'pragma',
  'if-match',
  'if-none-match',
  'if-modified-since',
  'range',
  'location',
  INTERNAL_HEADER_TIMESTAMP,
  INTERNAL_HEADER_NONCE,
  INTERNAL_HEADER_SIGNATURE,
]);

const RFC7230_HEADER_NAME_RE = /^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,64}$/;
const PRINTABLE_HEADER_VALUE_RE = /^[\x21-\x7E ]+$/;

/**
 * Validates optional generic server-side transport authentication header (`D-33`, Option A).
 * - Both absent/empty -> `null` (HMAC-only behavior).
 * - Only one configured -> fails closed (`503`).
 * - Rejects reserved, routing, hop-by-hop, and `x-arovyannt-*` HMAC header overrides.
 * - Never prints or echoes the configured header value.
 */
export function validateRevalidateTransportHeader(
  rawName: string | undefined,
  rawValue: string | undefined,
): { name: string; value: string } | null {
  if ((rawName && /[\r\n\0]/.test(rawName)) || (rawValue && /[\r\n\0]/.test(rawValue))) {
    throw new AppError({
      code: 'DEPENDENCY_UNAVAILABLE',
      message: 'Revalidate transport authentication header contains invalid control characters.',
      statusCode: 503,
    });
  }
  const name = rawName?.trim() ?? '';
  const value = rawValue?.trim() ?? '';
  if (!name && !value) return null;
  if (!name || !value) {
    throw new AppError({
      code: 'DEPENDENCY_UNAVAILABLE',
      message:
        'REVALIDATE_TRANSPORT_HEADER_NAME and REVALIDATE_TRANSPORT_HEADER_VALUE must both be set when using transport authentication.',
      statusCode: 503,
    });
  }
  if (!RFC7230_HEADER_NAME_RE.test(name)) {
    throw new AppError({
      code: 'DEPENDENCY_UNAVAILABLE',
      message: 'REVALIDATE_TRANSPORT_HEADER_NAME contains invalid HTTP header characters.',
      statusCode: 503,
    });
  }
  const normalizedName = name.toLowerCase();
  if (
    RESERVED_TRANSPORT_HEADER_NAMES.has(normalizedName) ||
    normalizedName.startsWith('x-arovyannt-')
  ) {
    throw new AppError({
      code: 'DEPENDENCY_UNAVAILABLE',
      message:
        'REVALIDATE_TRANSPORT_HEADER_NAME cannot override reserved, routing, or HMAC headers.',
      statusCode: 503,
    });
  }
  if (value.length < 16 || value.length > 512 || !PRINTABLE_HEADER_VALUE_RE.test(value)) {
    throw new AppError({
      code: 'DEPENDENCY_UNAVAILABLE',
      message:
        'REVALIDATE_TRANSPORT_HEADER_VALUE is invalid or outside allowed length (16–512 ASCII chars).',
      statusCode: 503,
    });
  }
  return { name: normalizedName, value };
}

/**
 * Durable `cache.invalidate_public` job handler (`D-33`, `D-42`, `04-S07`).
 * Signs `{ eventId, contentItemId, revisionVersion, tags, expireZero }` with HMAC-SHA256
 * using `REVALIDATE_SECRET` and dispatches via standard `fetch` (zero proprietary SDKs).
 */
export async function executeCacheInvalidationJob(
  db: AppDb,
  job: ClaimedJob,
  options: {
    targetUrl: string | undefined;
    secret: string | undefined;
    appEnv: string;
    transportHeaderName?: string;
    transportHeaderValue?: string;
    signal?: AbortSignal;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
  },
): Promise<JobHandlerOutcome> {
  const invalidationEventId =
    typeof job.payloadJson.invalidationEventId === 'string'
      ? job.payloadJson.invalidationEventId.trim()
      : '';
  if (!invalidationEventId) {
    return { status: 'cancelled_stale', reason: 'Missing invalidationEventId in job payload.' };
  }
  const expireZero = Boolean(job.payloadJson.expireZero);
  const target = validateRevalidateTargetUrl(options.targetUrl, options.appEnv);
  const transportHeader = validateRevalidateTransportHeader(
    options.transportHeaderName,
    options.transportHeaderValue,
  );
  if (!options.secret || options.secret.length < 32) {
    throw new AppError({
      code: 'DEPENDENCY_UNAVAILABLE',
      message: 'REVALIDATE_SECRET is not configured or below minimum length (32 chars).',
      statusCode: 503,
    });
  }
  const secret = options.secret;
  const doFetch = options.fetchImpl ?? fetch;
  const timeoutMs = Math.min(15_000, Math.max(1_000, options.timeoutMs ?? 8_000));

  const outcome = await applyCacheInvalidationEvent(
    db,
    invalidationEventId,
    async (payload) => {
      const rawBody = JSON.stringify({
        eventId: payload.eventId,
        ...(payload.contentItemId ? { contentItemId: payload.contentItemId } : {}),
        revisionVersion: payload.revisionVersion,
        tags: payload.tags,
        expireZero: payload.expireZero,
      });
      const timestampSec = Math.floor(Date.now() / 1000);
      const nonce = randomUUID().replace(/-/g, '');
      const signature = signInternalRequest({ secret, timestampSec, nonce, rawBody });

      const timeoutSignal = AbortSignal.timeout(timeoutMs);
      const combinedSignal = options.signal
        ? AbortSignal.any([options.signal, timeoutSignal])
        : timeoutSignal;

      const requestHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        [INTERNAL_HEADER_TIMESTAMP]: String(timestampSec),
        [INTERNAL_HEADER_NONCE]: nonce,
        [INTERNAL_HEADER_SIGNATURE]: signature,
      };
      // Attach optional generic transport auth strictly to the exact validated destination URL.
      if (transportHeader) {
        requestHeaders[transportHeader.name] = transportHeader.value;
      }

      let res: Response;
      try {
        res = await doFetch(target.toString(), {
          method: 'POST',
          headers: requestHeaders,
          body: rawBody,
          redirect: 'error',
          signal: combinedSignal,
        });
      } catch (err) {
        const rawMsg = err instanceof Error ? err.message : 'network error';
        const safeMsg = transportHeader
          ? rawMsg.split(transportHeader.value).join('[REDACTED]')
          : rawMsg;
        throw new AppError({
          code: 'DEPENDENCY_UNAVAILABLE',
          message: `Public Web revalidate transport failed: ${safeMsg.slice(0, 180)}`,
          statusCode: 502,
        });
      }

      if (!res.ok) {
        throw new AppError({
          code: 'DEPENDENCY_UNAVAILABLE',
          message: `Public Web revalidate returned HTTP ${res.status}.`,
          statusCode: 502,
        });
      }
    },
    expireZero,
  );

  if (outcome === 'not_found') {
    return { status: 'cancelled_stale', reason: 'Cache invalidation event not found.' };
  }
  if (outcome === 'skipped_stale') {
    return { status: 'cancelled_stale', reason: 'Skipped stale or already-applied event.' };
  }
  return { status: 'succeeded' };
}

export interface JobTickSummary {
  claimed: number;
  succeeded: number;
  failed: number;
  deadLettered: number;
  cancelledStale: number;
}

export async function runInternalJobTick(
  db: AppDb,
  options: {
    workerId: string;
    envMarker: string;
    limit?: number;
    leaseSeconds?: number;
    handlers: Partial<Record<JobType, JobHandler>>;
    now?: Date;
  },
): Promise<JobTickSummary> {
  const claimed = await claimDueJobs(db, {
    workerId: options.workerId,
    envMarker: options.envMarker,
    limit: options.limit,
    leaseSeconds: options.leaseSeconds,
    now: options.now,
  });

  const summary: JobTickSummary = {
    claimed: claimed.length,
    succeeded: 0,
    failed: 0,
    deadLettered: 0,
    cancelledStale: 0,
  };

  for (const job of claimed) {
    const outcome = await processClaimedJob(db, job, options.handlers, { now: options.now });
    if (outcome === 'succeeded') summary.succeeded += 1;
    else if (outcome === 'failed') summary.failed += 1;
    else if (outcome === 'dead_letter') summary.deadLettered += 1;
    else summary.cancelledStale += 1;
  }

  return summary;
}
