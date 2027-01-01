# ADR-0003 — M05 Structured CMS, Operations, Durable Jobs & Cache Architecture

- **Status:** **Batch A Closed (31 Dec 2026)** · **Batch B1 Verified (Dev/Preview, `d7e7624`)** · **Batch B2 Hardened & Security-Verified (Pending Final Acceptance, `388277a` + uncommitted hardening)** — Batch C–F not yet started
- **Date:** 2026-12-31
- **Decision Authority:** Shashank Gupta (sole Phase 1 approval authority)
- **Full Validation Blueprint:** [M05_ARCHITECTURE_VALIDATION.md](./M05_ARCHITECTURE_VALIDATION.md)
- **Related Decisions:** `D-13`, `D-30`–`D-47` (`P-M05-01`–`P-M05-12`)

## Context

Following M04 formal closure on `develop` (`686fbb8`, PR #4), Milestone 05 introduces a structured CMS, media library, cross-app public cache delivery, durable background jobs, vendor subscription tracking, newsletter subscriber management, role-aware operational command centre, semantic status system, health/cache maintenance contracts, and loading animation prototypes.

## Owner-Approved Architectural Choices (`D-36`–`D-47`)

1. **PostgreSQL as Single Authoritative State Engine:** Reuse Neon PostgreSQL / standard `pg` + Drizzle ORM for CMS content, immutable legal archives, transactional outbox, durable job queue (`FOR UPDATE SKIP LOCKED`), subscriptions, newsletter, and health reports. Avoid Redis, Kafka, and external headless CMS SaaS dependencies during M05 (`D-33`).
2. **Additive Migrations Only:** All 20 proposed tables + 2 SQL views are strictly additive so `develop` (`686fbb8`) continues running safely against shared Neon `preview`.
3. **Structured JSON AST via Tiptap Core (`D-44`):** Select Tiptap open-source core (validated in Batch C; zero paid plugins), storing canonical Zod-validated typed AST blocks with zero raw HTML / `dangerouslySetInnerHTML`, Philosopher headings / Manrope body, **zero italics (incl. synthetic)**, paste normalization, and server-side AST validation.
4. **Dual Retention & Runtime-Immutable Legal Archive:** Ordinary content retains up to **3** published snapshots (excluding active-approval/schedule pins); legal content writes into `legal_content_versions` granted `SELECT, INSERT` ONLY (matching `audit_events`).
5. **Reconciled Approval Separation:** Ordinary content uses an editorial 1-peer `content_manager` approval (or urgent `I AM RESPONSIBLE` bypass). Legal/critical content links directly into M04's 2-director `approval_requests` quorum with zero bypass and zero Super Admin override; individual approvers use branded dialogs without typed phrase, followed by author typed `I CONFIRM` + `5m` critical re-auth.
6. **S3-Compatible Media Adapter (`D-33`):** Store images & PDFs (no video, no arbitrary SVGs) in private-by-default object storage via a provider-independent adapter with magic-byte validation and reference-safe orphan cleanup. Recommend **Cloudflare R2** (`0` egress, `10 GB` free, `apac` hint) unless strict India legal residency requires **AWS S3 `ap-south-1`**.
7. **Dedicated Read-Only Public Reader Role (`apps/web`):** Propose `arovyannt_public_reader` limited strictly to `public_published_content_v` and `public_published_media_v` (zero access to auth, sessions, drafts, legal archives, subscriptions, or subscribers) — decoupling public uptime from Admin availability.
8. **Native Next.js `16.5.3` Caching + `<= 2m` Freshness Target (`D-42`):** Retain `unstable_cache` with two-arg `revalidateTag(tag, { expire: 0 })` for withdrawals (no Cache Components migration); target `<= 2` minutes normal freshness (engineering target, **not** an SLA) with documented degraded retry/hourly-sweep behavior.
9. **Provider-Independent Durable Scheduler (`D-46`):** Expose HMAC-signed `POST /api/internal/jobs/tick` backed by PostgreSQL leases/idempotency keys using event-driven nudges + **hourly recovery sweep** (temporary GitHub Actions scheduler for eligible dev/Preview; zero minute-exact claims; Neon Free compute projections treated as estimates).
10. **Vendor Reminders & Semantic Status (`D-43`, `D-45`):** Reminder schedule `1m/15d/7d/3d/2d/1d`, renewal day, daily × 3 overdue, weekly thereafter (in-app/email M05, Telegram contract M12). Five semantic status families (Green/Amber/Red/Blue/Grey) approved as a controlled semantic-only exception to `AGENTS.md` §1.

## Consequences & Open Approvals

- **Batch B1** (additive Drizzle schema, migrations `0002`/`0003`, `security_barrier` views, hardened roles/grants, DB permission tests) is accepted and verified on **Neon PostgreSQL 18.7 `development` and `preview`**. Neon `production` remains untouched.
- **Batch B2 Security Corrections (1 Jan 2027):**
  - **Audit hash-chain integrity (`packages/auth/src/audit.ts`, `0004_audit_chain_uniqueness.sql`):** Serialized chain-head selection and append via transaction-scoped `pg_advisory_xact_lock(4819203711559::bigint)` (PgBouncer transaction-pooling safe; compatible with PGlite and nested `SAVEPOINT`s), enforced strictly monotonic `occurred_at_utc` for new events (+1ms only on sub-ms bursts), and added additive partial unique indexes (`audit_events_previous_event_hash_unique`, `audit_events_single_genesis_unique`) without altering existing rows (`0` historical defects in `146` dev / `174` preview rows). Rejected UUIDv7/timestamps alone (still fork under concurrency), process-local mutexes (broken multi-instance), single-row counter tables (extra DDL/grants), and `BIGSERIAL` without locking (non-commit order).
  - **RBAC catalogue least privilege (`packages/db/sql/roles-and-grants.sql`):** Restricted `arovyannt_runtime*` to **`SELECT`-only** on `roles`, `permissions`, and `role_permissions` (`INSERT`/`UPDATE`/`DELETE`/`TRUNCATE` revoked + fail-closed post-assertions; mutations strictly via `DATABASE_MIGRATION_URL` / seed). Verified `user_roles`, `user_permissions`, and `governance_policies` retain runtime DML. Rolled out cleanly to Neon `development` and `preview` (`13/13` negative denials each).
  - **Governance architecture decision:** Owner retains the current `5`-role, `44`-permission, `10`-policy governance architecture and defers permission/policy consolidation.
- **Open / owner action required:** paste the prepared Preview `INTERNAL_JOB_SECRET` into Vercel Preview environment variables (hosted Preview tick test remains pending), review the P2/P3 optional improvement inventory in [PENDING_DECISIONS.md](../decisions/PENDING_DECISIONS.md), and authorize Batch C–F separately. Neon `production` remains untouched.
- Carried-forward M04 deferred follow-up register (`D-28`, `D-32`/`D-34`, `P-DEPS`, `P-AUTH`, Gmail Spam, Firefox macOS crash, `E11`, manual screen reader) remains open and **is not risk-accepted or waived**.
