import 'server-only';
import { createHash, randomUUID } from 'node:crypto';
import { and, eq, ne, sql } from 'drizzle-orm';
import {
  MEDIA_ABANDONED_UPLOAD_HOURS,
  MEDIA_IMAGE_MAX_BYTES,
  MEDIA_PDF_MAX_BYTES,
  MEDIA_PRESIGN_EXPIRES_SECONDS,
  type MediaMimeType,
} from '@arovyannt/contracts';
import { contentMediaRefs, mediaAssets, mediaObjects, type AppDb } from '@arovyannt/db';
import { AppError } from '@arovyannt/utils';
import { recordAuditEvent } from './audit';
import { optimizeMediaBytes, type OptimizedMediaResult } from './media-optimize';
import { getUserRoles, requirePermission, type ActorContext } from './rbac';

/**
 * Provider-independent S3-compatible media service (D-33, D-41, M05 Batch C).
 * - Revised limits: Images <= 5 MB source, PDFs <= 10 MB source.
 * - Rejects arbitrary SVGs, HTML/JS polyglots, executables, and video via magic-byte sniffing.
 * - Runs Sharp decoding/EXIF stripping/WebP/PNG optimization (PDFs validated passthrough).
 * - Deduplicates identical canonical outputs per environment via `media_objects`
 *   with `pg_advisory_xact_lock` and zero cross-user existence disclosure.
 * - Supports two-phase short-lived presigned staging uploads to bypass Vercel's 4.5 MB cap.
 */

export type MediaEnvPrefix = 'development' | 'preview' | 'staging' | 'production' | 'test';

export interface MediaSignatureMatch {
  mediaKind: 'image' | 'pdf';
  mimeType: MediaMimeType;
  extension: 'png' | 'jpg' | 'webp' | 'avif' | 'pdf';
}

export interface MediaStorageObject {
  bytes: Uint8Array;
  contentType: MediaMimeType;
  sha256: string;
  byteSize: number;
}

export interface MediaStorageAdapter {
  readonly driverName: string;
  putObject(input: {
    objectKey: string;
    bytes: Uint8Array;
    contentType: MediaMimeType;
    cacheControl: string;
    contentDisposition?: string;
  }): Promise<{ etag: string }>;
  getObject(objectKey: string, options?: { ifMatch?: string }): Promise<MediaStorageObject | null>;
  deleteObject(objectKey: string): Promise<void>;
  headObject(objectKey: string): Promise<{ exists: boolean; byteSize?: number; etag?: string }>;
}

export interface PresigningMediaStorageAdapter extends MediaStorageAdapter {
  createPresignedUploadUrl(input: {
    objectKey: string;
    contentType: MediaMimeType;
    contentLength: number;
    expiresInSeconds: number;
  }): Promise<{ uploadUrl: string; requiredHeaders: Record<string, string> }>;
}

/** In-memory test/local adapter ONLY (never used when `MEDIA_STORAGE_DRIVER=r2` or `s3`). */
export class InMemoryMediaStorageAdapter implements MediaStorageAdapter {
  public readonly driverName = 'memory';
  private readonly store = new Map<string, MediaStorageObject>();

  async putObject(input: {
    objectKey: string;
    bytes: Uint8Array;
    contentType: MediaMimeType;
    cacheControl: string;
    contentDisposition?: string;
  }): Promise<{ etag: string }> {
    const copy = new Uint8Array(input.bytes);
    const sha256 = createHash('sha256').update(copy).digest('hex');
    this.store.set(input.objectKey, {
      bytes: copy,
      contentType: input.contentType,
      sha256,
      byteSize: copy.byteLength,
    });
    return { etag: sha256.slice(0, 32) };
  }

