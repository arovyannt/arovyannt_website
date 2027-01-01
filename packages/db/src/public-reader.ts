import 'server-only';
import { Pool } from 'pg';
import type { ContentClassification, ContentType, MediaMimeType } from '@arovyannt/contracts';

/**
 * Dedicated least-privilege public-content reader (`apps/web`, D-40).
 *
 * Security invariants:
 * - Connects EXCLUSIVELY with `CMS_READER_DATABASE_URL` (`arovyannt_public_reader*`).
 * - NEVER falls back to `DATABASE_URL` or `DATABASE_MIGRATION_URL`.
 * - Reads ONLY `public.public_published_content_v`, `public.public_published_media_v`,
 *   and `public.get_db_env_marker()` — zero access to base/private tables.
 * - Fails closed on missing, unreadable, or mismatched environment marker.
 */

export interface PublicReaderExecutor {
  query<R extends Record<string, unknown>>(
    text: string,
    values?: readonly unknown[],
  ): Promise<{ rows: R[] }>;
}

export interface PublicReaderHandle extends PublicReaderExecutor {
  close: () => Promise<void>;
}

export interface PublishedContentRecord {
  contentItemId: string;
  contentType: ContentType;
  slug: string;
  classification: ContentClassification;
  sectionVisibilityJson: Record<string, boolean>;
  publishedVersionNumber: number;
  seoMetaJson: Record<string, unknown>;
  revisionId: string;
  revisionNumber: number;
  bodyAstJson: Record<string, unknown>;
  payloadHash: string;
  publishedAtUtc: string;
}

export interface PublishedMediaRecord {
  mediaAssetId: string;
  objectKey: string;
  bucketScope: 'public_cdn';
  mediaKind: 'image' | 'pdf';
  mimeType: MediaMimeType;
  byteSize: number;
  width: number | null;
  height: number | null;
  altText: string;
  caption: string;
  sha256Hash: string;
}

function isLocalhostConnectionString(url: string): boolean {
  return url.includes('localhost') || url.includes('127.0.0.1') || url.includes('sslmode=disable');
}

export function createPublicReaderDb(
  connectionString: string | undefined,
  options: { appEnv?: string; connectionTimeoutMs?: number; queryTimeoutMs?: number } = {},
): PublicReaderHandle {
  if (!connectionString || connectionString.trim().length === 0) {
    throw new Error(
      'CMS_READER_DATABASE_URL is required for public content reads (never falls back to DATABASE_URL).',
    );
  }
  const activeEnv = options.appEnv ?? process.env.APP_ENV ?? 'development';
  if (
    (activeEnv === 'preview' || activeEnv === 'staging' || activeEnv === 'production') &&
    isLocalhostConnectionString(connectionString)
  ) {
    throw new Error(
      'CMS_READER_DATABASE_URL must use a TLS-encrypted remote host in preview/staging/production.',
    );
  }

  const connTimeoutMs = Math.min(10_000, Math.max(1_000, options.connectionTimeoutMs ?? 5_000));
  const queryTimeoutMs = Math.min(10_000, Math.max(1_000, options.queryTimeoutMs ?? 5_000));
  const pool = new Pool({
    connectionString,
    max: 5,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: connTimeoutMs,
    query_timeout: queryTimeoutMs,
    ssl: isLocalhostConnectionString(connectionString) ? undefined : { rejectUnauthorized: true },
  });

  return {
    query: async <R extends Record<string, unknown>>(text: string, values?: readonly unknown[]) => {
      const res = await pool.query(text, values ? [...values] : undefined);
      return { rows: res.rows as R[] };
    },
    close: async () => {
      await pool.end();
    },
  };
}

/**
 * Fail-closed environment marker verification using ONLY `public.get_db_env_marker()`.
 * Never requires SELECT on `app_settings`.
 */
export async function assertPublicReaderEnvironmentMatch(
  reader: PublicReaderExecutor,
  expectedMarker: string,
): Promise<void> {
  const res = await reader.query<{ marker: string | null }>(
    `SELECT public.get_db_env_marker() AS marker`,
  );
  const stored = res.rows[0]?.marker ?? null;
  if (!stored) {
    throw new Error(
      `ENVIRONMENT_MARKER_MISSING: Public reader marker function returned null (expected "${expectedMarker}"). Refusing access.`,
    );
  }
  if (stored !== expectedMarker) {
    throw new Error(
      `ENVIRONMENT_MISMATCH: Public reader database marker "${stored}" does not match runtime expectation "${expectedMarker}". Refusing access.`,
    );
  }
}

