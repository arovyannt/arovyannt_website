# Database Schema, Invariants & Migration Procedures (M04 + M05 Batch B1)

Authoritative Drizzle schema lives under `packages/db/src/schema/`. Version-controlled forward-only migrations:

- **M04 baseline (24 tables):** `packages/db/drizzle/0000_empty_santa_claus.sql` + `packages/db/drizzle/0001_handy_blackheart.sql`
- **M05 Batch B1 additive schema (+20 tables → 44 total):** `packages/db/drizzle/0002_stiff_the_phantom.sql`
- **M05 Batch B1 published-only SQL views & marker function (+2 views):** `packages/db/drizzle/0003_m05_public_views.sql`

> [!NOTE]
> **Live database status (1 Jan 2027):** Migrations `0002_stiff_the_phantom.sql` + `0003_m05_public_views.sql`, hardened `roles-and-grants.sql`, and SQL-created `arovyannt_public_reader_dev` (`public-reader-grants.sql`) have been applied and security-validated against **Neon `development` (PostgreSQL 18.7)**. Neon **`preview`** and **`production`** remain **untouched** pending separate owner authorization.

## Table Groups

### 1. Identity, Sessions & MFA (`packages/db/src/schema/auth.ts`)

- `users`: canonical lowercase email (`UNIQUE` + `CHECK email = lower(email)`), `status IN ('active','suspended')`, `two_factor_enabled`, UTC activity/reauth timestamps.
- `sessions`: SHA-256-hashed `token` (`UNIQUE`), `expires_at`, server-enforced `mfa_verified_at`, `last_active_at`, `locked_at`, `fresh_until`.
- `accounts`: Better Auth provider links (`UNIQUE (provider_id, account_id)`), scrypt password hashes.
- `verifications`: short-lived single-use verification & password-reset token hashes.
- `two_factor`: AES-256-GCM encrypted TOTP secrets (`enc:v1:...`), `last_used_totp_step` replay guard, `failed_verification_count >= 0`, `locked_until`.
- `mfa_recovery_codes`: non-reversible salted SHA-256 code hashes (`UNIQUE`), atomic single-use `used_at`.

### 2. Access Control & RBAC (`packages/db/src/schema/access.ts`)

- `roles` (5 explicit roles: `super_administrator`, `director`, `administrator`, `content_manager`, `viewer`), `permissions` (23 keys incl. `content:read`/`content:write`), `role_permissions`, `user_roles`, `user_permissions` (`effect IN ('grant','deny')` where `deny` always wins).
- `email_allowlist`: server-side allowlist (`UNIQUE` lowercase email, `status IN ('allowed','revoked')`).
- `invitations`: expiring single-use hashed tokens (`token_hash UNIQUE`, `status IN ('pending','accepted','expired','revoked')`).

### 3. Governance & Settings (`packages/db/src/schema/governance.ts`)

- `app_settings`: protected versioned runtime settings (`environment.identity`, `governance.operating_mode`, `security.session_policy`).
- `governance_policies`: mandatory core + configurable toggles with **`CHECK (NOT (is_mandatory_core AND NOT is_enabled))`**, `threshold_mode`, `threshold_fixed_count`, `voting_population`, and `required_quorum >= 1`.
- `approval_requests`: `payload_hash` (SHA-256 canonical JSON), `quorum_required >= 1`, `threshold_mode`, `voting_population`, `eligible_voter_count`, `eligible_denominator`, `deadlock_state`, optimistic `version >= 1`, explicit lifecycle `status`.
- `approval_decisions`: `UNIQUE (request_id, reviewer_user_id, bound_payload_hash)` preventing duplicate approvals on the same revision.
- `approval_comments`: review comments, change requests, and revision system entries.
- `rate_limit_buckets`: durable PostgreSQL fixed-window rate limiter buckets (no Redis dependency in M04).

### 4. Audit Trail (`packages/db/src/schema/audit.ts`)

- `audit_revisions`: immutable redacted snapshots when before/after diffs exceed 4 KB, referenced by `content_hash`.
- `audit_events`: append-only hash-chained events (`previous_event_hash`, `event_hash`), UTC timestamps, redacted diffs, correlation IDs.

### 5. Transactional Notifications (`packages/db/src/schema/notifications.ts`)

- `notification_events`: unique `dedup_key`, `event_id`, `contains_customer_pii` flag.
- `notification_recipients`: per-user/per-channel rows with `read_at_utc`.
- `notification_attempts`: immutable delivery attempt log (`sent`, `delivered`, `failed`, `suppressed`), retry timestamps, provider metadata.

