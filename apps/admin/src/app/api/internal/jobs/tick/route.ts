import { NextResponse } from 'next/server';
import { InternalTickRequestSchema } from '@arovyannt/contracts';
import { getAdminRuntimeEnv, getDb, getServerEnv } from '@arovyannt/db';
import {
  INTERNAL_HEADER_NONCE,
  INTERNAL_HEADER_SIGNATURE,
  INTERNAL_HEADER_TIMESTAMP,
  consumeInternalReplayNonce,
  consumeRateLimit,
  executeCacheInvalidationJob,
  executeScheduledPublicationJob,
  runInternalJobTick,
  verifyInternalRequestSignature,
} from '@arovyannt/auth';
import { AppError, createLogger } from '@arovyannt/utils';

const log = createLogger('admin');

/**
 * Provider-independent HMAC-signed internal job tick endpoint (`16-S08`, `D-46`).
 * - Verifies HMAC-SHA256 signature over `timestamp.nonce.rawBody` using `INTERNAL_JOB_SECRET`.
 * - Rejects missing/weak secrets (`503`), skew `> ±5m` (`401`), invalid signature (`401`),
 *   replayed nonce (`401`), and excessive tick frequency (`429`).
 * - Fails closed against mismatched database environment markers via `getDb()`.
 */
export async function POST(req: Request) {
  try {
    const serverEnv = getServerEnv();
    const runtimeEnv = getAdminRuntimeEnv();
    const rawBody = await req.text();

    const verified = verifyInternalRequestSignature({
      secret: serverEnv.INTERNAL_JOB_SECRET,
      signature: req.headers.get(INTERNAL_HEADER_SIGNATURE),
      timestampHeader: req.headers.get(INTERNAL_HEADER_TIMESTAMP),
      nonce: req.headers.get(INTERNAL_HEADER_NONCE),
      rawBody,
    });

    const db = await getDb();

    const rl = await consumeRateLimit(
      db,
      `internal_tick:${runtimeEnv.expectedDbEnvMarker}`,
      60,
      60_000,
    );
    if (!rl.allowed) {
      return NextResponse.json(
        { error: { code: 'RATE_LIMITED', message: 'Internal tick rate limit exceeded.' } },
        { status: 429, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    await consumeInternalReplayNonce(db, {
      scope: `jobs_tick:${runtimeEnv.expectedDbEnvMarker}`,
      nonce: verified.nonce,
      timestampSec: verified.timestampSec,
    });

    let bodyJson: unknown = {};
    if (rawBody.trim().length > 0) {
      try {
        bodyJson = JSON.parse(rawBody);
      } catch {
        throw new AppError({
          code: 'VALIDATION_ERROR',
          message: 'Request body must be valid JSON.',
          statusCode: 400,
        });
      }
    }

    const parsed = InternalTickRequestSchema.safeParse(bodyJson);
    if (!parsed.success) {
      throw new AppError({
        code: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message ?? 'Invalid tick request payload.',
        statusCode: 400,
      });
    }

    const summary = await runInternalJobTick(db, {
      workerId: `admin-tick-${process.pid}`,
      envMarker: runtimeEnv.expectedDbEnvMarker,
      limit: parsed.data.limit,
      handlers: {
        'content.publish_scheduled': async (txDb, job) => executeScheduledPublicationJob(txDb, job),
        'cache.invalidate_public': async (txDb, job, signal) =>
          executeCacheInvalidationJob(txDb, job, {
            targetUrl: serverEnv.PUBLIC_WEB_REVALIDATE_URL,
            secret: serverEnv.REVALIDATE_SECRET,
            appEnv: runtimeEnv.appEnv,
            transportHeaderName: serverEnv.REVALIDATE_TRANSPORT_HEADER_NAME,
            transportHeaderValue: serverEnv.REVALIDATE_TRANSPORT_HEADER_VALUE,
            signal,
          }),
      },
    });

    return NextResponse.json(
      { status: 'ok', source: parsed.data.source, summary },
      { status: 200, headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (err) {
    if (err instanceof AppError) {
      return NextResponse.json(
        { error: { code: err.code, message: err.message } },
        { status: err.statusCode, headers: { 'Cache-Control': 'no-store' } },
      );
    }
    log.error('internal.jobs_tick_failed', {
      error: err instanceof Error ? err.message : 'unknown',
    });
    return NextResponse.json(
      { error: { code: 'INTERNAL_ERROR', message: 'Internal job tick failed.' } },
      { status: 500, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
