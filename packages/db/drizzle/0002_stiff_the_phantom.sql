CREATE TABLE "content_approval_decisions" (
	"id" text PRIMARY KEY NOT NULL,
	"request_id" text NOT NULL,
	"reviewer_user_id" text NOT NULL,
	"bound_payload_hash" text NOT NULL,
	"decision" text NOT NULL,
	"comment" text DEFAULT '' NOT NULL,
	"created_at_utc" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "content_approval_decisions_hash_check" CHECK ("content_approval_decisions"."bound_payload_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "content_approval_decisions_type_check" CHECK ("content_approval_decisions"."decision" IN ('approve', 'reject', 'request_changes'))
);
--> statement-breakpoint
CREATE TABLE "content_approval_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"content_item_id" text NOT NULL,
	"revision_id" text NOT NULL,
	"bound_payload_hash" text NOT NULL,
	"classification" text NOT NULL,
	"linked_governance_request_id" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"requested_by_user_id" text NOT NULL,
	"urgent_bypass_used" boolean DEFAULT false NOT NULL,
	"urgent_bypass_reason" text,
	"urgent_ack_phrase" text,
	"created_at_utc" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at_utc" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "content_approval_requests_id_hash_unique" UNIQUE("id","bound_payload_hash"),
	CONSTRAINT "content_approval_requests_hash_check" CHECK ("content_approval_requests"."bound_payload_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "content_approval_requests_classification_check" CHECK ("content_approval_requests"."classification" IN ('ordinary', 'legal', 'critical')),
	CONSTRAINT "content_approval_requests_status_check" CHECK ("content_approval_requests"."status" IN ('pending', 'changes_requested', 'approved', 'rejected', 'invalidated', 'published', 'cancelled')),
	CONSTRAINT "content_approval_requests_no_legal_bypass_check" CHECK (NOT ("content_approval_requests"."urgent_bypass_used" = true AND "content_approval_requests"."classification" IN ('legal', 'critical'))),
	CONSTRAINT "content_approval_requests_legal_requires_gov_check" CHECK ("content_approval_requests"."classification" = 'ordinary' OR "content_approval_requests"."linked_governance_request_id" IS NOT NULL),
	CONSTRAINT "content_approval_requests_urgent_ack_check" CHECK ("content_approval_requests"."urgent_bypass_used" = false OR ("content_approval_requests"."urgent_ack_phrase" IS NOT NULL AND "content_approval_requests"."urgent_ack_phrase" = 'I AM RESPONSIBLE' AND "content_approval_requests"."urgent_bypass_reason" IS NOT NULL AND char_length(btrim("content_approval_requests"."urgent_bypass_reason")) >= 10))
);
--> statement-breakpoint
CREATE TABLE "content_items" (
	"id" text PRIMARY KEY NOT NULL,
	"content_type" text NOT NULL,
	"slug" text NOT NULL,
	"classification" text DEFAULT 'ordinary' NOT NULL,
	"section_visibility_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"current_published_revision_id" text,
	"published_version_number" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"seo_meta_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_by_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "content_items_id_classification_unique" UNIQUE("id","classification"),
	CONSTRAINT "content_items_type_check" CHECK ("content_items"."content_type" IN ('homepage', 'service_category', 'service', 'product', 'insight', 'about_leadership', 'legal_policy', 'site_navigation', 'seo_global')),
	CONSTRAINT "content_items_slug_lower_check" CHECK ("content_items"."slug" = lower("content_items"."slug")),
	CONSTRAINT "content_items_slug_format_check" CHECK ("content_items"."slug" ~ '^[a-z0-9][a-z0-9-]*$'),
	CONSTRAINT "content_items_classification_check" CHECK ("content_items"."classification" IN ('ordinary', 'legal', 'critical')),
	CONSTRAINT "content_items_legal_classification_check" CHECK ("content_items"."content_type" <> 'legal_policy' OR "content_items"."classification" IN ('legal', 'critical')),
	CONSTRAINT "content_items_status_check" CHECK ("content_items"."status" IN ('draft', 'in_review', 'changes_requested', 'approved', 'scheduled', 'published', 'unpublished', 'archived')),
	CONSTRAINT "content_items_published_requires_rev_check" CHECK ("content_items"."status" <> 'published' OR "content_items"."current_published_revision_id" IS NOT NULL),
	CONSTRAINT "content_items_pub_version_check" CHECK ("content_items"."published_version_number" >= 0),
	CONSTRAINT "content_items_version_check" CHECK ("content_items"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "content_revisions" (
	"id" text PRIMARY KEY NOT NULL,
	"content_item_id" text NOT NULL,
	"revision_number" integer NOT NULL,
	"is_published_snapshot" boolean DEFAULT false NOT NULL,
	"body_ast_json" jsonb NOT NULL,
	"section_visibility_snapshot_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"seo_snapshot_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"payload_hash" text NOT NULL,
	"change_summary" text DEFAULT '' NOT NULL,
	"author_id" text,
	"published_at_utc" timestamp with time zone,
	"pruned_at_utc" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "content_revisions_item_id_unique" UNIQUE("content_item_id","id"),
	CONSTRAINT "content_revisions_item_id_hash_unique" UNIQUE("content_item_id","id","payload_hash"),
	CONSTRAINT "content_revisions_rev_number_check" CHECK ("content_revisions"."revision_number" >= 1),
	CONSTRAINT "content_revisions_version_check" CHECK ("content_revisions"."version" >= 1),
	CONSTRAINT "content_revisions_hash_format_check" CHECK ("content_revisions"."payload_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "content_schedules" (
	"id" text PRIMARY KEY NOT NULL,
	"content_item_id" text NOT NULL,
	"revision_id" text NOT NULL,
	"bound_payload_hash" text NOT NULL,
	"scheduled_for_utc" timestamp with time zone NOT NULL,
	"display_timezone" text DEFAULT 'Asia/Kolkata' NOT NULL,
	"reminder_minutes_before" integer DEFAULT 60 NOT NULL,
	"schedule_version" integer DEFAULT 1 NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"job_id" text,
	"created_by_user_id" text NOT NULL,
	"created_at_utc" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at_utc" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "content_schedules_hash_check" CHECK ("content_schedules"."bound_payload_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "content_schedules_reminder_check" CHECK ("content_schedules"."reminder_minutes_before" >= 0),
	CONSTRAINT "content_schedules_version_check" CHECK ("content_schedules"."schedule_version" >= 1),
	CONSTRAINT "content_schedules_status_check" CHECK ("content_schedules"."status" IN ('pending', 'executed', 'cancelled', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "legal_content_versions" (
	"id" text PRIMARY KEY NOT NULL,
	"content_item_id" text NOT NULL,
	"previous_version_id" text,
	"version_label" text NOT NULL,
	"effective_at_utc" timestamp with time zone NOT NULL,
	"body_ast_json" jsonb NOT NULL,
	"content_hash" text NOT NULL,
	"approval_request_id" text NOT NULL,
	"published_by_user_id" text NOT NULL,
	"published_at_utc" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "legal_content_versions_item_id_unique" UNIQUE("content_item_id","id"),
	CONSTRAINT "legal_content_versions_hash_format_check" CHECK ("legal_content_versions"."content_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "content_media_refs" (
	"id" text PRIMARY KEY NOT NULL,
	"media_asset_id" text NOT NULL,
	"content_item_id" text NOT NULL,
	"revision_id" text NOT NULL,
	"ref_role" text NOT NULL,
	"is_active_pin" boolean DEFAULT true NOT NULL,
	"created_at_utc" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "content_media_refs_role_check" CHECK ("content_media_refs"."ref_role" IN ('body', 'cover', 'og', 'document'))
);
--> statement-breakpoint
CREATE TABLE "media_assets" (
	"id" text PRIMARY KEY NOT NULL,
	"object_key" text NOT NULL,
	"env_prefix" text NOT NULL,
	"bucket_scope" text DEFAULT 'private' NOT NULL,
	"media_kind" text NOT NULL,
	"mime_type" text NOT NULL,
	"byte_size" integer NOT NULL,
	"sha256_hash" text NOT NULL,
	"width" integer,
	"height" integer,
	"alt_text" text DEFAULT '' NOT NULL,
	"caption" text DEFAULT '' NOT NULL,
	"visibility" text DEFAULT 'private' NOT NULL,
	"status" text DEFAULT 'uploading' NOT NULL,
	"orphan_eligible_at_utc" timestamp with time zone,
	"uploaded_by_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "media_assets_env_prefix_check" CHECK ("media_assets"."env_prefix" IN ('development', 'preview', 'staging', 'production', 'test')),
	CONSTRAINT "media_assets_bucket_scope_check" CHECK ("media_assets"."bucket_scope" IN ('private', 'public_cdn')),
	CONSTRAINT "media_assets_kind_check" CHECK ("media_assets"."media_kind" IN ('image', 'pdf')),
	CONSTRAINT "media_assets_mime_check" CHECK (("media_assets"."media_kind" = 'image' AND "media_assets"."mime_type" IN ('image/png', 'image/jpeg', 'image/webp', 'image/avif')) OR ("media_assets"."media_kind" = 'pdf' AND "media_assets"."mime_type" = 'application/pdf')),
	CONSTRAINT "media_assets_size_cap_check" CHECK ("media_assets"."byte_size" > 0 AND (("media_assets"."media_kind" = 'image' AND "media_assets"."byte_size" <= 10485760) OR ("media_assets"."media_kind" = 'pdf' AND "media_assets"."byte_size" <= 15728640))),
	CONSTRAINT "media_assets_hash_check" CHECK ("media_assets"."sha256_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "media_assets_dimensions_check" CHECK (("media_assets"."width" IS NULL OR "media_assets"."width" >= 1) AND ("media_assets"."height" IS NULL OR "media_assets"."height" >= 1)),
	CONSTRAINT "media_assets_visibility_check" CHECK ("media_assets"."visibility" IN ('private', 'public')),
	CONSTRAINT "media_assets_status_check" CHECK ("media_assets"."status" IN ('uploading', 'ready', 'quarantined', 'orphan_pending', 'deleted'))
);
--> statement-breakpoint
CREATE TABLE "background_jobs" (
	"id" text PRIMARY KEY NOT NULL,
	"idempotency_key" text NOT NULL,
	"job_type" text NOT NULL,
	"env_marker" text NOT NULL,
	"payload_json" jsonb NOT NULL,
	"run_after_utc" timestamp with time zone DEFAULT now() NOT NULL,
	"locked_at_utc" timestamp with time zone,
	"lease_expires_at_utc" timestamp with time zone,
	"locked_by" text,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 5 NOT NULL,
	"schedule_version" integer DEFAULT 1 NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"last_error_redacted" text,
	"created_at_utc" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at_utc" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "background_jobs_type_check" CHECK ("background_jobs"."job_type" IN ('content.publish_scheduled', 'content.publish_reminder', 'subscription.renewal_reminder', 'notification.dispatch_retry', 'cache.invalidate_public', 'cache.maintenance_sweep', 'health.nightly_check', 'media.orphan_scan')),
	CONSTRAINT "background_jobs_status_check" CHECK ("background_jobs"."status" IN ('queued', 'running', 'succeeded', 'failed', 'dead_letter', 'cancelled_stale')),
	CONSTRAINT "background_jobs_attempt_count_check" CHECK ("background_jobs"."attempt_count" >= 0),
	CONSTRAINT "background_jobs_max_attempts_check" CHECK ("background_jobs"."max_attempts" >= 1 AND "background_jobs"."max_attempts" <= 20),
	CONSTRAINT "background_jobs_schedule_version_check" CHECK ("background_jobs"."schedule_version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "cache_invalidation_events" (
	"id" text PRIMARY KEY NOT NULL,
	"event_id" text NOT NULL,
	"content_item_id" text,
	"revision_version" integer DEFAULT 0 NOT NULL,
	"tags_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"paths_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"urgency" text DEFAULT 'immediate' NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"last_error_redacted" text,
	"created_at_utc" timestamp with time zone DEFAULT now() NOT NULL,
	"applied_at_utc" timestamp with time zone,
	CONSTRAINT "cache_invalidation_rev_check" CHECK ("cache_invalidation_events"."revision_version" >= 0),
	CONSTRAINT "cache_invalidation_attempts_check" CHECK ("cache_invalidation_events"."attempt_count" >= 0),
	CONSTRAINT "cache_invalidation_urgency_check" CHECK ("cache_invalidation_events"."urgency" IN ('immediate', 'swr')),
	CONSTRAINT "cache_invalidation_status_check" CHECK ("cache_invalidation_events"."status" IN ('pending', 'applied', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "job_attempts" (
	"id" text PRIMARY KEY NOT NULL,
	"job_id" text NOT NULL,
	"attempt_number" integer NOT NULL,
	"started_at_utc" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at_utc" timestamp with time zone,
	"duration_ms" integer,
	"outcome" text NOT NULL,
	"error_summary_redacted" text,
	CONSTRAINT "job_attempts_number_check" CHECK ("job_attempts"."attempt_number" >= 1),
	CONSTRAINT "job_attempts_duration_check" CHECK ("job_attempts"."duration_ms" IS NULL OR "job_attempts"."duration_ms" >= 0),
	CONSTRAINT "job_attempts_outcome_check" CHECK ("job_attempts"."outcome" IN ('succeeded', 'failed', 'timed_out', 'cancelled_stale'))
);
--> statement-breakpoint
CREATE TABLE "outbox_events" (
	"id" text PRIMARY KEY NOT NULL,
	"event_id" text NOT NULL,
	"aggregate_type" text NOT NULL,
	"aggregate_id" text NOT NULL,
	"event_type" text NOT NULL,
	"env_marker" text NOT NULL,
	"payload_json" jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_at_utc" timestamp with time zone DEFAULT now() NOT NULL,
	"dispatched_at_utc" timestamp with time zone,
	CONSTRAINT "outbox_events_status_check" CHECK ("outbox_events"."status" IN ('pending', 'dispatched', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "subscription_reminders" (
	"id" text PRIMARY KEY NOT NULL,
	"subscription_id" text NOT NULL,
	"renewal_cycle_anchor_utc" timestamp with time zone NOT NULL,
	"offset_code" text NOT NULL,
	"channel" text NOT NULL,
	"due_at_utc" timestamp with time zone NOT NULL,
	"dedup_key" text NOT NULL,
	"status" text DEFAULT 'scheduled' NOT NULL,
	"job_id" text,
	"sent_at_utc" timestamp with time zone,
	"created_at_utc" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subscription_reminders_channel_check" CHECK ("subscription_reminders"."channel" IN ('in_app', 'email', 'telegram')),
	CONSTRAINT "subscription_reminders_status_check" CHECK ("subscription_reminders"."status" IN ('scheduled', 'sent', 'cancelled_recalc', 'failed', 'suppressed'))
);
--> statement-breakpoint
CREATE TABLE "vendor_renewal_history" (
	"id" text PRIMARY KEY NOT NULL,
	"subscription_id" text NOT NULL,
	"renewed_at_utc" timestamp with time zone NOT NULL,
	"period_start_utc" timestamp with time zone NOT NULL,
	"period_end_utc" timestamp with time zone NOT NULL,
	"amount_minor" integer NOT NULL,
	"currency" text DEFAULT 'INR' NOT NULL,
	"is_early_renewal" boolean DEFAULT false NOT NULL,
	"recorded_by_user_id" text,
	"note" text DEFAULT '' NOT NULL,
	"created_at_utc" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vendor_renewal_history_amount_check" CHECK ("vendor_renewal_history"."amount_minor" >= 0),
	CONSTRAINT "vendor_renewal_history_currency_check" CHECK ("vendor_renewal_history"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "vendor_renewal_history_period_check" CHECK ("vendor_renewal_history"."period_end_utc" > "vendor_renewal_history"."period_start_utc")
);
--> statement-breakpoint
CREATE TABLE "vendor_subscriptions" (
	"id" text PRIMARY KEY NOT NULL,
	"vendor_name" text NOT NULL,
	"service_name" text NOT NULL,
	"category" text NOT NULL,
	"billing_cycle" text NOT NULL,
	"amount_minor" integer NOT NULL,
	"currency" text DEFAULT 'INR' NOT NULL,
	"start_date_utc" timestamp with time zone NOT NULL,
	"next_renewal_at_utc" timestamp with time zone NOT NULL,
	"owner_user_id" text,
	"status" text DEFAULT 'active' NOT NULL,
	"reminder_offsets_json" jsonb DEFAULT '["1m","15d","7d","3d","2d","1d","0d","overdue_1d","overdue_2d","overdue_3d","overdue_weekly"]'::jsonb NOT NULL,
	"notes_non_sensitive" text DEFAULT '' NOT NULL,
	"created_at_utc" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at_utc" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vendor_subscriptions_category_check" CHECK ("vendor_subscriptions"."category" IN ('hosting', 'database', 'storage', 'email', 'domain', 'analytics', 'monitoring', 'tooling', 'other')),
	CONSTRAINT "vendor_subscriptions_cycle_check" CHECK ("vendor_subscriptions"."billing_cycle" IN ('monthly', 'quarterly', 'annual', 'custom')),
	CONSTRAINT "vendor_subscriptions_amount_check" CHECK ("vendor_subscriptions"."amount_minor" >= 0),
	CONSTRAINT "vendor_subscriptions_currency_check" CHECK ("vendor_subscriptions"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "vendor_subscriptions_status_check" CHECK ("vendor_subscriptions"."status" IN ('active', 'approaching', 'overdue', 'cancelled', 'expired'))
);
--> statement-breakpoint
CREATE TABLE "newsletter_consent_events" (
	"id" text PRIMARY KEY NOT NULL,
	"subscriber_id" text,
	"event_type" text NOT NULL,
	"source" text NOT NULL,
	"policy_version" text,
	"redacted_ip_hash" text,
	"occurred_at_utc" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "newsletter_consent_events_type_check" CHECK ("newsletter_consent_events"."event_type" IN ('opt_in_requested', 'confirmed', 'unsubscribed', 'suppressed', 'deleted'))
);
--> statement-breakpoint
CREATE TABLE "newsletter_deliveries" (
	"id" text PRIMARY KEY NOT NULL,
	"subscriber_id" text NOT NULL,
	"campaign_ref" text NOT NULL,
	"provider" text NOT NULL,
	"external_message_id" text,
	"status" text NOT NULL,
	"attempted_at_utc" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "newsletter_deliveries_status_check" CHECK ("newsletter_deliveries"."status" IN ('pending', 'sent', 'delivered', 'bounced', 'failed', 'suppressed'))
);
--> statement-breakpoint
CREATE TABLE "newsletter_subscribers" (
	"id" text PRIMARY KEY NOT NULL,
	"email_normalized" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"source" text DEFAULT 'admin_manual' NOT NULL,
	"confirm_token_hash" text,
	"unsubscribe_token_hash" text,
	"consented_at_utc" timestamp with time zone,
	"unsubscribed_at_utc" timestamp with time zone,
	"deleted_at_utc" timestamp with time zone,
	"suppression_reason" text,
	"created_at_utc" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at_utc" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "newsletter_subscribers_email_lower_check" CHECK ("newsletter_subscribers"."email_normalized" = lower("newsletter_subscribers"."email_normalized")),
	CONSTRAINT "newsletter_subscribers_status_check" CHECK ("newsletter_subscribers"."status" IN ('pending', 'active', 'unsubscribed', 'deleted'))
);
--> statement-breakpoint
CREATE TABLE "health_check_findings" (
	"id" text PRIMARY KEY NOT NULL,
	"run_id" text NOT NULL,
	"component" text NOT NULL,
	"status" text NOT NULL,
	"finding_summary" text NOT NULL,
	"corrective_action" text,
	"action_outcome" text DEFAULT 'none' NOT NULL,
	"unresolved" boolean DEFAULT false NOT NULL,
	"created_at_utc" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "health_check_findings_status_check" CHECK ("health_check_findings"."status" IN ('healthy', 'degraded', 'failed', 'unknown', 'unavailable')),
	CONSTRAINT "health_check_findings_action_outcome_check" CHECK ("health_check_findings"."action_outcome" IN ('none', 'succeeded', 'failed', 'skipped'))
);
--> statement-breakpoint
CREATE TABLE "health_check_runs" (
	"id" text PRIMARY KEY NOT NULL,
	"run_type" text NOT NULL,
	"env_marker" text NOT NULL,
	"overall_status" text NOT NULL,
	"started_at_utc" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at_utc" timestamp with time zone,
	"duration_ms" integer,
	"summary_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"triggered_by_user_id" text,
	CONSTRAINT "health_check_runs_type_check" CHECK ("health_check_runs"."run_type" IN ('nightly', 'on_demand', 'pre_maint', 'post_maint')),
	CONSTRAINT "health_check_runs_status_check" CHECK ("health_check_runs"."overall_status" IN ('healthy', 'degraded', 'failed', 'unknown', 'unavailable')),
	CONSTRAINT "health_check_runs_duration_check" CHECK ("health_check_runs"."duration_ms" IS NULL OR "health_check_runs"."duration_ms" >= 0)
);
--> statement-breakpoint
ALTER TABLE "content_approval_decisions" ADD CONSTRAINT "content_approval_decisions_reviewer_user_id_users_id_fk" FOREIGN KEY ("reviewer_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_approval_decisions" ADD CONSTRAINT "content_approval_decisions_req_hash_fk" FOREIGN KEY ("request_id","bound_payload_hash") REFERENCES "public"."content_approval_requests"("id","bound_payload_hash") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_approval_requests" ADD CONSTRAINT "content_approval_requests_linked_governance_request_id_approval_requests_id_fk" FOREIGN KEY ("linked_governance_request_id") REFERENCES "public"."approval_requests"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_approval_requests" ADD CONSTRAINT "content_approval_requests_requested_by_user_id_users_id_fk" FOREIGN KEY ("requested_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_approval_requests" ADD CONSTRAINT "content_approval_requests_item_class_fk" FOREIGN KEY ("content_item_id","classification") REFERENCES "public"."content_items"("id","classification") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_approval_requests" ADD CONSTRAINT "content_approval_requests_rev_hash_fk" FOREIGN KEY ("content_item_id","revision_id","bound_payload_hash") REFERENCES "public"."content_revisions"("content_item_id","id","payload_hash") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_items" ADD CONSTRAINT "content_items_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_items" ADD CONSTRAINT "content_items_pub_rev_fk" FOREIGN KEY ("id","current_published_revision_id") REFERENCES "public"."content_revisions"("content_item_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_revisions" ADD CONSTRAINT "content_revisions_content_item_id_content_items_id_fk" FOREIGN KEY ("content_item_id") REFERENCES "public"."content_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_revisions" ADD CONSTRAINT "content_revisions_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_schedules" ADD CONSTRAINT "content_schedules_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_schedules" ADD CONSTRAINT "content_schedules_rev_hash_fk" FOREIGN KEY ("content_item_id","revision_id","bound_payload_hash") REFERENCES "public"."content_revisions"("content_item_id","id","payload_hash") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "legal_content_versions" ADD CONSTRAINT "legal_content_versions_content_item_id_content_items_id_fk" FOREIGN KEY ("content_item_id") REFERENCES "public"."content_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "legal_content_versions" ADD CONSTRAINT "legal_content_versions_approval_request_id_approval_requests_id_fk" FOREIGN KEY ("approval_request_id") REFERENCES "public"."approval_requests"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "legal_content_versions" ADD CONSTRAINT "legal_content_versions_published_by_user_id_users_id_fk" FOREIGN KEY ("published_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "legal_content_versions" ADD CONSTRAINT "legal_content_versions_prev_item_fk" FOREIGN KEY ("content_item_id","previous_version_id") REFERENCES "public"."legal_content_versions"("content_item_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_media_refs" ADD CONSTRAINT "content_media_refs_media_asset_id_media_assets_id_fk" FOREIGN KEY ("media_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_media_refs" ADD CONSTRAINT "content_media_refs_item_rev_fk" FOREIGN KEY ("content_item_id","revision_id") REFERENCES "public"."content_revisions"("content_item_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_uploaded_by_user_id_users_id_fk" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cache_invalidation_events" ADD CONSTRAINT "cache_invalidation_events_content_item_id_content_items_id_fk" FOREIGN KEY ("content_item_id") REFERENCES "public"."content_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_attempts" ADD CONSTRAINT "job_attempts_job_id_background_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."background_jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_reminders" ADD CONSTRAINT "subscription_reminders_subscription_id_vendor_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."vendor_subscriptions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_renewal_history" ADD CONSTRAINT "vendor_renewal_history_subscription_id_vendor_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."vendor_subscriptions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_renewal_history" ADD CONSTRAINT "vendor_renewal_history_recorded_by_user_id_users_id_fk" FOREIGN KEY ("recorded_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_subscriptions" ADD CONSTRAINT "vendor_subscriptions_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "newsletter_consent_events" ADD CONSTRAINT "newsletter_consent_events_subscriber_id_newsletter_subscribers_id_fk" FOREIGN KEY ("subscriber_id") REFERENCES "public"."newsletter_subscribers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "newsletter_deliveries" ADD CONSTRAINT "newsletter_deliveries_subscriber_id_newsletter_subscribers_id_fk" FOREIGN KEY ("subscriber_id") REFERENCES "public"."newsletter_subscribers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "health_check_findings" ADD CONSTRAINT "health_check_findings_run_id_health_check_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."health_check_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "health_check_runs" ADD CONSTRAINT "health_check_runs_triggered_by_user_id_users_id_fk" FOREIGN KEY ("triggered_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "content_approval_decisions_unique_idx" ON "content_approval_decisions" USING btree ("request_id","reviewer_user_id","bound_payload_hash");--> statement-breakpoint
CREATE INDEX "content_approval_decisions_request_idx" ON "content_approval_decisions" USING btree ("request_id");--> statement-breakpoint
CREATE INDEX "content_approval_requests_item_status_idx" ON "content_approval_requests" USING btree ("content_item_id","status");--> statement-breakpoint
CREATE INDEX "content_approval_requests_revision_idx" ON "content_approval_requests" USING btree ("revision_id");--> statement-breakpoint
CREATE INDEX "content_approval_requests_gov_idx" ON "content_approval_requests" USING btree ("linked_governance_request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "content_items_type_slug_unique_idx" ON "content_items" USING btree ("content_type","slug");--> statement-breakpoint
CREATE INDEX "content_items_status_idx" ON "content_items" USING btree ("status");--> statement-breakpoint
CREATE INDEX "content_items_classification_idx" ON "content_items" USING btree ("classification");--> statement-breakpoint
CREATE INDEX "content_items_published_rev_idx" ON "content_items" USING btree ("current_published_revision_id");--> statement-breakpoint
CREATE UNIQUE INDEX "content_revisions_item_rev_unique_idx" ON "content_revisions" USING btree ("content_item_id","revision_number");--> statement-breakpoint
CREATE INDEX "content_revisions_retention_idx" ON "content_revisions" USING btree ("content_item_id","is_published_snapshot","published_at_utc");--> statement-breakpoint
CREATE INDEX "content_revisions_author_idx" ON "content_revisions" USING btree ("author_id");--> statement-breakpoint
CREATE INDEX "content_schedules_status_due_idx" ON "content_schedules" USING btree ("status","scheduled_for_utc");--> statement-breakpoint
CREATE INDEX "content_schedules_item_idx" ON "content_schedules" USING btree ("content_item_id");--> statement-breakpoint
CREATE INDEX "content_schedules_revision_idx" ON "content_schedules" USING btree ("revision_id");--> statement-breakpoint
CREATE UNIQUE INDEX "legal_content_versions_label_unique_idx" ON "legal_content_versions" USING btree ("content_item_id","version_label");--> statement-breakpoint
CREATE INDEX "legal_content_versions_item_published_idx" ON "legal_content_versions" USING btree ("content_item_id","published_at_utc");--> statement-breakpoint
CREATE INDEX "legal_content_versions_hash_idx" ON "legal_content_versions" USING btree ("content_hash");--> statement-breakpoint
CREATE INDEX "legal_content_versions_approval_idx" ON "legal_content_versions" USING btree ("approval_request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "content_media_refs_unique_idx" ON "content_media_refs" USING btree ("media_asset_id","revision_id","ref_role");--> statement-breakpoint
CREATE INDEX "content_media_refs_asset_idx" ON "content_media_refs" USING btree ("media_asset_id");--> statement-breakpoint
CREATE INDEX "content_media_refs_item_idx" ON "content_media_refs" USING btree ("content_item_id");--> statement-breakpoint
CREATE INDEX "content_media_refs_revision_idx" ON "content_media_refs" USING btree ("revision_id");--> statement-breakpoint
CREATE UNIQUE INDEX "media_assets_object_key_unique_idx" ON "media_assets" USING btree ("object_key");--> statement-breakpoint
CREATE INDEX "media_assets_status_visibility_idx" ON "media_assets" USING btree ("status","visibility");--> statement-breakpoint
CREATE INDEX "media_assets_sha256_idx" ON "media_assets" USING btree ("sha256_hash");--> statement-breakpoint
CREATE INDEX "media_assets_orphan_idx" ON "media_assets" USING btree ("status","orphan_eligible_at_utc");--> statement-breakpoint
CREATE UNIQUE INDEX "background_jobs_idempotency_unique_idx" ON "background_jobs" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "background_jobs_claim_idx" ON "background_jobs" USING btree ("status","run_after_utc");--> statement-breakpoint
CREATE INDEX "background_jobs_lease_idx" ON "background_jobs" USING btree ("lease_expires_at_utc");--> statement-breakpoint
CREATE INDEX "background_jobs_type_status_idx" ON "background_jobs" USING btree ("job_type","status");--> statement-breakpoint
CREATE UNIQUE INDEX "cache_invalidation_events_event_id_unique_idx" ON "cache_invalidation_events" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "cache_invalidation_events_status_idx" ON "cache_invalidation_events" USING btree ("status","created_at_utc");--> statement-breakpoint
CREATE INDEX "cache_invalidation_events_item_rev_idx" ON "cache_invalidation_events" USING btree ("content_item_id","revision_version");--> statement-breakpoint
CREATE UNIQUE INDEX "job_attempts_job_number_unique_idx" ON "job_attempts" USING btree ("job_id","attempt_number");--> statement-breakpoint
CREATE INDEX "job_attempts_job_idx" ON "job_attempts" USING btree ("job_id");--> statement-breakpoint
CREATE UNIQUE INDEX "outbox_events_event_id_unique_idx" ON "outbox_events" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "outbox_events_status_created_idx" ON "outbox_events" USING btree ("status","created_at_utc");--> statement-breakpoint
CREATE INDEX "outbox_events_aggregate_idx" ON "outbox_events" USING btree ("aggregate_type","aggregate_id");--> statement-breakpoint
CREATE UNIQUE INDEX "subscription_reminders_dedup_unique_idx" ON "subscription_reminders" USING btree ("dedup_key");--> statement-breakpoint
CREATE UNIQUE INDEX "subscription_reminders_occurrence_unique_idx" ON "subscription_reminders" USING btree ("subscription_id","renewal_cycle_anchor_utc","offset_code","channel");--> statement-breakpoint
CREATE INDEX "subscription_reminders_due_idx" ON "subscription_reminders" USING btree ("status","due_at_utc");--> statement-breakpoint
CREATE INDEX "vendor_renewal_history_sub_idx" ON "vendor_renewal_history" USING btree ("subscription_id","renewed_at_utc");--> statement-breakpoint
CREATE INDEX "vendor_subscriptions_status_renewal_idx" ON "vendor_subscriptions" USING btree ("status","next_renewal_at_utc");--> statement-breakpoint
CREATE INDEX "vendor_subscriptions_owner_idx" ON "vendor_subscriptions" USING btree ("owner_user_id");--> statement-breakpoint
CREATE INDEX "newsletter_consent_events_sub_idx" ON "newsletter_consent_events" USING btree ("subscriber_id","occurred_at_utc");--> statement-breakpoint
CREATE UNIQUE INDEX "newsletter_deliveries_sub_campaign_unique_idx" ON "newsletter_deliveries" USING btree ("subscriber_id","campaign_ref");--> statement-breakpoint
CREATE INDEX "newsletter_deliveries_status_idx" ON "newsletter_deliveries" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "newsletter_subscribers_email_unique_idx" ON "newsletter_subscribers" USING btree ("email_normalized");--> statement-breakpoint
CREATE UNIQUE INDEX "newsletter_subscribers_confirm_hash_unique_idx" ON "newsletter_subscribers" USING btree ("confirm_token_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "newsletter_subscribers_unsub_hash_unique_idx" ON "newsletter_subscribers" USING btree ("unsubscribe_token_hash");--> statement-breakpoint
CREATE INDEX "newsletter_subscribers_status_idx" ON "newsletter_subscribers" USING btree ("status");--> statement-breakpoint
CREATE INDEX "health_check_findings_run_idx" ON "health_check_findings" USING btree ("run_id");--> statement-breakpoint
CREATE INDEX "health_check_findings_unresolved_idx" ON "health_check_findings" USING btree ("unresolved","status");--> statement-breakpoint
CREATE INDEX "health_check_runs_started_idx" ON "health_check_runs" USING btree ("started_at_utc");--> statement-breakpoint
CREATE INDEX "health_check_runs_type_status_idx" ON "health_check_runs" USING btree ("run_type","overall_status");