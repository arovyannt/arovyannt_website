import 'server-only';
import { createHash } from 'node:crypto';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { MediaMimeType } from '@arovyannt/contracts';
import { AppError } from '@arovyannt/utils';
import type { MediaStorageAdapter, MediaStorageObject } from './media';

/**
 * Provider-independent S3-compatible object storage adapter (D-33, D-41).
 * Works with Cloudflare R2, AWS S3, MinIO, or any S3-compatible provider without
 * embedding provider-specific logic inside CMS business services.
 *
 * Security invariants:
 * - Server-side credentials only; never exposed to clients or error messages.
 * - Strictly private buckets; no public listing or public-read ACLs.
 * - Bounded request timeouts (`15s`) and retry attempts (`2`).
 * - Short-lived presigned PUT URLs bound to exact key, ContentType, and ContentLength.
 */

export interface S3MediaStorageConfig {
  providerLabel: 'r2' | 's3';
  bucket: string;
  endpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle?: boolean;
  requestTimeoutMs?: number;
  maxAttempts?: number;
}

export interface MediaObjectSummary {
  objectKey: string;
  byteSize: number;
  lastModifiedUtc: string | null;
}

export interface S3OperationCounters {
  classA: number; // PUT, DELETE, LIST
  classB: number; // GET, HEAD
}

function sanitizeStorageError(operation: string, err: unknown): AppError {
  const code =
    err && typeof err === 'object' && 'name' in err && typeof err.name === 'string'
      ? err.name
      : 'StorageError';
  const httpStatus =
    err &&
    typeof err === 'object' &&
    '$metadata' in err &&
    err.$metadata &&
    typeof err.$metadata === 'object' &&
    'httpStatusCode' in err.$metadata &&
    typeof err.$metadata.httpStatusCode === 'number'
      ? err.$metadata.httpStatusCode
      : 502;
  const safeCode =
    httpStatus === 403 || code === 'AccessDenied'
      ? 'STORAGE_ACCESS_DENIED'
      : httpStatus === 404 || code === 'NoSuchKey' || code === 'NotFound'
        ? 'NOT_FOUND'
        : 'DEPENDENCY_UNAVAILABLE';
  return new AppError({
    code: safeCode === 'NOT_FOUND' ? 'NOT_FOUND' : 'DEPENDENCY_UNAVAILABLE',
    message: `Object storage ${operation} failed (${safeCode}).`,
    statusCode: safeCode === 'NOT_FOUND' ? 404 : httpStatus === 403 ? 403 : 502,
  });
}

function isNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = 'name' in err && typeof err.name === 'string' ? err.name : '';
  const status =
    '$metadata' in err &&
    err.$metadata &&
    typeof err.$metadata === 'object' &&
    'httpStatusCode' in err.$metadata
      ? err.$metadata.httpStatusCode
      : undefined;
  return name === 'NoSuchKey' || name === 'NotFound' || status === 404;
}

export class S3CompatibleMediaStorageAdapter implements MediaStorageAdapter {
  public readonly driverName: string;
  public readonly supportsPresignedUpload = true;
  private readonly client: S3Client;
  private readonly bucket: string;
  private readonly timeoutMs: number;
  private readonly counters: S3OperationCounters = { classA: 0, classB: 0 };

