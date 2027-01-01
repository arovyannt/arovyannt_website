import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { users } from './auth';
import { contentRevisions } from './cms';

/**
 * S3-compatible media metadata, deduplicated physical objects, and cross-revision references
 * (D-33, D-41, 04-S06, 12-M06).
 * Binary objects live strictly in private object storage (Cloudflare R2; zero DB BLOBs).
 * Source limits: Images <= 5 MB, PDFs <= 10 MB; arbitrary SVGs and video excluded.
 */

export const mediaObjects = pgTable(
  'media_objects',
  {
    id: text('id').primaryKey(),
    envPrefix: text('env_prefix', {
      enum: ['development', 'preview', 'staging', 'production', 'test'],
    }).notNull(),
    objectKey: text('object_key').notNull(),
    sha256Hash: text('sha256_hash').notNull(),
    bucketScope: text('bucket_scope', { enum: ['private', 'public_cdn'] })
      .notNull()
      .default('private'),
    mediaKind: text('media_kind', { enum: ['image', 'pdf'] }).notNull(),
    mimeType: text('mime_type', {
      enum: ['image/png', 'image/jpeg', 'image/webp', 'image/avif', 'application/pdf'],
    }).notNull(),
    byteSize: integer('byte_size').notNull(),
    status: text('status', {
      enum: ['ready', 'orphan_pending', 'deleted'],
    })
      .notNull()
      .default('ready'),
    createdAtUtc: timestamp('created_at_utc', { withTimezone: true }).notNull().defaultNow(),
    updatedAtUtc: timestamp('updated_at_utc', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('media_objects_object_key_unique_idx').on(table.objectKey),
    uniqueIndex('media_objects_env_sha_ready_uidx')
      .on(table.envPrefix, table.sha256Hash)
      .where(sql`${table.status} = 'ready'`),
    index('media_objects_status_idx').on(table.status),
    check(
      'media_objects_env_prefix_check',
      sql`${table.envPrefix} IN ('development', 'preview', 'staging', 'production', 'test')`,
    ),
    check(
      'media_objects_bucket_scope_check',
      sql`${table.bucketScope} IN ('private', 'public_cdn')`,
    ),
    check('media_objects_kind_check', sql`${table.mediaKind} IN ('image', 'pdf')`),
    check(
      'media_objects_mime_check',
      sql`(${table.mediaKind} = 'image' AND ${table.mimeType} IN ('image/png', 'image/jpeg', 'image/webp', 'image/avif')) OR (${table.mediaKind} = 'pdf' AND ${table.mimeType} = 'application/pdf')`,
    ),
    check(
      'media_objects_size_cap_check',
      sql`${table.byteSize} > 0 AND ((${table.mediaKind} = 'image' AND ${table.byteSize} <= 5242880) OR (${table.mediaKind} = 'pdf' AND ${table.byteSize} <= 10485760))`,
    ),
    check('media_objects_hash_check', sql`${table.sha256Hash} ~ '^[0-9a-f]{64}$'`),
    check(
      'media_objects_status_check',
      sql`${table.status} IN ('ready', 'orphan_pending', 'deleted')`,
    ),
  ],
);

export const mediaAssets = pgTable(
  'media_assets',
  {
    id: text('id').primaryKey(),
    objectKey: text('object_key').notNull(),
    mediaObjectId: text('media_object_id').references(() => mediaObjects.id, {
      onDelete: 'restrict',
    }),
    envPrefix: text('env_prefix', {
      enum: ['development', 'preview', 'staging', 'production', 'test'],
    }).notNull(),
    bucketScope: text('bucket_scope', { enum: ['private', 'public_cdn'] })
      .notNull()
      .default('private'),
    mediaKind: text('media_kind', { enum: ['image', 'pdf'] }).notNull(),
    mimeType: text('mime_type', {
      enum: ['image/png', 'image/jpeg', 'image/webp', 'image/avif', 'application/pdf'],
    }).notNull(),
    byteSize: integer('byte_size').notNull(),
    originalByteSize: integer('original_byte_size'),
    originalMimeType: text('original_mime_type'),
    sourceSha256Hash: text('source_sha256_hash'),
    optimizationProfile: text('optimization_profile'),
    stagingObjectKey: text('staging_object_key'),
    lastErrorCode: text('last_error_code'),
    sha256Hash: text('sha256_hash').notNull(),
    width: integer('width'),
    height: integer('height'),
    altText: text('alt_text').notNull().default(''),
    caption: text('caption').notNull().default(''),
    visibility: text('visibility', { enum: ['private', 'public'] })
      .notNull()
      .default('private'),
    status: text('status', {
      enum: ['uploading', 'ready', 'quarantined', 'orphan_pending', 'deleted'],
    })
      .notNull()
      .default('uploading'),
    orphanEligibleAtUtc: timestamp('orphan_eligible_at_utc', { withTimezone: true }),
    uploadedByUserId: text('uploaded_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // Non-unique: multiple logical assets may share one deduplicated physical media_objects row.
    index('media_assets_object_key_idx').on(table.objectKey),
    index('media_assets_media_object_idx').on(table.mediaObjectId),
    index('media_assets_status_visibility_idx').on(table.status, table.visibility),
    index('media_assets_sha256_idx').on(table.sha256Hash),
    index('media_assets_source_sha256_idx').on(table.sourceSha256Hash),
    index('media_assets_orphan_idx').on(table.status, table.orphanEligibleAtUtc),
    check(
      'media_assets_env_prefix_check',
      sql`${table.envPrefix} IN ('development', 'preview', 'staging', 'production', 'test')`,
    ),
    check(
      'media_assets_bucket_scope_check',
      sql`${table.bucketScope} IN ('private', 'public_cdn')`,
    ),
    check('media_assets_kind_check', sql`${table.mediaKind} IN ('image', 'pdf')`),
    // Excludes SVG and video at the database constraint layer (D-41).
    check(
      'media_assets_mime_check',
      sql`(${table.mediaKind} = 'image' AND ${table.mimeType} IN ('image/png', 'image/jpeg', 'image/webp', 'image/avif')) OR (${table.mediaKind} = 'pdf' AND ${table.mimeType} = 'application/pdf')`,
    ),
    // Enforces revised 5 MB image cap and 10 MB PDF cap.
    check(
      'media_assets_size_cap_check',
      sql`${table.byteSize} > 0 AND ((${table.mediaKind} = 'image' AND ${table.byteSize} <= 5242880) OR (${table.mediaKind} = 'pdf' AND ${table.byteSize} <= 10485760))`,
    ),
    check(
      'media_assets_orig_size_cap_check',
      sql`${table.originalByteSize} IS NULL OR (${table.originalByteSize} > 0 AND ((${table.mediaKind} = 'image' AND ${table.originalByteSize} <= 5242880) OR (${table.mediaKind} = 'pdf' AND ${table.originalByteSize} <= 10485760)))`,
    ),
    check('media_assets_hash_check', sql`${table.sha256Hash} ~ '^[0-9a-f]{64}$'`),
    check(
      'media_assets_source_hash_check',
      sql`${table.sourceSha256Hash} IS NULL OR ${table.sourceSha256Hash} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'media_assets_dimensions_check',
      sql`(${table.width} IS NULL OR ${table.width} >= 1) AND (${table.height} IS NULL OR ${table.height} >= 1)`,
    ),
    check('media_assets_visibility_check', sql`${table.visibility} IN ('private', 'public')`),
    check(
      'media_assets_status_check',
      sql`${table.status} IN ('uploading', 'ready', 'quarantined', 'orphan_pending', 'deleted')`,
    ),
  ],
);

export const contentMediaRefs = pgTable(
  'content_media_refs',
  {
    id: text('id').primaryKey(),
    // ON DELETE RESTRICT prevents deleting media referenced by any draft, published, or retained version.
    mediaAssetId: text('media_asset_id')
      .notNull()
      .references(() => mediaAssets.id, { onDelete: 'restrict' }),
    contentItemId: text('content_item_id').notNull(),
    revisionId: text('revision_id').notNull(),
    refRole: text('ref_role', { enum: ['body', 'cover', 'og', 'document'] }).notNull(),
    isActivePin: boolean('is_active_pin').notNull().default(true),
    createdAtUtc: timestamp('created_at_utc', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('content_media_refs_unique_idx').on(
      table.mediaAssetId,
      table.revisionId,
      table.refRole,
    ),
    index('content_media_refs_asset_idx').on(table.mediaAssetId),
    index('content_media_refs_item_idx').on(table.contentItemId),
    index('content_media_refs_revision_idx').on(table.revisionId),
    // Guarantees media ref pairs a revision with its owning content_item.
    foreignKey({
      name: 'content_media_refs_item_rev_fk',
      columns: [table.contentItemId, table.revisionId],
      foreignColumns: [contentRevisions.contentItemId, contentRevisions.id],
    }).onDelete('cascade'),
    check(
      'content_media_refs_role_check',
      sql`${table.refRole} IN ('body', 'cover', 'og', 'document')`,
    ),
  ],
);
