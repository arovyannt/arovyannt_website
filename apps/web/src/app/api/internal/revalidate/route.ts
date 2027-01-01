import { createHmac, timingSafeEqual } from 'node:crypto';
import { revalidateTag } from 'next/cache';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { INTERNAL_HMAC_MAX_SKEW_SECONDS } from '@arovyannt/contracts';

/**
 * Provider-independent HMAC-signed targeted cache invalidation endpoint (`apps/web`, D-42).
 * - Keeps `apps/web` free of `@arovyannt/auth` / `better-auth` / admin database credentials.
 * - Verifies `timestamp.nonce.rawBody` HMAC-SHA256 using `REVALIDATE_SECRET` (`>= 32` chars).
 * - Enforces ±5m skew, in-process nonce dedup (secondary to Admin's durable DB queue), and
 *   monotonic `revisionVersion` guard per `contentItemId` so stale events never regress cache.
 * - Uses Next.js 16.5.3 two-arg `revalidateTag(tag, { expire: 0 })` for withdrawals.
 */

const HEADER_TS = 'x-arovyannt-timestamp';
const HEADER_NONCE = 'x-arovyannt-nonce';
const HEADER_SIG = 'x-arovyannt-signature';

const RevalidateBodySchema = z
  .object({
    eventId: z.string().min(1).max(128),
    contentItemId: z.string().min(1).max(128).optional(),
    revisionVersion: z.number().int().min(0).default(0),
    tags: z
      .array(
        z
          .string()
          .min(1)
          .max(255)
          .regex(/^cms:[a-z0-9:_-]+$/, 'Invalid cache tag format.'),
      )
      .min(1)
      .max(25),
    expireZero: z.boolean().default(false),
  })
  .strict();

const globalState = globalThis as typeof globalThis & {
  __arovyanntRevalNonces?: Map<string, number>;
  __arovyanntRevalVersions?: Map<string, number>;
};

function safeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export async function POST(req: Request) {
  const headers = { 'Cache-Control': 'no-store' };
  const secret = process.env.REVALIDATE_SECRET;
  if (!secret || secret.length < 32) {
    return NextResponse.json(
      { error: { code: 'DEPENDENCY_UNAVAILABLE', message: 'Revalidate secret not configured.' } },
      { status: 503, headers },
    );
  }

  const tsHeader = req.headers.get(HEADER_TS);
  const nonce = req.headers.get(HEADER_NONCE)?.trim();
  const sig = req.headers.get(HEADER_SIG)?.trim().toLowerCase();
  const rawBody = await req.text();

  if (!tsHeader || !nonce || !sig || !/^\d{10,12}$/.test(tsHeader.trim())) {
    return NextResponse.json(
      { error: { code: 'UNAUTHORIZED', message: 'Missing or invalid internal auth headers.' } },
      { status: 401, headers },
    );
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const tsSec = Number(tsHeader.trim());
  if (!Number.isSafeInteger(tsSec) || Math.abs(nowSec - tsSec) > INTERNAL_HMAC_MAX_SKEW_SECONDS) {
    return NextResponse.json(
      { error: { code: 'UNAUTHORIZED', message: 'Timestamp outside permitted skew window.' } },
      { status: 401, headers },
    );
  }
  if (!/^[A-Za-z0-9._-]{16,128}$/.test(nonce)) {
    return NextResponse.json(
      { error: { code: 'UNAUTHORIZED', message: 'Invalid request nonce.' } },
      { status: 401, headers },
    );
  }

  const expected = createHmac('sha256', secret)
    .update(`${tsSec}.${nonce}.${rawBody}`, 'utf8')
    .digest('hex');
  if (!safeEqualHex(expected, sig)) {
    return NextResponse.json(
      { error: { code: 'UNAUTHORIZED', message: 'Invalid signature.' } },
      { status: 401, headers },
    );
  }

  if (!globalState.__arovyanntRevalNonces) globalState.__arovyanntRevalNonces = new Map();
  const nonces = globalState.__arovyanntRevalNonces;
  for (const [k, exp] of nonces.entries()) {
    if (exp < nowSec) nonces.delete(k);
  }
  if (nonces.has(nonce)) {
    return NextResponse.json(
      { error: { code: 'UNAUTHORIZED', message: 'Replayed nonce rejected.' } },
      { status: 401, headers },
    );
  }
  nonces.set(nonce, tsSec + INTERNAL_HMAC_MAX_SKEW_SECONDS * 2);

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawBody);
  } catch {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: 'Request body must be valid JSON.' } },
      { status: 400, headers },
    );
  }

  const parsed = RevalidateBodySchema.safeParse(parsedJson);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: {
          code: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message ?? 'Invalid revalidate payload.',
        },
      },
      { status: 400, headers },
    );
  }

  const { contentItemId, revisionVersion, tags, expireZero } = parsed.data;
  if (!globalState.__arovyanntRevalVersions) globalState.__arovyanntRevalVersions = new Map();
  const versions = globalState.__arovyanntRevalVersions;
  if (contentItemId) {
    const prev = versions.get(contentItemId) ?? -1;
    if (revisionVersion < prev) {
      return NextResponse.json(
        { status: 'skipped_stale', revalidatedTags: [] },
        { status: 200, headers },
      );
    }
    versions.set(contentItemId, revisionVersion);
  }

  for (const tag of tags) {
    if (expireZero) {
      revalidateTag(tag, { expire: 0 });
    } else {
      revalidateTag(tag, 'max');
    }
  }

  return NextResponse.json(
    { status: 'revalidated', expireZero, revalidatedTags: tags },
    { status: 200, headers },
  );
}
