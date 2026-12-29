# M04 Database Schema, Invariants & Migration Procedures

Authoritative Drizzle schema lives under `packages/db/src/schema/`. Version-controlled migrations: `packages/db/drizzle/0000_empty_santa_claus.sql` + additive `packages/db/drizzle/0001_handy_blackheart.sql` (24 normalized PostgreSQL tables).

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

## Environment Isolation Strategy

| Environment | Purpose                                  | Target                                                                      |
| ----------- | ---------------------------------------- | --------------------------------------------------------------------------- |
| Development | Local engineering, synthetic data        | Neon `development` branch (once owner authenticates) or local `.pglite-dev` |
| Preview     | Controlled remote review, synthetic data | Neon `preview` branch (separate credentials)                                |
| Test        | Automated unit/integration/E2E tests     | Isolated ephemeral PGlite (`.pglite-e2e` / in-memory) or Neon `test` branch |
| Production  | Reserved for future authorized release   | **Untouched in M04** (separate project/branch + backup policy in M12/M13)   |

## Migration, Seeding & Recovery Procedures

```bash
# Generate new migration after schema edits (never edits existing SQL files)
npm run db:generate

# Apply version-controlled migrations using DATABASE_MIGRATION_URL (never runtime role)
npm run db:migrate

# Apply least-privilege runtime role & append-only audit grants (owner/migration role)
psql "$DATABASE_MIGRATION_URL" -f packages/db/sql/roles-and-grants.sql

# Seed idempotent reference roles, permissions, policies & settings
# (Synthetic allowlist is opt-in only via INCLUDE_SYNTHETIC_ALLOWLIST=1 in non-prod)
npm run db:seed

# Safe readiness check
npm run db:check
```

- **Rollback / Recovery:** Migrations are forward-only SQL files committed to Git. For remote Neon failures, restore via branch point-in-time recovery (verified free-plan window: 6 hours) or apply a new corrective forward migration — never run destructive `drizzle-kit push` against production.