  constructor(config: S3MediaStorageConfig) {
    let parsed: URL;
    try {
      parsed = new URL(config.endpoint);
    } catch {
      throw new Error('Object storage endpoint must be a valid HTTPS URL.');
    }
    if (parsed.protocol !== 'https:') {
      throw new Error('Object storage endpoint must use HTTPS.');
    }
    if (!config.bucket.trim() || !config.accessKeyId.trim() || !config.secretAccessKey.trim()) {
      throw new Error('Object storage bucket and credentials are required.');
    }

    this.driverName = config.providerLabel;
    this.bucket = config.bucket.trim();
    this.timeoutMs = config.requestTimeoutMs ?? 15_000;
    this.client = new S3Client({
      region: config.region || 'auto',
      endpoint: parsed.origin,
      forcePathStyle: config.forcePathStyle ?? true,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
      maxAttempts: Math.min(3, Math.max(1, config.maxAttempts ?? 2)),
      // Avoid automatic CRC32 headers that break strict R2 CORS preflights.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
  }

  public getOperationCounters(): S3OperationCounters {
    return { ...this.counters };
  }

  public async putObject(input: {
    objectKey: string;
    bytes: Uint8Array;
    contentType: MediaMimeType;
    cacheControl: string;
    contentDisposition?: string;
  }): Promise<{ etag: string }> {
    this.counters.classA += 1;
    try {
      const res = await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: input.objectKey,
          Body: input.bytes,
          ContentType: input.contentType,
          ContentLength: input.bytes.byteLength,
          CacheControl: input.cacheControl,
          ...(input.contentDisposition ? { ContentDisposition: input.contentDisposition } : {}),
        }),
        { abortSignal: AbortSignal.timeout(this.timeoutMs) },
      );
      return { etag: (res.ETag ?? '').replace(/"/g, '') };
    } catch (err) {
      throw sanitizeStorageError('upload', err);
    }
  }

  public async getObject(
    objectKey: string,
    options?: { ifMatch?: string },
  ): Promise<MediaStorageObject | null> {
    this.counters.classB += 1;
    try {
      const res = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: objectKey,
          ...(options?.ifMatch ? { IfMatch: `"${options.ifMatch.replace(/"/g, '')}"` } : {}),
        }),
        { abortSignal: AbortSignal.timeout(this.timeoutMs) },
      );
      if (!res.Body) return null;
      const bytes = await res.Body.transformToByteArray();
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      return {
        bytes,
        contentType: (res.ContentType ?? 'application/octet-stream') as MediaMimeType,
        sha256,
        byteSize: bytes.byteLength,
      };
    } catch (err) {
      if (isNotFoundError(err)) return null;
      const httpStatus =
        err &&
        typeof err === 'object' &&
        '$metadata' in err &&
        err.$metadata &&
        typeof err.$metadata === 'object' &&
        'httpStatusCode' in err.$metadata
          ? err.$metadata.httpStatusCode
          : undefined;
      if (httpStatus === 412) {
        throw new AppError({
          code: 'CONFLICT',
          message: 'Staged object changed during verification. Please re-upload.',
          statusCode: 409,
        });
      }
      throw sanitizeStorageError('read', err);
    }
  }

  public async headObject(
    objectKey: string,
  ): Promise<{ exists: boolean; byteSize?: number; etag?: string }> {
    this.counters.classB += 1;
    try {
      const res = await this.client.send(
        new HeadObjectCommand({ Bucket: this.bucket, Key: objectKey }),
        { abortSignal: AbortSignal.timeout(this.timeoutMs) },
      );
      return {
        exists: true,
        byteSize: res.ContentLength,
        etag: res.ETag ? res.ETag.replace(/"/g, '') : undefined,
      };
    } catch (err) {
      if (isNotFoundError(err)) return { exists: false };
      throw sanitizeStorageError('metadata lookup', err);
    }
  }

  public async deleteObject(objectKey: string): Promise<void> {
    this.counters.classA += 1;
    try {
      await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: objectKey }), {
        abortSignal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      if (isNotFoundError(err)) return;
      throw sanitizeStorageError('delete', err);
    }
  }

  /** Bounded prefix enumeration for scoped verification and future Batch E reconciliation. */
  public async listObjects(prefix: string, maxKeys = 100): Promise<MediaObjectSummary[]> {
    const cleanPrefix = prefix.trim();
    if (!cleanPrefix || cleanPrefix === '/') {
      throw new AppError({
        code: 'VALIDATION_ERROR',
        message: 'Bounded object enumeration requires a non-empty environment prefix.',
        statusCode: 400,
      });
    }
    this.counters.classA += 1;
    try {
      const res = await this.client.send(
        new ListObjectsV2Command({
          Bucket: this.bucket,
          Prefix: cleanPrefix,
          MaxKeys: Math.min(1000, Math.max(1, maxKeys)),
        }),
        { abortSignal: AbortSignal.timeout(this.timeoutMs) },
      );
      return (res.Contents ?? [])
        .filter((o): o is typeof o & { Key: string } => Boolean(o.Key))
        .map((o) => ({
          objectKey: o.Key,
          byteSize: o.Size ?? 0,
          lastModifiedUtc: o.LastModified ? o.LastModified.toISOString() : null,
        }));
    } catch (err) {
      throw sanitizeStorageError('list', err);
    }
  }

  /** Issues a short-lived presigned PUT URL strictly bound to key, MIME type, and exact length. */
  public async createPresignedUploadUrl(input: {
    objectKey: string;
    contentType: MediaMimeType;
    contentLength: number;
    expiresInSeconds: number;
  }): Promise<{ uploadUrl: string; requiredHeaders: Record<string, string> }> {
    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: input.objectKey,
      ContentType: input.contentType,
      ContentLength: input.contentLength,
      CacheControl: 'private, max-age=0, no-store',
    });
    const uploadUrl = await getSignedUrl(this.client, command, {
      expiresIn: Math.min(600, Math.max(60, input.expiresInSeconds)),
      signableHeaders: new Set(['content-type', 'content-length']),
    });
    return {
      uploadUrl,
      requiredHeaders: {
        'Content-Type': input.contentType,
        'Content-Length': String(input.contentLength),
      },
    };
  }
}
