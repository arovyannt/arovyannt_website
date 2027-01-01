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
 * S3-compatible media metadata and cross-revision reference tracking (D-41, 04-S06, 12-M06).
 * Binary objects live strictly in object storage (Cloudflare R2 intended; zero DB BLOBs).
 * Images <= 10 MB, PDFs <= 15 MB, arbitrary SVGs and video excluded.
 */

export const mediaAssets = pgTable(
  'media_assets',
  {
    id: text('id').primaryKey(),
    objectKey: text('object_key').notNull(),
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
    uniqueIndex('media_assets_object_key_unique_idx').on(table.objectKey),
    index('media_assets_status_visibility_idx').on(table.status, table.visibility),
    index('media_assets_sha256_idx').on(table.sha256Hash),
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
    // Enforces 10 MB image cap and 15 MB PDF cap (D-41).
    check(
      'media_assets_size_cap_check',
      sql`${table.byteSize} > 0 AND ((${table.mediaKind} = 'image' AND ${table.byteSize} <= 10485760) OR (${table.mediaKind} = 'pdf' AND ${table.byteSize} <= 15728640))`,
    ),
    check('media_assets_hash_check', sql`${table.sha256Hash} ~ '^[0-9a-f]{64}$'`),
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