### 6. Structured CMS, Approvals & Scheduling (`packages/db/src/schema/cms.ts`, M05 B1)

- `content_items`: fixed predefined sections (`section_visibility_json` for drafts), lowercase kebab-case `slug`, `UNIQUE (content_type, slug)`, `UNIQUE (id, classification)`, composite FK `(id, current_published_revision_id) → content_revisions (content_item_id, id) ON DELETE RESTRICT`, `CHECK (content_type <> 'legal_policy' OR classification IN ('legal','critical'))`, `CHECK (status <> 'published' OR current_published_revision_id IS NOT NULL)`.
- `content_revisions`: canonical Zod-validated Tiptap JSON AST (`body_ast_json`), frozen per-revision `section_visibility_snapshot_json` & `seo_snapshot_json`, 64-hex `payload_hash`, `UNIQUE (content_item_id, revision_number)`, `UNIQUE (content_item_id, id)`, `UNIQUE (content_item_id, id, payload_hash)`, `pruned_at_utc` for ordinary `3`-snapshot retention (`D-38`).
- `legal_content_versions`: runtime-immutable archive (`D-38`), mandatory `approval_request_id` FK (`ON DELETE RESTRICT`), `UNIQUE (content_item_id, version_label)`, `UNIQUE (content_item_id, id)`, composite self-FK `(content_item_id, previous_version_id) → legal_content_versions (content_item_id, id) ON DELETE RESTRICT`; `UPDATE`/`DELETE`/`TRUNCATE` revoked from runtime roles and blocked by non-owner triggers `trg_protect_legal_content_versions` & `trg_protect_legal_content_versions_truncate`.
- `content_approval_requests`: `UNIQUE (id, bound_payload_hash)`, composite FKs `(content_item_id, classification) → content_items (id, classification)` and `(content_item_id, revision_id, bound_payload_hash) → content_revisions (content_item_id, id, payload_hash)` (`ON DELETE RESTRICT`), `CHECK` prohibiting `urgent_bypass_used = true` on `legal`/`critical`, requiring `linked_governance_request_id` for `legal`/`critical`, and NULL-safe `CHECK` requiring `urgent_ack_phrase IS NOT NULL AND urgent_ack_phrase = 'I AM RESPONSIBLE'` + `>= 10`-char trimmed justification for ordinary urgent bypass (`D-39`).
- `content_approval_decisions`: `UNIQUE (request_id, reviewer_user_id, bound_payload_hash)`, composite FK `(request_id, bound_payload_hash) → content_approval_requests (id, bound_payload_hash) ON DELETE CASCADE`.
- `content_schedules`: composite FK `(content_item_id, revision_id, bound_payload_hash) → content_revisions (content_item_id, id, payload_hash) ON DELETE RESTRICT`, UTC execution timestamp (`scheduled_for_utc`), `display_timezone` default `'Asia/Kolkata'`, `schedule_version >= 1` (`04-N01`, `D-37`).

### 7. Media Metadata & References (`packages/db/src/schema/media.ts`, M05 B1)

- `media_assets`: S3-compatible metadata only (zero binary BLOBs), `env_prefix`, `bucket_scope`, `CHECK` allowing raster images (`png`/`jpeg`/`webp`/`avif`) `<= 10485760` bytes and `application/pdf` `<= 15728640` bytes only (arbitrary SVGs & video rejected at DB layer, `D-41`).
- `content_media_refs`: `ON DELETE RESTRICT` on `media_asset_id` blocking deletion of media referenced by any draft, published, or retained version, plus composite FK `(content_item_id, revision_id) → content_revisions (content_item_id, id) ON DELETE CASCADE`.

### 8. Cache Invalidation, Outbox & Durable Jobs (`packages/db/src/schema/jobs.ts`, M05 B1)

- `cache_invalidation_events`: unique `event_id`, `revision_version` monotonic guard, `urgency IN ('immediate','swr')` (`D-42`).
- `outbox_events`: unique `event_id`, `env_marker`, transactional dispatch ledger.
- `background_jobs`: unique `idempotency_key`, lease columns (`locked_at_utc`, `lease_expires_at_utc`, `locked_by`), `max_attempts` `1..20`, `schedule_version >= 1` (`D-46`).
- `job_attempts`: unique `(job_id, attempt_number)`, `ON DELETE CASCADE` on `job_id`.