function mapPublishedContentRow(row: Record<string, unknown>): PublishedContentRecord {
  const rawDate = row.published_at_utc;
  return {
    contentItemId: String(row.content_item_id),
    contentType: String(row.content_type) as ContentType,
    slug: String(row.slug),
    classification: String(row.classification) as ContentClassification,
    sectionVisibilityJson: (row.section_visibility_json ?? {}) as Record<string, boolean>,
    publishedVersionNumber: Number(row.published_version_number),
    seoMetaJson: (row.seo_meta_json ?? {}) as Record<string, unknown>,
    revisionId: String(row.revision_id),
    revisionNumber: Number(row.revision_number),
    bodyAstJson: (row.body_ast_json ?? {}) as Record<string, unknown>,
    payloadHash: String(row.payload_hash),
    publishedAtUtc: rawDate instanceof Date ? rawDate.toISOString() : String(rawDate),
  };
}

function mapPublishedMediaRow(row: Record<string, unknown>): PublishedMediaRecord {
  return {
    mediaAssetId: String(row.media_asset_id),
    objectKey: String(row.object_key),
    bucketScope: 'public_cdn',
    mediaKind: String(row.media_kind) as 'image' | 'pdf',
    mimeType: String(row.mime_type) as MediaMimeType,
    byteSize: Number(row.byte_size),
    width: row.width === null || row.width === undefined ? null : Number(row.width),
    height: row.height === null || row.height === undefined ? null : Number(row.height),
    altText: String(row.alt_text ?? ''),
    caption: String(row.caption ?? ''),
    sha256Hash: String(row.sha256_hash),
  };
}

const CONTENT_PROJECTION_COLUMNS = `content_item_id, content_type, slug, classification, section_visibility_json, published_version_number, seo_meta_json, revision_id, revision_number, body_ast_json, payload_hash, published_at_utc`;

const MEDIA_PROJECTION_COLUMNS = `media_asset_id, object_key, bucket_scope, media_kind, mime_type, byte_size, width, height, alt_text, caption, sha256_hash`;

export async function getPublishedContentBySlug(
  reader: PublicReaderExecutor,
  contentType: ContentType,
  slug: string,
): Promise<PublishedContentRecord | null> {
  const res = await reader.query<Record<string, unknown>>(
    `SELECT ${CONTENT_PROJECTION_COLUMNS}
     FROM public.public_published_content_v
     WHERE content_type = $1 AND slug = $2
     LIMIT 1`,
    [contentType, slug.trim().toLowerCase()],
  );
  return res.rows[0] ? mapPublishedContentRow(res.rows[0]) : null;
}

export async function listPublishedContentByType(
  reader: PublicReaderExecutor,
  contentType: ContentType,
): Promise<PublishedContentRecord[]> {
  const res = await reader.query<Record<string, unknown>>(
    `SELECT ${CONTENT_PROJECTION_COLUMNS}
     FROM public.public_published_content_v
     WHERE content_type = $1
     ORDER BY published_at_utc DESC, slug ASC`,
    [contentType],
  );
  return res.rows.map(mapPublishedContentRow);
}

export async function getPublishedMediaById(
  reader: PublicReaderExecutor,
  mediaAssetId: string,
): Promise<PublishedMediaRecord | null> {
  const res = await reader.query<Record<string, unknown>>(
    `SELECT ${MEDIA_PROJECTION_COLUMNS}
     FROM public.public_published_media_v
     WHERE media_asset_id = $1
     LIMIT 1`,
    [mediaAssetId],
  );
  return res.rows[0] ? mapPublishedMediaRow(res.rows[0]) : null;
}

export async function listPublishedMedia(
  reader: PublicReaderExecutor,
): Promise<PublishedMediaRecord[]> {
  const res = await reader.query<Record<string, unknown>>(
    `SELECT ${MEDIA_PROJECTION_COLUMNS}
     FROM public.public_published_media_v
     ORDER BY media_asset_id ASC`,
  );
  return res.rows.map(mapPublishedMediaRow);
}