  async getObject(
    objectKey: string,
    options?: { ifMatch?: string },
  ): Promise<MediaStorageObject | null> {
    const item = this.store.get(objectKey);
    if (!item) return null;
    if (options?.ifMatch && item.sha256.slice(0, 32) !== options.ifMatch.replace(/"/g, '')) {
      throw new AppError({
        code: 'CONFLICT',
        message: 'Staged object changed during verification. Please re-upload.',
        statusCode: 409,
      });
    }
    return { ...item, bytes: new Uint8Array(item.bytes) };
  }

  async deleteObject(objectKey: string): Promise<void> {
    this.store.delete(objectKey);
  }

  async headObject(
    objectKey: string,
  ): Promise<{ exists: boolean; byteSize?: number; etag?: string }> {
    const item = this.store.get(objectKey);
    return item
      ? { exists: true, byteSize: item.byteSize, etag: item.sha256.slice(0, 32) }
      : { exists: false };
  }
}

function startsWithBytes(bytes: Uint8Array, prefix: readonly number[]): boolean {
  if (bytes.byteLength < prefix.length) return false;
  for (let i = 0; i < prefix.length; i++) {
    if (bytes[i] !== prefix[i]) return false;
  }
  return true;
}

function asciiSlice(bytes: Uint8Array, start: number, end: number): string {
  return Buffer.from(bytes.subarray(start, Math.min(end, bytes.byteLength))).toString('ascii');
}

/**
 * Inspects file magic bytes to detect authorized raster image and PDF formats.
 * Explicitly rejects SVG/XML, HTML, scripts, executables, and video containers.
 */
export function sniffMediaSignature(bytes: Uint8Array): MediaSignatureMatch | null {
  if (bytes.byteLength < 8) return null;

  const headText = asciiSlice(bytes, 0, 256).trimStart().toLowerCase();
  if (
    headText.startsWith('<svg') ||
    headText.startsWith('<?xml') ||
    headText.startsWith('<!doctype html') ||
    headText.startsWith('<html') ||
    headText.startsWith('<script')
  ) {
    return null;
  }

  if (startsWithBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { mediaKind: 'image', mimeType: 'image/png', extension: 'png' };
  }
  if (startsWithBytes(bytes, [0xff, 0xd8, 0xff])) {
    return { mediaKind: 'image', mimeType: 'image/jpeg', extension: 'jpg' };
  }
  if (
    bytes.byteLength >= 12 &&
    asciiSlice(bytes, 0, 4) === 'RIFF' &&
    asciiSlice(bytes, 8, 12) === 'WEBP'
  ) {
    return { mediaKind: 'image', mimeType: 'image/webp', extension: 'webp' };
  }
  if (bytes.byteLength >= 12 && asciiSlice(bytes, 4, 8) === 'ftyp') {
    const brand = asciiSlice(bytes, 8, 12);
    if (brand === 'avif' || brand === 'avis') {
      return { mediaKind: 'image', mimeType: 'image/avif', extension: 'avif' };
    }
    return null;
  }
  if (asciiSlice(bytes, 0, 5) === '%PDF-') {
    return { mediaKind: 'pdf', mimeType: 'application/pdf', extension: 'pdf' };
  }
  return null;
}

const ALLOWED_EXTENSIONS_BY_MIME: Record<MediaMimeType, readonly string[]> = {
  'image/png': ['png'],
  'image/jpeg': ['jpg', 'jpeg'],
  'image/webp': ['webp'],
  'image/avif': ['avif'],
  'application/pdf': ['pdf'],
};

export interface ValidatedMediaUpload {
  objectKey: string;
  mediaKind: 'image' | 'pdf';
  mimeType: MediaMimeType;
  extension: 'png' | 'jpg' | 'webp' | 'avif' | 'pdf';
  byteSize: number;
  sha256Hash: string;
  contentDisposition: string;
}

export function validateMediaUpload(input: {
  bytes: Uint8Array;
  declaredMimeType: string;
  filename: string;
  envPrefix: MediaEnvPrefix;
}): ValidatedMediaUpload {
  if (input.bytes.byteLength === 0) {
    throw new AppError({
      code: 'VALIDATION_ERROR',
      message: 'Uploaded file is empty.',
      statusCode: 400,
    });
  }

  const sniffed = sniffMediaSignature(input.bytes);
  if (!sniffed) {
    throw new AppError({
      code: 'VALIDATION_ERROR',
      message:
        'Unsupported or disallowed file signature. Allowed formats: PNG, JPEG, WebP, AVIF, PDF.',
      statusCode: 400,
    });
  }

  const declared = input.declaredMimeType.trim().toLowerCase();
  if (declared !== sniffed.mimeType) {
    throw new AppError({
      code: 'VALIDATION_ERROR',
      message: `Declared MIME type "${declared}" does not match verified file signature "${sniffed.mimeType}".`,
      statusCode: 400,
    });
  }

  const ext = input.filename.trim().toLowerCase().split('.').pop() ?? '';
  if (!ALLOWED_EXTENSIONS_BY_MIME[sniffed.mimeType].includes(ext)) {
    throw new AppError({
      code: 'VALIDATION_ERROR',
      message: `File extension ".${ext || 'none'}" does not match verified MIME type "${sniffed.mimeType}".`,
      statusCode: 400,
    });
  }

  const maxBytes = sniffed.mediaKind === 'image' ? MEDIA_IMAGE_MAX_BYTES : MEDIA_PDF_MAX_BYTES;
  if (input.bytes.byteLength > maxBytes) {
    throw new AppError({
      code: 'VALIDATION_ERROR',
      message:
        sniffed.mediaKind === 'image'
          ? 'Image exceeds maximum allowed size of 5 MB.'
          : 'PDF exceeds maximum allowed size of 10 MB.',
      statusCode: 400,
    });
  }

  const sha256Hash = createHash('sha256').update(input.bytes).digest('hex');
  const objectKey = `${input.envPrefix}/${randomUUID()}.${sniffed.extension}`;
  const contentDisposition = sniffed.mediaKind === 'pdf' ? 'attachment' : 'inline';

  return {
    objectKey,
    mediaKind: sniffed.mediaKind,
    mimeType: sniffed.mimeType,
    extension: sniffed.extension,
    byteSize: input.bytes.byteLength,
    sha256Hash,
    contentDisposition,
  };
}

export interface MediaRegistrationResult {
  id: string;
  objectKey: string;
  mediaObjectId: string;
  mimeType: MediaMimeType;
  sha256Hash: string;
  sourceSha256Hash: string;
  byteSize: number;
  originalByteSize: number;
  width: number | null;
  height: number | null;
  optimizationProfile: string;
  deduplicated: boolean;
}

/**
 * Shared optimization + environment-scoped SHA-256 deduplication persistence routine.
 * - Uses `pg_advisory_xact_lock` keyed on `(envPrefix, canonicalSha256)` so concurrent
 *   identical uploads never race or create duplicate physical objects.
 * - Returns `deduplicated: boolean` strictly as an internal/telemetry flag — NEVER returns
 *   another user's `media_assets.id`, `altText`, `caption`, or `uploadedByUserId`.
 */
async function storeOptimizedAndPersist(
  db: AppDb,
  actor: ActorContext,
  storage: MediaStorageAdapter,
  input: {
    existingAssetId?: string;
    expectedClaimValue?: string;
    envPrefix: MediaEnvPrefix;
    mediaKind: 'image' | 'pdf';
    sourceSha256: string;
    optimized: OptimizedMediaResult;
    altText?: string;
    caption?: string;
    skipOptimization?: boolean;
  },
): Promise<MediaRegistrationResult> {
  const { envPrefix, mediaKind, sourceSha256, optimized } = input;
  const canonicalSha256 = createHash('sha256').update(optimized.bytes).digest('hex');
  const contentDisposition = mediaKind === 'pdf' ? 'attachment' : 'inline';
  const candidateKey = `${envPrefix}/assets/${randomUUID()}.${optimized.extension}`;
  const assetId = input.existingAssetId ?? `med_${randomUUID().replace(/-/g, '')}`;

  let uploadedNewKey: string | null = null;

  try {
    // Check outside lock first to avoid uploading bytes unnecessarily in the common duplicate case.
    const [existingObjFast] = await db
      .select({
        id: mediaObjects.id,
        objectKey: mediaObjects.objectKey,
        byteSize: mediaObjects.byteSize,
        mimeType: mediaObjects.mimeType,
      })
      .from(mediaObjects)
      .where(
        and(
          eq(mediaObjects.envPrefix, envPrefix),
          eq(mediaObjects.sha256Hash, canonicalSha256),
          eq(mediaObjects.status, 'ready'),
        ),
      )
      .limit(1);

    if (!existingObjFast) {
      await storage.putObject({
        objectKey: candidateKey,
        bytes: optimized.bytes,
        contentType: optimized.mimeType,
        cacheControl: 'private, max-age=0, no-store',
        contentDisposition,
      });
      uploadedNewKey = candidateKey;
    }

    const txOutcome = await db.transaction(async (tx) => {
      // Serialize concurrent deduplication for identical `(envPrefix, canonicalSha256)` bytes.
      const lockSeed = `media:${envPrefix}:${canonicalSha256}`;
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${lockSeed}))`);

      // Fence staged finalization commits to the exact active claim token before any DB writes.
      if (input.existingAssetId && input.expectedClaimValue) {
        const claimCheck = await tx.execute(sql`
          SELECT status, last_error_code
          FROM public.media_assets
          WHERE id = ${input.existingAssetId}
          FOR UPDATE
        `);
        const rows =
          (claimCheck as { rows?: Array<{ status?: string; last_error_code?: string | null }> })
            .rows ?? [];
        const current = rows[0];
        if (
          !current ||
          current.status !== 'uploading' ||
          current.last_error_code !== input.expectedClaimValue
        ) {
          throw new AppError({
            code: 'CONFLICT',
            message: 'Upload finalization claim was superseded by another worker.',
            statusCode: 409,
          });
        }
      }

      const [existingLocked] = await tx
        .select({
          id: mediaObjects.id,
          objectKey: mediaObjects.objectKey,
        })
        .from(mediaObjects)
        .where(
          and(
            eq(mediaObjects.envPrefix, envPrefix),
            eq(mediaObjects.sha256Hash, canonicalSha256),
            eq(mediaObjects.status, 'ready'),
          ),
        )
        .limit(1);

      let chosenObjId: string;
      let chosenObjectKey: string;
      let wasDedup = false;

      if (existingLocked) {
        chosenObjId = existingLocked.id;
        chosenObjectKey = existingLocked.objectKey;
        wasDedup = true;
      } else {
        if (!uploadedNewKey) {
          await storage.putObject({
            objectKey: candidateKey,
            bytes: optimized.bytes,
            contentType: optimized.mimeType,
            cacheControl: 'private, max-age=0, no-store',
            contentDisposition,
          });
          uploadedNewKey = candidateKey;
        }
        chosenObjId = `mob_${randomUUID().replace(/-/g, '')}`;
        chosenObjectKey = candidateKey;
        await tx.insert(mediaObjects).values({
          id: chosenObjId,
          envPrefix,
          objectKey: chosenObjectKey,
          sha256Hash: canonicalSha256,
          bucketScope: 'private',
          mediaKind,
          mimeType: optimized.mimeType,
          byteSize: optimized.optimizedByteSize,
          status: 'ready',
        });
      }

      if (input.existingAssetId) {
        await tx
          .update(mediaAssets)
          .set({
            objectKey: chosenObjectKey,
            mediaObjectId: chosenObjId,
            mediaKind,
            mimeType: optimized.mimeType,
            byteSize: optimized.optimizedByteSize,
            originalByteSize: optimized.originalByteSize,
            originalMimeType: optimized.originalMimeType,
            sourceSha256Hash: sourceSha256,
            optimizationProfile: optimized.profile,
            stagingObjectKey: null,
            lastErrorCode: null,
            sha256Hash: canonicalSha256,
            width: optimized.width,
            height: optimized.height,
            status: 'ready',
            orphanEligibleAtUtc: null,
            updatedAt: new Date(),
          })
          .where(eq(mediaAssets.id, input.existingAssetId));
      } else {
        await tx.insert(mediaAssets).values({
          id: assetId,
          objectKey: chosenObjectKey,
          mediaObjectId: chosenObjId,
          envPrefix,
          bucketScope: 'private',
          mediaKind,
          mimeType: optimized.mimeType,
          byteSize: optimized.optimizedByteSize,
          originalByteSize: optimized.originalByteSize,
          originalMimeType: optimized.originalMimeType,
          sourceSha256Hash: sourceSha256,
          optimizationProfile: optimized.profile,
          sha256Hash: canonicalSha256,
          width: optimized.width,
          height: optimized.height,
          altText: (input.altText ?? '').trim().slice(0, 300),
          caption: (input.caption ?? '').trim().slice(0, 500),
          visibility: 'private',
          status: 'ready',
          uploadedByUserId: actor.userId,
        });
      }

      return { chosenObjId, chosenObjectKey, wasDedup };
    });

    const resultObjId = txOutcome.chosenObjId;
    const resultObjectKey = txOutcome.chosenObjectKey;
    const deduplicated = txOutcome.wasDedup;

    // If a racing duplicate won the advisory lock after we uploaded `candidateKey`, clean up our extra physical copy!
    if (deduplicated && uploadedNewKey && uploadedNewKey !== resultObjectKey) {
      await storage.deleteObject(uploadedNewKey).catch(() => undefined);
    }

    await recordAuditEvent(db, {
      actorId: actor.userId,
      actorRole: actor.role,
      category: 'media',
      action: 'media.uploaded',
      outcome: 'success',
      entityType: 'media_asset',
      entityId: assetId,
      correlationId: actor.correlationId,
      after: {
        mediaKind,
        mimeType: optimized.mimeType,
        originalByteSize: optimized.originalByteSize,
        byteSize: optimized.optimizedByteSize,
        optimizationProfile: optimized.profile,
        deduplicated,
        visibility: 'private',
        driver: storage.driverName,
      },
    });

    return {
      id: assetId,
      objectKey: resultObjectKey,
      mediaObjectId: resultObjId,
      mimeType: optimized.mimeType,
      sha256Hash: canonicalSha256,
      sourceSha256Hash: sourceSha256,
      byteSize: optimized.optimizedByteSize,
      originalByteSize: optimized.originalByteSize,
      width: optimized.width,
      height: optimized.height,
      optimizationProfile: optimized.profile,
      deduplicated,
    };
  } catch (err) {
    if (uploadedNewKey) {
      await storage.deleteObject(uploadedNewKey).catch(() => undefined);
    }
    throw err;
  }
}

/**
 * Direct server-mediated upload (used for <= 4 MB hosted payloads and isolated local tests).
 * Applies full magic-byte verification, Sharp optimization, and environment-scoped deduplication.
 */
export async function registerMediaAsset(
  db: AppDb,
  actor: ActorContext,
  storage: MediaStorageAdapter,
  input: {
    bytes: Uint8Array;
    declaredMimeType: string;
    filename: string;
    envPrefix: MediaEnvPrefix;
    altText?: string;
    caption?: string;
    skipOptimization?: boolean;
  },
): Promise<MediaRegistrationResult> {
  await requirePermission(db, actor, 'media:upload');
  const validated = validateMediaUpload(input);

  const optimized: OptimizedMediaResult = input.skipOptimization
    ? {
        bytes: input.bytes,
        mimeType: validated.mimeType,
        extension: validated.extension,
        width: null,
        height: null,
        originalByteSize: validated.byteSize,
        optimizedByteSize: validated.byteSize,
        originalMimeType: validated.mimeType,
        profile: 'test_passthrough',
        preservedAlpha: false,
        durationMs: 0,
      }
    : await optimizeMediaBytes({
        bytes: input.bytes,
        verifiedMimeType: validated.mimeType,
        mediaKind: validated.mediaKind,
      });

  return storeOptimizedAndPersist(db, actor, storage, {
    envPrefix: input.envPrefix,
    mediaKind: validated.mediaKind,
    sourceSha256: validated.sha256Hash,
    optimized,
    altText: input.altText,
    caption: input.caption,
  });
}

/**
 * Phase 1 of two-phase staged upload (bypasses Vercel 4.5 MB request body cap).
 * Reserves an `'uploading'` metadata row bound strictly to the authenticated actor & env.
 */
export async function createPresignedMediaUpload(
  db: AppDb,
  actor: ActorContext,
  storage: PresigningMediaStorageAdapter,
  input: {
    filename: string;
    declaredMimeType: MediaMimeType;
    declaredByteSize: number;
    envPrefix: MediaEnvPrefix;
    altText?: string;
    caption?: string;
  },
): Promise<{
  mediaAssetId: string;
  uploadUrl: string;
  requiredHeaders: Record<string, string>;
  expiresInSeconds: number;
}> {
  await requirePermission(db, actor, 'media:upload');

  const mediaKind: 'image' | 'pdf' = input.declaredMimeType === 'application/pdf' ? 'pdf' : 'image';
  const maxBytes = mediaKind === 'image' ? MEDIA_IMAGE_MAX_BYTES : MEDIA_PDF_MAX_BYTES;
  if (input.declaredByteSize < 1 || input.declaredByteSize > maxBytes) {
    throw new AppError({
      code: 'VALIDATION_ERROR',
      message:
        mediaKind === 'image'
          ? 'Image exceeds maximum allowed size of 5 MB.'
          : 'PDF exceeds maximum allowed size of 10 MB.',
      statusCode: 400,
    });
  }

  const ext = input.filename.trim().toLowerCase().split('.').pop() ?? '';
  if (!ALLOWED_EXTENSIONS_BY_MIME[input.declaredMimeType].includes(ext)) {
    throw new AppError({
      code: 'VALIDATION_ERROR',
      message: `File extension ".${ext || 'none'}" does not match MIME type "${input.declaredMimeType}".`,
      statusCode: 400,
    });
  }

  const id = `med_${randomUUID().replace(/-/g, '')}`;
  const stagingObjectKey = `${input.envPrefix}/staging/${randomUUID()}.${ext}`;
  const orphanEligibleAtUtc = new Date(Date.now() + MEDIA_ABANDONED_UPLOAD_HOURS * 3600_000);
  const placeholderHash = '0'.repeat(64);

  // Serialize per-user reservation counting + insertion so concurrent /presign calls cannot bypass the 10-row cap.
  await db.transaction(async (tx) => {
    const lockSeed = `media-res:${actor.userId}`;
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${lockSeed}))`);

    const [activeRes] = await tx
      .select({ cnt: sql<number>`count(*)::int` })
      .from(mediaAssets)
      .where(
        and(eq(mediaAssets.uploadedByUserId, actor.userId), eq(mediaAssets.status, 'uploading')),
      );
    if (Number(activeRes?.cnt ?? 0) >= 10) {
      throw new AppError({
        code: 'RATE_LIMITED',
        message:
          'Too many incomplete upload reservations. Complete or wait for pending uploads to expire before starting more.',
        statusCode: 429,
      });
    }

    await tx.insert(mediaAssets).values({
      id,
      objectKey: stagingObjectKey,
      stagingObjectKey,
      envPrefix: input.envPrefix,
      bucketScope: 'private',
      mediaKind,
      mimeType: input.declaredMimeType,
      byteSize: input.declaredByteSize,
      originalByteSize: input.declaredByteSize,
      originalMimeType: input.declaredMimeType,
      sha256Hash: placeholderHash,
      altText: (input.altText ?? '').trim().slice(0, 300),
      caption: (input.caption ?? '').trim().slice(0, 500),
      visibility: 'private',
      status: 'uploading',
      orphanEligibleAtUtc,
      uploadedByUserId: actor.userId,
    });
  });

  let presigned: { uploadUrl: string; requiredHeaders: Record<string, string> };
  try {
    presigned = await storage.createPresignedUploadUrl({
      objectKey: stagingObjectKey,
      contentType: input.declaredMimeType,
      contentLength: input.declaredByteSize,
      expiresInSeconds: MEDIA_PRESIGN_EXPIRES_SECONDS,
    });
  } catch (err) {
    // Release reservation if presign URL generation fails so the slot is never leaked.
    await db
      .delete(mediaAssets)
      .where(eq(mediaAssets.id, id))
      .catch(() => undefined);
    throw err;
  }

  return {
    mediaAssetId: id,
    uploadUrl: presigned.uploadUrl,
    requiredHeaders: presigned.requiredHeaders,
    expiresInSeconds: MEDIA_PRESIGN_EXPIRES_SECONDS,
  };
}

