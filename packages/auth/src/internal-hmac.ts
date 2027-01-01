import 'server-only';
import { createHmac } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { INTERNAL_HMAC_MAX_SKEW_SECONDS } from '@arovyannt/contracts';
import { rateLimitBuckets, type AppDb } from '@arovyannt/db';
import { AppError } from '@arovyannt/utils';
import { sha256Hex, timingSafeEqualStrings } from './crypto';

/**
 * Provider-independent HMAC-SHA256 signing, verification & durable nonce replay guard
 * for internal cross-app endpoints (`/api/internal/jobs/tick`, `/api/internal/revalidate`).
 * Requirement refs: 04-S07, 16-S08 (D-33, D-42, D-46).
 */

export const INTERNAL_HEADER_TIMESTAMP = 'x-arovyannt-timestamp';
export const INTERNAL_HEADER_NONCE = 'x-arovyannt-nonce';
export const INTERNAL_HEADER_SIGNATURE = 'x-arovyannt-signature';

function assertStrongSecret(secret: string | undefined): string {
  if (!secret || secret.length < 32) {
    throw new AppError({
      code: 'DEPENDENCY_UNAVAILABLE',
      message: 'Internal endpoint secret is not configured or below minimum length (32 chars).',
      statusCode: 503,
    });
  }
  return secret;
}

export function signInternalRequest(input: {
  secret: string;
  timestampSec: number;
  nonce: string;
  rawBody: string;
}): string {
  const secret = assertStrongSecret(input.secret);
  const canonical = `${input.timestampSec}.${input.nonce}.${input.rawBody}`;
  return createHmac('sha256', secret).update(canonical, 'utf8').digest('hex');
}

export function verifyInternalRequestSignature(input: {
  secret: string | undefined;
  signature: string | null | undefined;
  timestampHeader: string | null | undefined;
  nonce: string | null | undefined;
  rawBody: string;
  maxSkewSeconds?: number;
  nowSec?: number;
}): { timestampSec: number; nonce: string } {
  const secret = assertStrongSecret(input.secret);
  const maxSkew = input.maxSkewSeconds ?? INTERNAL_HMAC_MAX_SKEW_SECONDS;
  const nowSec = input.nowSec ?? Math.floor(Date.now() / 1000);

  if (!input.signature || !input.timestampHeader || !input.nonce) {
    throw new AppError({
      code: 'UNAUTHORIZED',
      message: 'Missing required internal authentication headers.',
      statusCode: 401,
    });
  }

  if (!/^\d{10,12}$/.test(input.timestampHeader.trim())) {
    throw new AppError({
      code: 'UNAUTHORIZED',
      message: 'Invalid internal request timestamp.',
      statusCode: 401,
    });
  }

  const timestampSec = Number(input.timestampHeader.trim());
  if (!Number.isSafeInteger(timestampSec) || Math.abs(nowSec - timestampSec) > maxSkew) {
    throw new AppError({
      code: 'UNAUTHORIZED',
      message: 'Internal request timestamp is outside the permitted window.',
      statusCode: 401,
    });
  }

  const nonce = input.nonce.trim();
  if (!/^[A-Za-z0-9._-]{16,128}$/.test(nonce)) {
    throw new AppError({
      code: 'UNAUTHORIZED',
      message: 'Invalid internal request nonce.',
      statusCode: 401,
    });
  }

  const expected = signInternalRequest({
    secret,
    timestampSec,
    nonce,
    rawBody: input.rawBody,
  });

  if (!timingSafeEqualStrings(expected, input.signature.trim().toLowerCase())) {
    throw new AppError({
      code: 'UNAUTHORIZED',
      message: 'Invalid internal request signature.',
      statusCode: 401,
    });
  }

  return { timestampSec, nonce };
}

/**
 * Durable cross-instance replay guard reusing `rate_limit_buckets` (zero schema expansion).
 * Atomically rejects duplicate nonces within the HMAC skew window.
 */
export async function consumeInternalReplayNonce(
  db: AppDb,
  input: {
    scope: string;
    nonce: string;
    timestampSec: number;
    ttlSeconds?: number;
  },
): Promise<void> {
  const ttlSec = input.ttlSeconds ?? INTERNAL_HMAC_MAX_SKEW_SECONDS * 2;
  const nonceKey = `hmac_nonce:${input.scope}:${sha256Hex(input.nonce)}`;
  const now = new Date();
  const expiresAt = new Date((input.timestampSec + ttlSec) * 1000);

  // Clean up any expired nonce row reusing the same key first.
  await db.execute(
    sql`DELETE FROM rate_limit_buckets WHERE key = ${nonceKey} AND window_ends_at < ${now}`,
  );

  const inserted = await db
    .insert(rateLimitBuckets)
    .values({
      key: nonceKey,
      count: 1,
      windowEndsAt: expiresAt,
      updatedAt: now,
    })
    .onConflictDoNothing({ target: rateLimitBuckets.key })
    .returning({ key: rateLimitBuckets.key });

  if (inserted.length === 0) {
    throw new AppError({
      code: 'UNAUTHORIZED',
      message: 'Replayed internal request nonce rejected.',
      statusCode: 401,
    });
  }
}
