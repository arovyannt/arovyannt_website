import 'server-only';
import { createHash, randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import {
  MEDIA_IMAGE_MAX_BYTES,
  MEDIA_PDF_MAX_BYTES,
  type MediaMimeType,
} from '@arovyannt/contracts';
import { contentMediaRefs, mediaAssets, type AppDb } from '@arovyannt/db';
import { AppError } from '@arovyannt/utils';
import { recordAuditEvent } from './audit';
import { getUserRoles, requirePermission, type ActorContext } from './rbac';

/**
 * Provider-independent S3-compatible media adapter interface & validation (D-33, D-41).
 * - Zero Cloudflare R2 / AWS SDK provisioning or network calls during Batch B2.
 * - Rejects arbitrary SVGs, HTML/JS polyglots, executables, and video via magic-byte sniffing.
 * - Images <= 10 MB, PDFs <= 15 MB, private by default, random UUID `<env>/` object keys.
 */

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
  getObject(objectKey: string): Promise<MediaStorageObject | null>;
  deleteObject(objectKey: string): Promise<void>;
  headObject(objectKey: string): Promise<{ exists: boolean; byteSize?: number }>;
}

/**
 * In-memory test/local adapter ONLY. Production/Preview S3/R2 adapter stays deferred
 * until owner authorizes bucket provisioning (`D-41`).
 */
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

  async getObject(objectKey: string): Promise<MediaStorageObject | null> {
    const item = this.store.get(objectKey);
    if (!item) return null;
    return { ...item, bytes: new Uint8Array(item.bytes) };
  }

  async deleteObject(objectKey: string): Promise<void> {
    this.store.delete(objectKey);
  }

  async headObject(objectKey: string): Promise<{ exists: boolean; byteSize?: number }> {
    const item = this.store.get(objectKey);
    return item ? { exists: true, byteSize: item.byteSize } : { exists: false };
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

  // Reject SVG/XML/HTML active markup upfront even if appended with valid headers later.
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

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (startsWithBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { mediaKind: 'image', mimeType: 'image/png', extension: 'png' };
  }

  // JPEG: FF D8 FF
  if (startsWithBytes(bytes, [0xff, 0xd8, 0xff])) {
    return { mediaKind: 'image', mimeType: 'image/jpeg', extension: 'jpg' };
  }

  // WebP: RIFF....WEBP
  if (
    bytes.byteLength >= 12 &&
    asciiSlice(bytes, 0, 4) === 'RIFF' &&
    asciiSlice(bytes, 8, 12) === 'WEBP'
  ) {
    return { mediaKind: 'image', mimeType: 'image/webp', extension: 'webp' };
  }

  // ISO BMFF: allow AVIF brands ONLY (reject MP4/MOV/M4V/3GP video brands).
  if (bytes.byteLength >= 12 && asciiSlice(bytes, 4, 8) === 'ftyp') {
    const brand = asciiSlice(bytes, 8, 12);
    if (brand === 'avif' || brand === 'avis') {
      return { mediaKind: 'image', mimeType: 'image/avif', extension: 'avif' };
    }
    return null;
  }

  // PDF: %PDF-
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
  byteSize: number;
  sha256Hash: string;
  contentDisposition: string;
}

export function validateMediaUpload(input: {
  bytes: Uint8Array;
  declaredMimeType: string;
  filename: string;
  envPrefix: 'development' | 'preview' | 'staging' | 'production' | 'test';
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
          ? 'Image exceeds maximum allowed size of 10 MB.'
          : 'PDF exceeds maximum allowed size of 15 MB.',
      statusCode: 400,
    });
  }

  const sha256Hash = createHash('sha256').update(input.bytes).digest('hex');
  // Never trust client-supplied filenames or paths in object keys.
  const objectKey = `${input.envPrefix}/${randomUUID()}.${sniffed.extension}`;
  const contentDisposition = sniffed.mediaKind === 'pdf' ? 'attachment' : 'inline';

  return {
    objectKey,
    mediaKind: sniffed.mediaKind,
    mimeType: sniffed.mimeType,
    byteSize: input.bytes.byteLength,
    sha256Hash,
    contentDisposition,
  };
}

export async function registerMediaAsset(
  db: AppDb,
  actor: ActorContext,
  storage: MediaStorageAdapter,
  input: {
    bytes: Uint8Array;
    declaredMimeType: string;
    filename: string;
    envPrefix: 'development' | 'preview' | 'staging' | 'production' | 'test';
    altText?: string;
    caption?: string;
    width?: number | null;
    height?: number | null;
  },
): Promise<{ id: string; objectKey: string; mimeType: MediaMimeType; sha256Hash: string }> {
  await requirePermission(db, actor, 'media:upload');
  const validated = validateMediaUpload(input);
  const id = `med_${randomUUID().replace(/-/g, '')}`;

  await storage.putObject({
    objectKey: validated.objectKey,
    bytes: input.bytes,
    contentType: validated.mimeType,
    cacheControl: 'private, max-age=0, no-store',
    contentDisposition: validated.contentDisposition,
  });

  try {
    await db.insert(mediaAssets).values({
      id,
      objectKey: validated.objectKey,
      envPrefix: input.envPrefix,
      // Private by default (D-41): promotion to public_cdn happens explicitly when published.
      bucketScope: 'private',
      mediaKind: validated.mediaKind,
      mimeType: validated.mimeType,
      byteSize: validated.byteSize,
      sha256Hash: validated.sha256Hash,
      width: input.width ?? null,
      height: input.height ?? null,
      altText: (input.altText ?? '').trim().slice(0, 300),
      caption: (input.caption ?? '').trim().slice(0, 500),
      visibility: 'private',
      status: 'ready',
      uploadedByUserId: actor.userId,
    });
  } catch (err) {
    // Compensating cleanup if DB insert fails so orphan object is not left behind.
    await storage.deleteObject(validated.objectKey).catch(() => undefined);
    throw err;
  }

  await recordAuditEvent(db, {
    actorId: actor.userId,
    actorRole: actor.role,
    category: 'media',
    action: 'media.uploaded',
    outcome: 'success',
    entityType: 'media_asset',
    entityId: id,
    correlationId: actor.correlationId,
    after: {
      objectKey: validated.objectKey,
      mediaKind: validated.mediaKind,
      mimeType: validated.mimeType,
      byteSize: validated.byteSize,
      visibility: 'private',
      driver: storage.driverName,
    },
  });

  return {
    id,
    objectKey: validated.objectKey,
    mimeType: validated.mimeType,
    sha256Hash: validated.sha256Hash,
  };
}

export async function deleteMediaAssetSafely(
  db: AppDb,
  actor: ActorContext,
  storage: MediaStorageAdapter,
  mediaAssetId: string,
): Promise<void> {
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

  await db.delete(mediaAssets).where(eq(mediaAssets.id, mediaAssetId));
  await storage.deleteObject(asset.objectKey);

  await recordAuditEvent(db, {
    actorId: actor.userId,
    actorRole: actor.role,
    category: 'media',
    action: 'media.deleted',
    outcome: 'success',
    entityType: 'media_asset',
    entityId: mediaAssetId,
    correlationId: actor.correlationId,
    before: { objectKey: asset.objectKey, mimeType: asset.mimeType, byteSize: asset.byteSize },
  });
}
