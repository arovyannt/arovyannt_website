# ADR-0002 — M04 Database, Authentication, Governance & Admin Foundation

- **Status:** Accepted (Phase 1 implementation; live Neon/Google/Resend awaiting owner config)
- **Date:** 2026-12-28
- **Decision Authority:** Shashank Gupta (sole Phase 1 approval authority)
- **Related Requirements:** Domains `04`, `05`, `06`, `10`, `11`, `13`, `14`, `15`, `16`, `17` (M04 slice)

## Context

Milestone 04 establishes the durable PostgreSQL persistence layer, authentication, mandatory MFA, default-deny RBAC, director quorum governance, append-only audit trail, transactional notifications, and the protected Admin Console UI without altering the accepted M01–M03.1 public website (`apps/web`).

## Decisions

1. **Database & ORM (`drizzle-orm@0.45.4` + `pg@8.23.1`)**:
   - Portable PostgreSQL TCP connection via `pg.Pool` (`ssl: { rejectUnauthorized: true }` for remote hosts) so `apps/admin` can deploy to Neon, Docker PostgreSQL, RDS, or any standard PostgreSQL provider without vendor lock-in.
   - `AppDb` typed against `NodePgDatabase<typeof schema>` with isolated local-only PGlite WASM (`@electric-sql/pglite@0.6.4`) permitted strictly for local dev/automated tests and hard-blocked when `APP_ENV=production`.
   - Separate migration (`DATABASE_MIGRATION_URL`) and least-privilege runtime (`DATABASE_URL` / `arovyannt_runtime`) roles documented in `packages/db/sql/roles-and-grants.sql`.
   - Zero auto-migrations at app startup; version-controlled SQL in `packages/db/drizzle/`.

2. **Authentication Library (`better-auth@1.7.32`) + App-Level Security Enforcement**:
   - Selected Better Auth `1.7.32` (MIT; verified fixes for 2026 advisories `GHSA-965c-763c-88jm`, `GHSA-9hm7-xhfp-cx58`, and `GHSA-44jh-23m7-hpcf`).
   - Disabled public signup (`disableSignUp: true`, `disableImplicitSignUp: true`), enforced `databaseHooks` allowlist/active-status guards, and bridged Google OAuth via `/api/auth/oauth/complete` into AROVYANNT's single SHA-256-hashed session cookie (`arovyannt_admin_session`) with `mfaVerifiedAt = null`.
   - **Mandatory Application MFA:** Implemented RFC 6238 TOTP encrypted at rest (`AES-256-GCM`, `enc:v1:...`), `lastUsedTotpStep` replay protection, 5-failure / 15-minute lockout, and non-reversible salted SHA-256 single-use recovery codes (`mfa_recovery_codes`) — avoiding Better Auth's default reversible backup codes and OAuth MFA bypass caveat.
   - **Server-Enforced Inactivity Lock:** 15-minute server-side lock (`sessions.lastActiveAt` + `lockedAt`), unaffected by browser timers; background polls pass `touchActivity: false`.

3. **Authorization & Director Governance**:
   - Default-deny RBAC: effective permissions = role permissions + explicit grants − explicit denies (`deny` always overrides `grant`); self-grant and self-suspension blocked.
   - Equal peer quorum (`routine_publication`: 1 peer; critical operations & policy toggles: 2 peers). Self-approval blocked, payload SHA-256 hash bound, revisions invalidate prior approvals, optimistic `version` lock + single-execution CAS.
   - Configurable non-core policies toggleable with typed `I CONFIRM` phrase, reason, fresh re-authentication, and audit trail (`formal_director_governance` routes disables through peer approval). Mandatory core controls (`core.*`) are hard-blocked at BOTH SQL `CHECK` constraint and service layer.

4. **Audit & Notifications**:
   - Append-only hash-chained `audit_events` with automatic secret/PII redaction (`@arovyannt/utils`) and >4 KB snapshot offload into `audit_revisions`. `UPDATE`, `DELETE`, and `TRUNCATE` revoked for `arovyannt_runtime`.
   - Transactional outbox (`notification_events`, `notification_recipients`, `notification_attempts`) with deduplication, retry tracking, `LocalTestEmailProvider` + native `fetch` `ResendEmailProvider`, and strict Telegram PII rejection (`telegram_stub` deferred to M12).

5. **Public Site Decoupling (Amended by M05 `D-40` / `P-M05-05`):**
   - During M04, `apps/web/package.json` carried zero database or authentication dependencies.
   - **Owner-approved amendment (`D-40`, 31 Dec 2026):** For M05 public CMS delivery, `apps/web` is authorized to connect via a **dedicated least-privilege PostgreSQL reader role (`arovyannt_public_reader`)** restricted strictly to `public_published_content_v` and `public_published_media_v` (plus read-only `get_db_env_marker()` for fail-closed environment verification) — zero access to auth, sessions, drafts, legal archives, vendor subscriptions, or newsletter subscribers, and zero runtime dependency on `apps/admin` availability.

## Consequences & Trade-Offs

- `drizzle-kit@0.31.11` carries 4 moderate dev-only transitive advisories via `@esbuild-kit/*` → `esbuild@0.18.20` (CLI migration dev-server issue; never bundled in production). Re-evaluate when Drizzle releases an updated bundler.
- Live Neon provisioning (`flat-silence-47928446` in `org-fragrant-credit-69694188`), Google OAuth credentials, and Resend domain verification require owner-side authentication and configuration before remote staging/preview validation.