/**
 * Strips internal claim-ownership tokens (`FINALIZING:<token>`) before surfacing
 * `media_assets.last_error_code` in any UI, API response, or future Batch E reconciliation view.
 */
export function sanitizeMediaErrorCode(code: string | null | undefined): string | null {
  if (!code) return null;
  const trimmed = code.trim();
  if (!trimmed) return null;
  if (trimmed.toUpperCase().startsWith('FINALIZING')) return 'FINALIZING';
  return trimmed.slice(0, 64);
}

/**
 * Phase 2 of two-phase staged upload: verifies actual stored size, signature, MIME,
 * optimizes image via Sharp, deduplicates per environment, and cleans staging object.
 */
export async function finalizePresignedMediaUpload(
  db: AppDb,
  actor: ActorContext,
  storage: MediaStorageAdapter,
  mediaAssetId: string,
): Promise<MediaRegistrationResult> {
  await requirePermission(db, actor, 'media:upload');

  const [reservation] = await db
    .select()
    .from(mediaAssets)
    .where(eq(mediaAssets.id, mediaAssetId))
    .limit(1);

  if (!reservation) {
    throw new AppError({
      code: 'NOT_FOUND',
      message: 'Pending media upload reservation not found.',
      statusCode: 404,
    });
  }
  if (reservation.uploadedByUserId !== actor.userId) {
    throw new AppError({
      code: 'FORBIDDEN',
      message: 'Only the initiating user may finalize this upload reservation.',
      statusCode: 403,
    });
  }

  // Idempotent replay: already-finalized asset owned by initiating user returns canonical metadata.
  if (reservation.status === 'ready' && reservation.mediaObjectId) {
    return {
      id: reservation.id,
      objectKey: reservation.objectKey,
      mediaObjectId: reservation.mediaObjectId,
      mimeType: reservation.mimeType as MediaMimeType,
      sha256Hash: reservation.sha256Hash,
      sourceSha256Hash: reservation.sourceSha256Hash ?? reservation.sha256Hash,
      byteSize: reservation.byteSize,
      originalByteSize: reservation.originalByteSize ?? reservation.byteSize,
      width: reservation.width,
      height: reservation.height,
      optimizationProfile: reservation.optimizationProfile ?? 'existing',
      deduplicated: false,
    };
  }

  if (reservation.status !== 'uploading' || !reservation.stagingObjectKey) {
    throw new AppError({
      code: 'NOT_FOUND',
      message: 'Pending media upload reservation not found or already closed.',
      statusCode: 404,
    });
  }

  // Atomically claim finalization slot with a unique ownership token (`FINALIZING:<token>`).
  // Reclaiming a stale claim after 2 minutes strictly fences out the superseded slow worker
  // from quarantining, clearing claims, inserting media objects, committing, or deleting staging.
  const staleBefore = new Date(Date.now() - 2 * 60 * 1000);
  const claimToken = randomUUID().replace(/-/g, '').slice(0, 24);
  const claimValue = `FINALIZING:${claimToken}`;
  const claimed = await db
    .update(mediaAssets)
    .set({ lastErrorCode: claimValue, updatedAt: new Date() })
    .where(
      and(
        eq(mediaAssets.id, mediaAssetId),
        eq(mediaAssets.status, 'uploading'),
        sql`(${mediaAssets.lastErrorCode} IS NULL OR ${mediaAssets.lastErrorCode} NOT LIKE 'FINALIZING%' OR ${mediaAssets.updatedAt} <= ${staleBefore.toISOString()}::timestamptz)`,
      ),
    )
    .returning({ id: mediaAssets.id });
  if (claimed.length === 0) {
    throw new AppError({
      code: 'CONFLICT',
      message: 'Upload finalization is already in progress. Please wait a moment and refresh.',
      statusCode: 409,
    });
  }

  const ownedClaimWhere = and(
    eq(mediaAssets.id, mediaAssetId),
    eq(mediaAssets.status, 'uploading'),
    eq(mediaAssets.lastErrorCode, claimValue),
  );

  const stagingKey = reservation.stagingObjectKey;
  const maxBytes = reservation.mediaKind === 'image' ? MEDIA_IMAGE_MAX_BYTES : MEDIA_PDF_MAX_BYTES;

  const markQuarantined = async (errCode: string) => {
    const quarantined = await db
      .update(mediaAssets)
      .set({
        status: 'quarantined',
        lastErrorCode: errCode.slice(0, 64),
        stagingObjectKey: null,
        updatedAt: new Date(),
      })
      .where(ownedClaimWhere)
      .returning({ id: mediaAssets.id });
    if (quarantined.length > 0) {
      await storage.deleteObject(stagingKey).catch(() => undefined);
    }
  };

  let head: { exists: boolean; byteSize?: number; etag?: string };
  try {
    head = await storage.headObject(stagingKey);
  } catch (err) {
    await db
      .update(mediaAssets)
      .set({ lastErrorCode: null, updatedAt: new Date() })
      .where(ownedClaimWhere);
    throw err;
  }
  if (!head.exists || !head.byteSize || head.byteSize < 1) {
    await markQuarantined('STAGING_MISSING');
    throw new AppError({
      code: 'VALIDATION_ERROR',
      message: 'Uploaded object was not found in private staging storage.',
      statusCode: 400,
    });
  }
  if (head.byteSize > maxBytes) {
    await markQuarantined('SIZE_LIMIT_EXCEEDED');
    throw new AppError({
      code: 'VALIDATION_ERROR',
      message:
        reservation.mediaKind === 'image'
          ? 'Image exceeds maximum allowed size of 5 MB.'
          : 'PDF exceeds maximum allowed size of 10 MB.',
      statusCode: 400,
    });
  }

  // Pin GET to HEAD's ETag (IfMatch) to eliminate TOCTOU overwrite between HEAD and GET.
  let stored: MediaStorageObject | null;
  try {
    stored = await storage.getObject(stagingKey, head.etag ? { ifMatch: head.etag } : undefined);
  } catch (err) {
    await markQuarantined('STAGING_CHANGED_DURING_VERIFY');
    throw err;
  }
  if (!stored) {
    await markQuarantined('STAGING_READ_FAILED');
    throw new AppError({
      code: 'DEPENDENCY_UNAVAILABLE',
      message: 'Unable to read staged object for server verification.',
      statusCode: 502,
    });
  }
  if (stored.bytes.byteLength !== head.byteSize || stored.bytes.byteLength > maxBytes) {
    await markQuarantined('SIZE_MISMATCH_AFTER_READ');
    throw new AppError({
      code: 'VALIDATION_ERROR',
      message: 'Staged object size changed or exceeded permitted limits during verification.',
      statusCode: 400,
    });
  }

  let validated: ValidatedMediaUpload;
  try {
    validated = validateMediaUpload({
      bytes: stored.bytes,
      declaredMimeType: reservation.mimeType,
      filename: stagingKey,
      envPrefix: reservation.envPrefix as MediaEnvPrefix,
    });
  } catch (err) {
    await markQuarantined('SIGNATURE_MISMATCH');
    throw err;
  }

  let optimized: OptimizedMediaResult;
  try {
    optimized = await optimizeMediaBytes({
      bytes: stored.bytes,
      verifiedMimeType: validated.mimeType,
      mediaKind: validated.mediaKind,
    });
  } catch (err) {
    await markQuarantined('OPTIMIZATION_FAILED');
    throw err;
  }

  let result: MediaRegistrationResult;
  try {
    result = await storeOptimizedAndPersist(db, actor, storage, {
      existingAssetId: reservation.id,
      expectedClaimValue: claimValue,
      envPrefix: reservation.envPrefix as MediaEnvPrefix,
      mediaKind: validated.mediaKind,
      sourceSha256: validated.sha256Hash,
      optimized,
      altText: reservation.altText,
      caption: reservation.caption,
    });
  } catch (err) {
    // Release FINALIZING claim ONLY if this worker still owns it.
    await db
      .update(mediaAssets)
      .set({ lastErrorCode: null, updatedAt: new Date() })
      .where(ownedClaimWhere)
      .catch(() => undefined);
    throw err;
  }

  // Always remove temporary staging copy once canonical object is safely committed.
  await storage.deleteObject(stagingKey).catch(() => undefined);
  return result;
}

