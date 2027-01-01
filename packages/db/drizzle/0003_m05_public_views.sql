-- M05 Batch B1: Hardened published-only SQL views & minimal environment-marker reader function.
-- Security design:
--   - Views intentionally use owner execution (NOT security_invoker) so `arovyannt_public_reader`
--     reads ONLY published projections without holding SELECT on any base table.
--   - Both views enable `security_barrier = true` to prevent optimizer predicate pushdown leaks.
--   - Both views enforce identical publication eligibility (incl. non-null, non-future timestamp).
--   - `public_published_content_v` projects frozen per-revision snapshots (`seo_snapshot_json`,
--     `section_visibility_snapshot_json`, `body_ast_json`, `published_at_utc`) so unapproved draft
--     edits on `content_items` never leak while the current published version remains live.
--   - Item-identity columns (`content_type`, `slug`, `classification`, `published_version_number`)
--     and media descriptive columns (`alt_text`, `caption`) remain governed by Batch C app logic.
-- Requirement refs: 04-M02..04-M12, 04-S04..04-S07, D-36, D-38, D-40, D-41.

CREATE OR REPLACE VIEW public.public_published_content_v
WITH (security_barrier = true) AS
SELECT
  ci.id AS content_item_id,
  ci.content_type,
  ci.slug,
  ci.classification,
  cr.section_visibility_snapshot_json AS section_visibility_json,
  ci.published_version_number,
  cr.seo_snapshot_json AS seo_meta_json,
  cr.id AS revision_id,
  cr.revision_number,
  cr.body_ast_json,
  cr.payload_hash,
  cr.published_at_utc
FROM public.content_items ci
INNER JOIN public.content_revisions cr
  ON cr.id = ci.current_published_revision_id
 AND cr.content_item_id = ci.id
WHERE ci.status = 'published'
  AND cr.is_published_snapshot = true
  AND cr.pruned_at_utc IS NULL
  AND cr.published_at_utc IS NOT NULL
  AND cr.published_at_utc <= now();
--> statement-breakpoint
CREATE OR REPLACE VIEW public.public_published_media_v
WITH (security_barrier = true) AS
SELECT
  ma.id AS media_asset_id,
  ma.object_key,
  ma.bucket_scope,
  ma.media_kind,
  ma.mime_type,
  ma.byte_size,
  ma.width,
  ma.height,
  ma.alt_text,
  ma.caption,
  ma.sha256_hash
FROM public.media_assets ma
WHERE ma.visibility = 'public'
  AND ma.status = 'ready'
  AND ma.bucket_scope = 'public_cdn'
  AND EXISTS (
    SELECT 1
    FROM public.content_media_refs cmr
    INNER JOIN public.content_items ci
      ON ci.id = cmr.content_item_id
    INNER JOIN public.content_revisions cr
      ON cr.id = cmr.revision_id
     AND cr.content_item_id = ci.id
    WHERE cmr.media_asset_id = ma.id
      AND ci.status = 'published'
      AND ci.current_published_revision_id = cr.id
      AND cr.is_published_snapshot = true
      AND cr.pruned_at_utc IS NULL
      AND cr.published_at_utc IS NOT NULL
      AND cr.published_at_utc <= now()
  );
--> statement-breakpoint
REVOKE ALL ON TABLE public.public_published_content_v, public.public_published_media_v FROM PUBLIC;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.get_db_env_marker()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT value_json->>'appEnv'
  FROM public.app_settings
  WHERE key = 'environment.identity'
  LIMIT 1;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.get_db_env_marker() FROM PUBLIC;