### 9. Vendor Subscriptions (`packages/db/src/schema/subscriptions.ts`, M05 B1)

- `vendor_subscriptions`: paid vendor plans strictly isolated from newsletter subscribers; default `reminder_offsets_json` = `["1m","15d","7d","3d","2d","1d","0d","overdue_1d","overdue_2d","overdue_3d","overdue_weekly"]` (`D-45`), ISO 3-letter uppercase currency `CHECK`, zero card/credential storage.
- `vendor_renewal_history`: `ON DELETE RESTRICT` on `subscription_id`, `CHECK (period_end_utc > period_start_utc)`.
- `subscription_reminders`: unique `dedup_key` **and** unique `(subscription_id, renewal_cycle_anchor_utc, offset_code, channel)`.

### 10. Newsletter Subscribers (`packages/db/src/schema/newsletter.ts`, M05 B1)

- `newsletter_subscribers`: lowercase `email_normalized` (`UNIQUE` + `CHECK`), nullable unique SHA-256 confirm/unsubscribe token hashes.
- `newsletter_consent_events`: `ON DELETE SET NULL` preserving consent history after deletion.
- `newsletter_deliveries`: `UNIQUE (subscriber_id, campaign_ref)`.

### 11. Health & Maintenance Runs (`packages/db/src/schema/health.ts`, M05 B1)

- `health_check_runs`: `run_type IN ('nightly','on_demand','pre_maint','post_maint')`, `overall_status` incl. `'unavailable'`, `duration_ms >= 0`.
- `health_check_findings`: component-level findings & `unresolved` tracking.

### 12. Published-Only SQL Views & Dedicated Public Reader Role (`0003_m05_public_views.sql`, `public-reader-grants.sql`)

- `public.public_published_content_v` (`WITH (security_barrier = true)`): owner-executed projection exposing exact 12 approved columns (`content_item_id`, `content_type`, `slug`, `classification`, frozen `section_visibility_json`, `published_version_number`, frozen `seo_meta_json`, `revision_id`, `revision_number`, `body_ast_json`, `payload_hash`, `published_at_utc`) **only** where `ci.status = 'published' AND cr.is_published_snapshot = true AND cr.pruned_at_utc IS NULL AND cr.published_at_utc IS NOT NULL AND cr.published_at_utc <= now()`. Draft edits to `content_items.seo_meta_json`, `content_items.section_visibility_json`, or `content_items.updated_at` cannot leak.
- `public.public_published_media_v` (`WITH (security_barrier = true)`): owner-executed projection exposing exact 11 approved columns (`media_asset_id`, `object_key`, `bucket_scope`, `media_kind`, `mime_type`, `byte_size`, `width`, `height`, `alt_text`, `caption`, `sha256_hash`) **only** for `visibility = 'public' AND status = 'ready' AND bucket_scope = 'public_cdn'` assets actively referenced by a revision meeting the exact same publication eligibility predicate above.
- `public.get_db_env_marker()`: `STABLE SECURITY DEFINER` function (`SET search_path = pg_catalog, public`, revoked from `PUBLIC`, granted solely to `arovyannt_public_reader`) returning **only** `app_settings['environment.identity'].value_json->>'appEnv'`.
- Effective privilege hardening (`roles-and-grants.sql`, `public-reader-grants.sql`): revokes `PUBLIC` grants on all application-owned objects and non-extension routines in `public`, sets global `ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;` (required by PostgreSQL to override built-in default `EXECUTE` on new owner functions) plus schema-scoped defaults, verifies zero role ownership/memberships/elevated flags, and asserts effective privileges fail-closed.

### DB-Enforced vs. Application-Enforced Invariants (M05 Boundary)