/**
 * Reference-aware, dedup-safe media deletion:
 * - Blocks deletion while referenced by ANY content revision (draft, published, retained, legal).
 * - Deletes the underlying physical object ONLY when zero other logical assets share it.
 */
export async function deleteMediaAssetSafely(
  db: AppDb,
  actor: ActorContext,
  storage: MediaStorageAdapter,
  mediaAssetId: string,
): Promise<{ physicalObjectDeleted: boolean }> {
  await requirePermission(db, actor, 'media:delete');

  const [asset] = await db
    .select()
    .from(mediaAssets)
    .where(eq(mediaAssets.id, mediaAssetId))
    .limit(1);
  if (!asset) {
    throw new AppError({
      code: 'NOT_FOUND',
      message: 'Media asset not found.',
      statusCode: 404,
    });
  }

  const actorRoles = await getUserRoles(db, actor.userId);
  const canDeleteAny =
    actorRoles.includes('super_administrator') || actorRoles.includes('administrator');
  if (!canDeleteAny && asset.uploadedByUserId !== actor.userId) {
    await recordAuditEvent(db, {
      actorId: actor.userId,
      actorRole: actor.role,
      category: 'media',
      action: 'media.delete_denied_not_owner',
      outcome: 'denied',
      entityType: 'media_asset',
      entityId: mediaAssetId,
      correlationId: actor.correlationId,
    });
    throw new AppError({
      code: 'FORBIDDEN',
      message: 'Content Managers may only delete their own unreferenced media assets.',
      statusCode: 403,
    });
  }

  const refs = await db
    .select({ id: contentMediaRefs.id })
    .from(contentMediaRefs)
    .where(eq(contentMediaRefs.mediaAssetId, mediaAssetId))
    .limit(1);
  if (refs.length > 0) {
    await recordAuditEvent(db, {
      actorId: actor.userId,
      actorRole: actor.role,
      category: 'media',
      action: 'media.delete_blocked_referenced',
      outcome: 'denied',
      entityType: 'media_asset',
      entityId: mediaAssetId,
      correlationId: actor.correlationId,
    });
    throw new AppError({
      code: 'CONFLICT',
      message: 'Media asset is referenced by one or more content revisions and cannot be deleted.',
      statusCode: 409,
    });
  }

  const physicalToDelete = await db.transaction(async (tx) => {
    // Re-check references and lock shared physical object row inside transaction.
    // Use the exact same lock key as `storeOptimizedAndPersist` so concurrent upload dedup
    // and last-reference deletion for `(envPrefix, sha256Hash)` are strictly serialized.
    const lockSeed = `media:${asset.envPrefix}:${asset.sha256Hash}`;
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${lockSeed}))`);

    const refsTx = await tx
      .select({ id: contentMediaRefs.id })
      .from(contentMediaRefs)
      .where(eq(contentMediaRefs.mediaAssetId, mediaAssetId))
      .limit(1);
    if (refsTx.length > 0) {
      throw new AppError({
        code: 'CONFLICT',
        message:
          'Media asset is referenced by one or more content revisions and cannot be deleted.',
        statusCode: 409,
      });
    }

    await tx.delete(mediaAssets).where(eq(mediaAssets.id, mediaAssetId));

    if (!asset.mediaObjectId) {
      return asset.objectKey;
    }

    const remaining = await tx
      .select({ id: mediaAssets.id })
      .from(mediaAssets)
      .where(
        and(eq(mediaAssets.mediaObjectId, asset.mediaObjectId), ne(mediaAssets.status, 'deleted')),
      )
      .limit(1);

    if (remaining.length > 0) {
      // Another logical asset still shares this physical object — preserve it!
      return null;
    }

    await tx.delete(mediaObjects).where(eq(mediaObjects.id, asset.mediaObjectId));
    return asset.objectKey;
  });

  if (physicalToDelete) {
    await storage.deleteObject(physicalToDelete);
  }
  if (asset.stagingObjectKey && asset.stagingObjectKey !== physicalToDelete) {
    await storage.deleteObject(asset.stagingObjectKey).catch(() => undefined);
  }

  await recordAuditEvent(db, {
    actorId: actor.userId,
    actorRole: actor.role,
    category: 'media',
    action: 'media.deleted',
    outcome: 'success',
    entityType: 'media_asset',
    entityId: mediaAssetId,
    correlationId: actor.correlationId,
    before: {
      objectKey: asset.objectKey,
      mimeType: asset.mimeType,
      byteSize: asset.byteSize,
      physicalObjectDeleted: Boolean(physicalToDelete),
    },
  });

  return { physicalObjectDeleted: Boolean(physicalToDelete) };
}
