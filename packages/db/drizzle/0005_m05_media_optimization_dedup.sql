CREATE TABLE IF NOT EXISTS "media_objects" (
	"id" text PRIMARY KEY NOT NULL,
	"env_prefix" text NOT NULL,
	"object_key" text NOT NULL,
	"sha256_hash" text NOT NULL,
	"bucket_scope" text DEFAULT 'private' NOT NULL,
	"media_kind" text NOT NULL,
	"mime_type" text NOT NULL,
	"byte_size" integer NOT NULL,
	"status" text DEFAULT 'ready' NOT NULL,
	"created_at_utc" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at_utc" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "media_objects_env_prefix_check" CHECK ("env_prefix" IN ('development', 'preview', 'staging', 'production', 'test')),
	CONSTRAINT "media_objects_bucket_scope_check" CHECK ("bucket_scope" IN ('private', 'public_cdn')),
	CONSTRAINT "media_objects_kind_check" CHECK ("media_kind" IN ('image', 'pdf')),
	CONSTRAINT "media_objects_mime_check" CHECK (("media_kind" = 'image' AND "mime_type" IN ('image/png', 'image/jpeg', 'image/webp', 'image/avif')) OR ("media_kind" = 'pdf' AND "mime_type" = 'application/pdf')),
	CONSTRAINT "media_objects_size_cap_check" CHECK ("byte_size" > 0 AND (("media_kind" = 'image' AND "byte_size" <= 5242880) OR ("media_kind" = 'pdf' AND "byte_size" <= 10485760))),
	CONSTRAINT "media_objects_hash_check" CHECK ("sha256_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "media_objects_status_check" CHECK ("status" IN ('ready', 'orphan_pending', 'deleted'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "media_objects_object_key_unique_idx" ON "media_objects" USING btree ("object_key");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "media_objects_env_sha_ready_uidx" ON "media_objects" USING btree ("env_prefix","sha256_hash") WHERE "status" = 'ready';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "media_objects_status_idx" ON "media_objects" USING btree ("status");
--> statement-breakpoint
ALTER TABLE "media_assets" ADD COLUMN IF NOT EXISTS "media_object_id" text REFERENCES "media_objects"("id") ON DELETE RESTRICT;
--> statement-breakpoint
ALTER TABLE "media_assets" ADD COLUMN IF NOT EXISTS "original_byte_size" integer;
--> statement-breakpoint
ALTER TABLE "media_assets" ADD COLUMN IF NOT EXISTS "original_mime_type" text;
--> statement-breakpoint
ALTER TABLE "media_assets" ADD COLUMN IF NOT EXISTS "source_sha256_hash" text;
--> statement-breakpoint
ALTER TABLE "media_assets" ADD COLUMN IF NOT EXISTS "optimization_profile" text;
--> statement-breakpoint
ALTER TABLE "media_assets" ADD COLUMN IF NOT EXISTS "staging_object_key" text;
--> statement-breakpoint
ALTER TABLE "media_assets" ADD COLUMN IF NOT EXISTS "last_error_code" text;
--> statement-breakpoint
DROP INDEX IF EXISTS "media_assets_object_key_unique_idx";
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "media_assets_object_key_idx" ON "media_assets" USING btree ("object_key");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "media_assets_media_object_idx" ON "media_assets" USING btree ("media_object_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "media_assets_source_sha256_idx" ON "media_assets" USING btree ("source_sha256_hash");
--> statement-breakpoint
ALTER TABLE "media_assets" DROP CONSTRAINT IF EXISTS "media_assets_size_cap_check";
--> statement-breakpoint
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_size_cap_check" CHECK ("byte_size" > 0 AND (("media_kind" = 'image' AND "byte_size" <= 5242880) OR ("media_kind" = 'pdf' AND "byte_size" <= 10485760)));
--> statement-breakpoint
ALTER TABLE "media_assets" DROP CONSTRAINT IF EXISTS "media_assets_orig_size_cap_check";
--> statement-breakpoint
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_orig_size_cap_check" CHECK ("original_byte_size" IS NULL OR ("original_byte_size" > 0 AND (("media_kind" = 'image' AND "original_byte_size" <= 5242880) OR ("media_kind" = 'pdf' AND "original_byte_size" <= 10485760))));
--> statement-breakpoint
ALTER TABLE "media_assets" DROP CONSTRAINT IF EXISTS "media_assets_source_hash_check";
--> statement-breakpoint
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_source_hash_check" CHECK ("source_sha256_hash" IS NULL OR "source_sha256_hash" ~ '^[0-9a-f]{64}$');