| Concern                                                                                   | Enforced in PostgreSQL (Batch B1)                                                | Enforced in App / Service Layer (Batch C+)                                         |
| ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Cross-item revision pointers, payload-hash binding, classification match                  | Composite `UNIQUE` constraints + composite `FOREIGN KEY`s (`0002`)               | Canonical SHA-256 payload hashing & revision transition rules                      |
| Urgent bypass forbidden on `legal`/`critical`; NULL-safe `I AM RESPONSIBLE` + `>=10 ch`   | `CHECK` constraints (`0002`)                                                     | Caller RBAC (`content:urgent_bypass`), fresh re-auth & audit/alert fan-out         |
| Legal `approval_request_id` existence & immutability                                      | `NOT NULL` FK + `REVOKE` + non-owner `UPDATE`/`DELETE`/`TRUNCATE` triggers       | Verifying linked M04 `approval_requests` is `executed` 2-director quorum for item  |
| Frozen draft-vs-published body, SEO, section visibility & publication timestamp           | Frozen `content_revisions` snapshots + `security_barrier` views (`0003`)         | Guarding item-identity (`slug`/`content_type`/`classification`) & media `alt_text` |
| Protected `app_settings` (`environment.identity`, `security.session_policy`) & key rename | Trigger checks `OLD.key` & `NEW.key`, schema-qualified owner, safe `search_path` | Authorized `governance:policies:manage` updates & typed confirmation               |
| Database-owner DDL/DELETE tampering                                                       | **Not** prevented by app roles (residual risk disclosed)                         | Independent encrypted off-database archival (M12)                                  |

## Environment Isolation Strategy

| Environment | Purpose                                  | Target                                                                      |
| ----------- | ---------------------------------------- | --------------------------------------------------------------------------- |
| Development | Local engineering, synthetic data        | Neon `development` branch (once owner authenticates) or local `.pglite-dev` |
| Preview     | Controlled remote review, synthetic data | Neon `preview` branch (separate credentials)                                |
| Test        | Automated unit/integration/E2E tests     | Isolated ephemeral PGlite (`.pglite-e2e` / in-memory) or Neon `test` branch |
| Production  | Reserved for future authorized release   | **Untouched in M04** (separate project/branch + backup policy in M12/M13)   |

## Migration, Seeding & Recovery Procedures (Fail-Closed & Transactional)

> [!IMPORTANT]
> **Neon / Managed PG Role Policy (M04 Reconciled):** Do **not** assume Neon CLI/API-created roles are safe by default (they may inherit elevated memberships such as `neon_superuser`). Create least-privilege roles **via SQL** (`CREATE ROLE ... NOINHERIT LOGIN`), verify over pooled PgBouncer with `sslmode=verify-full&sslrootcert=system`, and set unique CSPRNG passwords via interactive `\password` or secret-safe stdin — never shell arguments, logs, or committed files. Load `DATABASE_MIGRATION_URL` strictly from a gitignored `0600` migration-only env file. **Live Neon execution requires separate owner authorization.**

```bash
# 0. Pre-flight target verification (READ-ONLY; aborts immediately if marker missing/mismatched)
psql "$DATABASE_MIGRATION_URL" -v ON_ERROR_STOP=1 -v expected_env=development \
  -f packages/db/sql/verify-target-env.sql

# 1. Generate new migration after schema edits (never edits committed SQL files)
npm run db:generate

# 2. Apply version-controlled forward-only migrations using DATABASE_MIGRATION_URL (never runtime role)
npm run db:migrate

# 3. Apply least-privilege runtime role, audit & legal-archive grants (fail-closed, transactional)
psql "$DATABASE_MIGRATION_URL" -v ON_ERROR_STOP=1 --single-transaction \
  -v runtime_role=arovyannt_runtime_dev -f packages/db/sql/roles-and-grants.sql

# 4. Apply dedicated read-only public reader role grants (`apps/web`, D-40; fail-closed, transactional)
psql "$DATABASE_MIGRATION_URL" -v ON_ERROR_STOP=1 --single-transaction \
  -v public_reader_role=arovyannt_public_reader_dev -f packages/db/sql/public-reader-grants.sql

# 5. Assign unique CSPRNG password interactively (never pass passwords in argv):
#    psql "$DATABASE_MIGRATION_URL" -v ON_ERROR_STOP=1 -c '\password arovyannt_public_reader_dev'

# 6. Seed idempotent reference data & verify readiness (synthetic allowlist opt-in only in non-prod)
npm run db:seed
npm run db:check
```

- **Post-apply verification:** Confirm `verify-target-env.sql` reports `tables=44 views=2`, run effective-privilege checks on `pg_roles` / `pg_auth_members` / `has_table_privilege` / `has_function_privilege`, and confirm `SET ROLE` denials against live PostgreSQL.
- **Rollback / Recovery:** Migrations are forward-only SQL files committed to Git. For remote Neon failures, abort leaves `--single-transaction` grant scripts completely rolled back; for committed migration issues, restore via Neon branch PITR (6-hour free-plan window) or apply a new corrective forward migration — never run destructive `drizzle-kit push` against production.
