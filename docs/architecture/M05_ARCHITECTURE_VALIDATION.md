# AROVYANNT — Milestone 05 Batch A: Architecture Validation & Technical Blueprint

- **Status:** **Batch A Formally Closed — Owner Approved** (`D-36`–`D-47`, 2026-12-31; **Batch B1 Authorized Only** — Batch B2+ not yet authorized)
- **Date:** 2026-12-31
- **Branch Baseline:** `milestone-05` @ `686fbb8` (identical to `develop` / `origin/develop`, PR #4)
- **Decision Authority:** Shashank Gupta (sole Phase 1 development approval authority)
- **Brand Identity:** **AROVYANNT** (double **N**), **AROVYANNT Pvt. Ltd.**, `https://arovyannt.in/` — _"Innovating Today. Enriching Tomorrow."_ · _"Limitless by Nature"_ (intrinsic human capability; non-environmental)
- **Related Documents:** [ADR-0003](./ADR-0003-m05-cms-operations-architecture.md), [ADR-0002](./ADR-0002-m04-db-auth-governance.md), [ENVIRONMENT_ISOLATION.md](./ENVIRONMENT_ISOLATION.md), [SECURITY_THREAT_MODEL.md](./SECURITY_THREAT_MODEL.md), [REQUIREMENTS_MATRIX.md](../traceability/REQUIREMENTS_MATRIX.md), [PENDING_DECISIONS.md](../decisions/PENDING_DECISIONS.md)

> [!IMPORTANT]
> **Authority & Public-Repo Notice:** This document separates **owner-approved requirements** from **proposed technical decisions**. Nothing proposed here is implemented or provisioned yet. Because `arovyannt/arovyannt_website` is temporarily `PUBLIC` under `D-32`, this file contains zero credentials, real emails, project/branch/endpoint IDs, or sensitive infrastructure secrets.

---

## 1. Executive Summary

Milestone 05 evolves AROVYANNT's completed M04 security, authentication, governance, and PostgreSQL foundation into a structured, production-oriented **Content Management System (CMS)** and **Business Operations Platform** without weakening any M04 control or redesigning public marketing pages assigned to M06–M10.

Key architectural findings from repository inspection and current official documentation:

1. **PostgreSQL remains the sole source of truth** across CMS revisions, content approvals, durable jobs, transactional outbox events, vendor subscriptions, newsletter subscribers, and health reports — **avoiding Redis, Kafka, or third-party headless CMS SaaS lock-in** (`D-33`).
2. **Additive, backward-compatible migrations only:** Because `develop` (`686fbb8`) and `milestone-05` share Neon `preview` during development, all M05 schema additions use purely additive tables, columns (nullable or defaulted), and indexes — zero destructive DDL, renames, or breaking constraints.
3. **Reconciling `apps/web` content access (`P-M05-05`):** Rather than coupling `apps/web` availability to `apps/admin` HTTP endpoints, the recommended design provisions a **dedicated read-only PostgreSQL role** (`arovyannt_public_reader`) restricted to SQL views exposing _strictly published, non-sensitive public content and public media metadata_ — zero access to auth, sessions, drafts, legal archives, subscriptions, or subscribers.
4. **Reconciling Next.js `16.5.3` caching:** Installed official docs confirm single-argument `revalidateTag(tag)` is **deprecated**. Tag invalidation must use the two-argument API: `revalidateTag(tag, { expire: 0 })` for immediate withdrawal/unpublish of sensitive or legal content (never serving stale fallbacks) and `revalidateTag(tag, 'max')` only for non-sensitive background refreshes.
5. **Reconciling serverless scheduling vs. Neon free-tier compute:** Official Vercel docs confirm Hobby legacy Cron Jobs run **at most once per day** with 1-hour jitter and **only on Vercel's Production target** (not Preview). Meanwhile, polling an idle `0.25 CU` Neon compute every 1–5 minutes keeps it permanently awake (`~180 CU-hours/month`), **exceeding** the Neon Free limit (`100 CU-hours/month/project`). M05 therefore uses a **provider-independent PostgreSQL durable job queue** triggered via an authenticated HMAC-signed `POST /api/internal/jobs/tick` endpoint, paired with event-driven nudges and sparse sweep intervals (`<= 12–30 CU-hours/month`).
6. **Object storage recommendation (`P-M05-06`):** **Cloudflare R2** (`0` egress, `10 GB` free, `1M` Class A / `10M` Class B free, S3-compatible, `apac` hint — note _no_ strict Singapore/India legal jurisdiction lock) vs **AWS S3 `ap-south-1` Mumbai** (strict India region residency, higher egress beyond 100 GB free). **Backblaze B2** has no APAC/Singapore/India region. Zero providers provisioned until owner approves.
7. **Nine explicit requirement contradictions / owner decisions identified** (`P-M05-01`–`P-M05-12`, §17) — notably `04-M03` (fixed sections vs reordering), `04-N01`/`04-N02` (promotion of deferred features), ordinary `3` vs historical `10` published versions, semantic status colours vs locked palette (`AGENTS.md` §1), CMS approval vs M04 director governance UX, and public Prototype A/B placement rules.

---

## 2. Verified Repository & Branch Baseline

| Item                         | Verified State (2026-12-31)                                                                                                                                                                                                                                                                                                                           |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Active branch                | `milestone-05` @ `686fbb8` (`Merge pull request #4 from arovyannt/docs/m04-closure`)                                                                                                                                                                                                                                                                  |
| Ancestry                     | Exact match with `develop` and `origin/develop` (`ANCESTOR_OF_HEAD_OK`)                                                                                                                                                                                                                                                                               |
| Release baseline             | `main` @ `8e3dd75` (`origin/main`, untouched)                                                                                                                                                                                                                                                                                                         |
| Working tree                 | Clean (zero unexpected edits)                                                                                                                                                                                                                                                                                                                         |
| Installed stack              | Node `>=22.12.0` (local `v24.x`), `npm` workspaces, Next.js **`16.5.3`**, React **`19.3.1`**, TypeScript **`5.9.3`**, Tailwind CSS **`4.3.5`**, Zod **`4.6.7`**, Drizzle ORM **`0.45.4`**, `pg` **`8.23.1`**, Better Auth **`1.7.32`**, Vitest **`5.1.2`**, Playwright **`1.66.1`**, `@axe-core/playwright` **`4.14.1`**                              |
| Existing DB baseline         | **24 tables** across `auth.ts`, `access.ts`, `governance.ts`, `audit.ts`, `notifications.ts`; migrations `0000` + `0001`                                                                                                                                                                                                                              |
| Existing `apps/web` config   | `cacheComponents` **unset** (uses previous Next.js caching model); zero DB/auth dependencies today; `X-Robots-Tag: noindex, nofollow` when `NEXT_PUBLIC_APP_ENV !== 'production'`                                                                                                                                                                     |
| Existing `apps/admin` config | CSP omits `'unsafe-eval'` in hosted prod builds (`img-src 'self' data:` — **must extend strictly to signed media origin or proxy route in M05**); `X-Robots-Tag: noindex, nofollow, noarchive`; `(protected)/layout.tsx` enforces strict `HTTP 307` redirects                                                                                         |
| Known M04 residual items     | `D-28` SC 2.2.2 footer motion (M11), `D-32`/`D-34` Vercel Hobby TOS & Preview protection, public repo `Private` conversion pre-launch, `P-DEPS` `drizzle-kit` 4 moderate dev-only advisories, Gmail Spam placement on invitations, `P-AUTH` recovery/deadlock/cancel policies, Firefox macOS `27.2.1` crash, `E11` real devices, manual screen reader |

---

## 3. Existing Components to Reuse (Zero Unnecessary Redesign)

| Layer                 | Existing Asset                                                                                                                                                                                      | How M05 Reuses It                                                                                                                                                                                                                                         |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Auth & Session        | `packages/auth/src/auth.ts`, `session.ts`, `admin-context.ts`, `(protected)/layout.tsx`                                                                                                             | Mandatory TOTP, 15m lock, 12h expiry, `D-35` tiered freshness (`40m` routine / `5m` critical, fail-closed default), React `cache()` single-RSC guard                                                                                                      |
| RBAC                  | `packages/auth/src/rbac.ts`, `packages/contracts/src/auth.ts`                                                                                                                                       | Extend `PermissionKeySchema` additively (existing `content:read`, `content:write` preserved); keep `deny`-wins precedence and `PROTECTED_VOTER_PERMISSIONS`                                                                                               |
| Governance            | `packages/auth/src/governance.ts`, `packages/contracts/src/governance.ts`                                                                                                                           | Reuse SHA-256 canonical payload binding, `computeApprovalThreshold`, optimistic `version` CAS, non-throwing denial-audit sentinel pattern, `I CONFIRM` gate                                                                                               |
| Audit Trail           | `packages/auth/src/audit.ts`, `audit_events`, `audit_revisions`, `roles-and-grants.sql`                                                                                                             | Reuse automatic redaction, hash chaining, >4 KB snapshot offload, `SELECT`+`INSERT`-only grants (extend identical immutable pattern to `legal_content_versions`)                                                                                          |
| Notifications & Email | `packages/auth/src/notifications.ts`, `email.ts`, `email-templates.ts`                                                                                                                              | Reuse `enqueueNotification` outbox, `dedupKey`, `LocalTestEmailProvider`, native-`fetch` `ResendEmailProvider`, branded HTML renderer, Telegram PII hard block                                                                                            |
| Rate Limiting         | `packages/auth/src/rate-limit.ts`, `rate_limit_buckets`                                                                                                                                             | Reuse durable PostgreSQL fixed-window limiter for media uploads, newsletter opt-in/unsubscribe, internal job tick, and cache invalidation endpoints                                                                                                       |
| UI Foundations        | `packages/ui` (`Button`, `Card`, `ConfirmDialog`, `StatusBadge`, `tokens.css`), `apps/admin/src/components/ui-helpers.tsx`, `critical-action-dialog.tsx`, `local-timestamp.tsx`, `brand-emblem.tsx` | Extend `ConfirmDialog` for `I AM RESPONSIBLE` urgent-bypass and approver-confirm variants; evolve `StatusBadge` into the console-wide semantic status system; reuse `LocalTimestamp` with explicit `Asia/Kolkata` (`IST`) formatting for publishing dates |
| Utilities             | `packages/utils` (`AppError`, structured redaction logger, ID generators, UTC time helpers)                                                                                                         | Uniform API envelopes, error codes, and secret/PII redaction across all new modules                                                                                                                                                                       |

---

## 4. Complete M05 Requirements Reconciliation

All **220 original IDs** and **18 existing supplementary IDs** are preserved unchanged. **Proposed** new IDs (`04-S04`–`04-S10`, `05-S03`–`05-S04`, `16-S08`–`16-S09`, `17-S01`–`17-S03`) await owner confirmation.

### 4.1 Reconciled Original & Existing Supplementary IDs

| ID                                              | Requirement Summary                                                                               | v1.2 Status       | M05 Alignment / Conflict Note                                                                                                                                                          |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------- | ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `04-M02`                                        | Centralized CMS                                                                                   | `P`               | **Core M05** — schema-driven fixed-structure CMS (Batch C)                                                                                                                             |
| `04-M03`                                        | Section enable/disable and reordering                                                             | `P`               | **Conflict (`P-M05-01`):** M05 §4.1 mandates _fixed, predefined sections — no arbitrary rearrangement_. Proposed: allow _visibility toggle_ only if approved, prohibit reordering      |
| `04-M04`                                        | Dynamic navigation and sitemap                                                                    | `P`               | **Core M05 contract** (CMS data + invalidation triggers); public page rendering in M06–M10                                                                                             |
| `04-M05`                                        | Service & product management                                                                      | `P`               | **Core M05** — structured CMS schemas for 9 offerings & SaaS products (Batch C)                                                                                                        |
| `04-M06`                                        | Leadership profiles                                                                               | `P`               | **Core M05** — structured schema for About & 3 director profiles (zero invented bios)                                                                                                  |
| `04-M07`                                        | Case studies & testimonials                                                                       | `P`               | **Partial (`E9`):** case-study schema ready; testimonials remain hidden/unpublished (`02-N01` deferred)                                                                                |
| `04-M08`                                        | Media library                                                                                     | `P`               | **Core M05** — S3-compatible images + PDFs; video excluded                                                                                                                             |
| `04-M09`                                        | Automated media optimization                                                                      | `P`               | **Core M05** — metadata + WebP/AVIF pipeline via Sharp/build/upload (confirm host memory cap)                                                                                          |
| `04-M10`                                        | Authenticated content preview                                                                     | `P`               | **Core M05** — zero public cache exposure, signed/session-gated preview                                                                                                                |
| `04-M11`                                        | Revision history                                                                                  | `P`               | **Conflict (`P-M05-03`):** v1.2 prose notes _"latest 10 content revisions"_; M05 mandates max **3 published versions** for ordinary content, **unlimited immutable** archive for legal |
| `04-M12`                                        | Draft autosave                                                                                    | `P`               | **Core M05** — optimistic-locked draft autosave (`version`), never auto-publishes                                                                                                      |
| `04-N01`                                        | Scheduled publishing                                                                              | `F` (deferred)    | **Promotion (`P-M05-02`):** Explicitly promoted into M05 §4.2 — requires owner confirmation to update matrix status                                                                    |
| `04-N02`                                        | One-click rollback interface                                                                      | `F` (deferred)    | **Promotion (`P-M05-02`):** Explicitly promoted into M05 §4.3 — rollback still enforces publishing/governance policy                                                                   |
| `05-M09`–`05-M14`                               | Peer approval, no self-approval, editorial review, notify peers, edit invalidation, comments      | `A (direction)`   | **Extended (`P-M05-04`):** Ordinary content uses 1 Content Manager peer (or urgent `I AM RESPONSIBLE` bypass); legal/critical uses M04 2-director quorum with no bypass                |
| `06-M01`–`06-M06`                               | Audit trail, before/after, approvals, tamper resistance, search                                   | `A (direction)`   | Reused directly; extended to CMS, media, jobs, subscriptions, newsletter & cache                                                                                                       |
| `08-M02`, `08-M03`, `08-M06`–`08-M09`, `08-M12` | Metadata, sitemap, canonicals/redirects, social previews, alt text, SEO validation, named authors | `A (direction)`   | CMS schema & publish-gate validation in M05; public rendering completed in M06–M11                                                                                                     |
| `10-M01`–`10-M03`, `10-M08`                     | WCAG 2.2 AA, keyboard/SR, reduced motion, CDN/cache                                               | `A (direction)`   | Semantic status badges, accessible editor, alt text, reduced-motion loading prototypes, cache layer                                                                                    |
| `11-M01`–`11-M07`                               | OWASP, headers, server authz, validation/rate limits, XSS/CSRF/SQLi, secrets, least privilege     | `A (direction)`   | Structured JSON AST against stored XSS, magic-byte upload checks, HMAC internal APIs, read-only `apps/web` DB role                                                                     |
| `12-M06`                                        | Media version tracking                                                                            | `A (direction)`   | `media_assets` + `content_media_refs` across drafts, published & retained versions                                                                                                     |
| `17-M02`–`17-M03`                               | Public/admin/API/DB health                                                                        | `A (direction)`   | Extended into M05 operational health-check reports & Command Centre                                                                                                                    |
| `18-M05`                                        | Legal versioning & approval                                                                       | `A (direction)`   | Unlimited immutable `legal_content_versions` + 2-director quorum (legal copy/review in M10)                                                                                            |
| `04-S01`                                        | Vendor paid-service subscriptions                                                                 | `A (owner)`       | **Core M05 Batch D** (`1m/15d/7d/3d/2d/1d` default reminders; `P-SUB-REM` renewal-day/overdue reconciled in `P-M05-10`)                                                                |
| `04-S02`                                        | Admin newsletter subscriber management                                                            | `A (owner)`       | **Core M05 Batch D** (strictly separate from vendor subscriptions; public form in M08 `08-S01`, legal/retention in M10 `18-S01`)                                                       |
| `13-S01`–`13-S02`                               | Telegram Sentinel renewal reminders & recalculation                                               | `A (owner)` (M12) | **M05 builds recalculation + in-app/email reminders + event contract**; Telegram Bot delivery stays M12                                                                                |
| `16-S02`–`16-S07`                               | Hosting independence, OCI Docker, regional alignment                                              | `A (owner)`       | Preserved via S3 adapter, cache invalidation adapter, scheduler adapter & standard env vars                                                                                            |

### 4.2 Proposed New Supplementary IDs (Pending Owner Approval)

| Proposed ID | Domain         | Summary                                                                                                                                                                                       | Planned Batch |
| ----------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| `04-S04`    | 04 CMS         | Content-classification publishing rules (ordinary 1-CM peer vs `I AM RESPONSIBLE` urgent bypass vs legal/critical 2-director quorum with no bypass & author typed publish)                    | Batch C       |
| `04-S05`    | 04 CMS         | Dual retention policy: max `3` published versions (incl. current) for ordinary content; unlimited runtime-immutable archive for legal content                                                 | Batch C       |
| `04-S06`    | 04 CMS         | Provider-independent S3-compatible media adapter (images + PDFs only; magic-byte check; private by default; reference-safe orphan cleanup)                                                    | Batch B / C   |
| `04-S07`    | 04 CMS         | Cross-app targeted cache invalidation with `{ expire: 0 }` withdrawal guarantee, durable retries & zero draft leakage                                                                         | Batch C       |
| `04-S08`    | 04 CMS         | Console-wide 5-tone semantic status token & component system (Green/Amber/Red/Blue/Grey + icon + text label, replacing binary pills across M04+M05)                                           | Batch E       |
| `04-S09`    | 04 CMS         | Branded loading/processing animation Prototypes A & B (owner selection, temporary comparison below public hero only in Batch F, clean removal of rejected code)                               | Batch F       |
| `05-S03`    | 05 Governance  | Approver UX split: legal/critical individual director reviews use branded confirmation `<dialog>` _without_ typed phrase; final author publication & urgent bypass enforce typed confirmation | Batch C       |
| `05-S04`    | 05 Governance  | Explicit exclusion of Super Administrator override over legal/critical content governance & ordinary content self-approval                                                                    | Batch C       |
| `16-S08`    | 16 Portability | PostgreSQL-backed durable job queue & transactional outbox with provider-independent HMAC-signed scheduler trigger (`POST /api/internal/jobs/tick`)                                           | Batch B       |
| `16-S09`    | 16 Portability | Dedicated read-only `arovyannt_public_reader` PostgreSQL role/views for `apps/web` published reads (zero auth/draft/private table access)                                                     | Batch B / C   |
| `17-S01`    | 17 Operations  | Role-aware fixed-layout Operational Command Centre extending M04 Overview (independent card loading/error states, explicit freshness, zero fake metrics)                                      | Batch E       |
| `17-S02`    | 17 Operations  | Nightly `02:00 AM IST` (`20:30 UTC`) health-check & bounded cache-maintenance handler contracts, reports & immediate critical failure alerting (external orchestration M12)                   | Batch E       |
| `17-S03`    | 17 Operations  | Extensible analytics telemetry contract on Overview (explicit `Unavailable — M10 GA4 pending` state until consented GA4 lands)                                                                | Batch E       |

---

## 5. System Architecture Diagram

```mermaid
flowchart LR
  subgraph Client["Clients"]
    PubUser["Public Visitor"]
    OpUser["Admin Operator / Director"]
  end

  subgraph WebApp["apps/web (Next.js 16.5.3)"]
    PubPages["Public Routes & Metadata"]
    PubCache["Next.js Server Cache (Tags + TTL)"]
    RevAPI["POST /api/internal/revalidate"]
    PubMedia["GET /api/media/public/:id"]
  end

  subgraph AdminApp["apps/admin (Next.js 16.5.3)"]
    AuthGate["M04 Auth + TOTP + D-35 + RBAC"]
    CMS["CMS, Media & Preview"]
    Biz["Vendor Subs & Newsletter"]
    Ops["Command Centre & Health"]
    JobAPI["POST /api/internal/jobs/tick"]
    Worker["Durable Job Processor"]
  end

  subgraph Data["PostgreSQL (Neon / Docker PG)"]
    AppDB["Authoritative App Tables + Outbox + Jobs"]
    PubViews["Published-Only Views (arovyannt_public_reader)"]
    LegalArch["Immutable legal_content_versions"]
    Audit["Append-Only audit_events"]
  end

  subgraph Adapters["Provider-Independent Adapters (D-33)"]
    S3["S3-Compatible Storage Adapter (Private Default)"]
    Email["Email Adapter (Resend / local_test)"]
    Sched["External Scheduler Trigger (Cron / Actions / Systemd)"]
    TG["Telegram Sentinel Adapter (Stub -> M12)"]
  end

  PubUser --> PubPages --> PubCache --> PubViews
  PubUser --> PubMedia --> S3
  OpUser --> AuthGate --> CMS & Biz & Ops
  CMS & Biz & Ops --> AppDB
  CMS --> LegalArch
  CMS & Biz & Ops --> Audit
  CMS --> S3
  Sched -->|"HMAC + Timestamp"| JobAPI --> Worker
  Worker --> AppDB
  Worker --> Email
  Worker --> TG
  Worker -->|"HMAC + Event ID"| RevAPI --> PubCache
  RevAPI -->|"Verify Revision"| PubViews
```

**Transactional Outbox Reliability Pattern:** Every publish, unpublish, rollback, schedule, renewal recalculation, or health-check alert writes (a) the domain mutation, (b) the append-only audit row (or non-throwing denial sentinel), and (c) the `outbox_events` / `background_jobs` row inside **one atomic PostgreSQL transaction**. External side effects (S3 deletes, Resend sends, cross-app cache invalidation HTTP calls, future Telegram alerts) happen **exclusively** asynchronously from durable jobs — never leaving split-brain DB vs external state if a network call times out.

---

## 6. CMS Schema, Lifecycle & Governance Flow Diagram

### 6.1 Structured Content Schemas (Fixed Sections, Zero Page-Builder Chaos)

Canonical content bodies are stored as **Zod-validated structured JSON AST** (strictly allowlisted node types: `heading(2–4)`, `paragraph`, `list`, `blockquote`, `code_block`, `callout`, `media_ref`, `internal_link`, `external_link(https|mailto|tel)`), rendered natively as React components — **zero raw HTML storage, zero `dangerouslySetInnerHTML`**.

| Content Type Key                 | Classification                             | Fixed Section Slots                                                                                                           | Retention               | Approval Path                                                   |
| -------------------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- | ----------------------- | --------------------------------------------------------------- |
| `homepage`                       | Ordinary (`critical` if legal footer band) | Hero reference (frozen V4, read-only metadata), positioning band, capabilities summary, CTA band, SEO                         | Max 3 published         | 1 CM peer _(or urgent `I AM RESPONSIBLE`)_                      |
| `service_category` / `service`   | Ordinary                                   | Slug, title, summary, problem/approach/deliverables/FAQs blocks, diagram media ref, SEO                                       | Max 3 published         | 1 CM peer _(or urgent)_                                         |
| `product`                        | Ordinary                                   | Slug, name, status badge, summary, capabilities, architecture highlights, CTA, SEO                                            | Max 3 published         | 1 CM peer _(or urgent)_                                         |
| `insight` (articles/tech blogs)  | Ordinary                                   | Slug, title, excerpt, named author (`08-M12`), reading time, structured body, tags, cover media, SEO/OG                       | Max 3 published         | 1 CM peer _(or urgent)_                                         |
| `about_leadership`               | Ordinary                                   | Mission/values/narrative blocks + 3 director profile cards (verified copy only; no fabricated bios)                           | Max 3 published         | 1 CM peer _(or urgent)_                                         |
| `legal_policy`                   | **Legal / Critical**                       | Policy type (`privacy`, `cookie`, `terms`, `accessibility`), effective date (IST/UTC), structured clauses, version label, SEO | **Unlimited immutable** | **2 active Directors (`no bypass`, `no Super Admin override`)** |
| `site_navigation` / `seo_global` | Ordinary (`critical` toggle option)        | Header/footer link references (bound to published slugs only), defaults, robots/canonical settings                            | Max 3 published         | 1 CM peer _(or urgent)_                                         |

### 6.2 Publishing & Governance State Machine

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> in_review: Submit Revision (SHA-256 hash)
  draft --> urgent_bypass_confirm: Ordinary Only (I AM RESPONSIBLE + reason)
  urgent_bypass_confirm --> published: Immediate Tx + Audit + Outbox
  in_review --> changes_requested: Peer Requests Changes
  changes_requested --> draft: Edit (new rev / hash)
  in_review --> rejected: Peer Rejects
  rejected --> draft: New Revision
  in_review --> approved: Ordinary 1 CM Peer / Legal 2 Directors
  approved --> draft: Material Edit (Invalidates Approvals)
  approved --> scheduled: Author Typed Confirm + Fresh Reauth (UTC/IST)
  approved --> published: Author Typed Confirm + Fresh Reauth
  scheduled --> published: Job Revalidates Authz + Hash + Quorum
  scheduled --> approved: Cancel / Reschedule Schedule
  published --> unpublished: Authorized Unpublish (expire 0)
  published --> archived: Ordinary >3 Pruned (Audit Preserved)
  unpublished --> draft: Reopen Draft
  archived --> draft: Rollback Copies Into New Draft -> Approval Flow
```

**Reconciliation with M04 Governance (`P-M05-04`):**

- **Legal & Critical content:** Creates a **linked M04 `approval_requests` row** (`requestType: 'critical_policy_change'` or new additive `'legal_content_publication'`), enforcing M04's **exact** eligible-director population, `no self-approval`, SHA-256 payload-hash binding, and `deadlock_state` fail-closed rules! Individual director approvers use a **branded confirmation `<dialog>` without typed phrase** (per M05 §4.2); once quorum (`2/2` peers) is reached, the author receives in-app + email notifications and performs final **author publication** with typed `I CONFIRM` + `5-minute` critical re-auth (re-verifying the revision hash & director quorum are still intact!).
- **Ordinary content:** Uses a dedicated **editorial approval path** (`content_approval_requests` / `content_approval_decisions`) where **1 independent `content_manager` (or director with `content:approve_ordinary`)** approves without touching director quorum pools — **never granting `content_manager` M04's `governance:requests:review` director voting right!** Urgent bypass requires `content:publish_urgent`, mandatory reason (`>= 10` chars), typed **`I AM RESPONSIBLE`**, `40m` routine re-auth, audit event (`content.urgent_bypass_published`), and alerts to authorized stakeholders (directors + content leads).
- **Concurrency protection:** Every draft edit, autosave (`debounce 2s`), submit, approve, schedule, and publish enforces optimistic `WHERE version = $expected` (`HTTP 409 CONFLICT` on stale tab edits; autosave never overwrites a newer revision or auto-publishes!).

### 6.3 Version Retention & Legal Archive Semantics

- **Ordinary content:** `content_revisions` separates working draft (`status='draft'`) from published snapshots (`is_published_snapshot=true`). On publishing revision $N$, a transactional pruning check retains **at most 3 published snapshots** (including current), skipping any snapshot pinned by an active approval request or pending scheduled job. Obsolete snapshot bodies are pruned while **all `audit_events` and `audit_revisions` remain permanently preserved** (no broken audit history!).
- **Legal content:** Every published legal policy writes a row to **`legal_content_versions`**, which is granted **`SELECT, INSERT` ONLY** (revoking `UPDATE, DELETE, TRUNCATE` from the application runtime role, matching `audit_events`!). Storage-efficient deduplication stores canonical JSON once per revision with SHA-256 `content_hash` + `previous_version_id`. Zero 3-version cap. Rollback creates a **new draft revision** seeded from the historical snapshot and requires full **2-director re-approval** before republishing.

---

## 7. Background-Job Orchestration Diagram

```mermaid
flowchart TB
  subgraph Triggers["Provider-Independent Triggers"]
    AdminEvt["Admin Save / Publish / Schedule (Best-Effort Nudge)"]
    ExtCron["External Cron (Actions / Render / Systemd)"]
    ManualOp["Authorized Manual Tick (Audit Logged)"]
  end

  subgraph Tick["POST /api/internal/jobs/tick"]
    HMAC["Verify HMAC-SHA256 + Timestamp +-5m + Nonce + Rate Limit"]
    EnvChk["Verify APP_ENV + DB environment.identity"]
  end

  subgraph Queue["PostgreSQL Durable Queue (background_jobs)"]
    Claim["SELECT ... FOR UPDATE SKIP LOCKED (Atomic Claim + Lease)"]
    Reap["Recover Expired Leases (Interrupted Serverless Runs)"]
    Exec["Execute Handler with AbortSignal Timeout"]
    Check["Revalidate Authz, Revision Hash & Quorum at Execution Time!"]
    Done["succeeded + Audit + Outbox"]
    Retry["Exponential Backoff + Jitter (Max N Attempts)"]
    DLQ["dead_letter + Immediate Critical Alert"]
  end

  AdminEvt & ExtCron & ManualOp --> HMAC --> EnvChk --> Reap --> Claim --> Exec
  Exec --> Check
  Check -->|"Valid"| Done
  Check -->|"Stale/Revoked/Cancelled"| Cancel["cancelled_stale + Audit (No Side Effect!)"]
  Exec -->|"Transient Error"| Retry --> Queue
  Exec -->|"Max Retries Exhausted"| DLQ
```

**Supported M05 Job Types:** `content.publish_scheduled`, `content.publish_reminder`, `subscription.renewal_reminder`, `notification.dispatch_retry`, `cache.invalidate_public`, `cache.maintenance_sweep`, `health.nightly_check`, `media.orphan_scan`.

**Execution-Time Security Invariant:** Because a scheduled job may sit queued for hours or days, **every mutation handler re-checks at execution time**: (1) `environment.identity` matches, (2) target revision `payload_hash` still matches the approved hash, (3) job `revision_id` / `schedule_version` was not cancelled or superseded, (4) author/approver accounts remain `active` + `allowed` (and for legal content, required `2` director approvals remain valid!), and (5) `idempotency_key` (`UNIQUE` in DB) prevents duplicate publication or duplicate alerts!

**M05 vs. M12 Boundary:** M05 implements the complete durable schema, claim/lease/retry/DLQ engine, all handler logic, authenticated `/api/internal/jobs/tick`, and Admin Job Status UI. Autonomous production-grade external orchestration (e.g., dedicated worker container / systemd / Render Cron), centralized Sentinel Telegram alerting, and off-DB backup scheduling remain **M12**. On Vercel Hobby Preview, autonomous minute-exact cron is **not** available (§11) and must **not** be claimed as verified until run on a compliant scheduler.

---

## 8. Public Content Delivery & Cache Lifecycle Diagram

```mermaid
flowchart LR
  subgraph Publish["Admin Publish / Unpublish / Rollback"]
    Tx["Atomic PG Tx: Snapshot + Audit + Outbox"]
    Job["Durable Job: cache.invalidate_public"]
  end

  subgraph WebEdge["apps/web (Next.js 16.5.3 Server Cache)"]
    AuthInv["POST /api/internal/revalidate (HMAC + Nonce + Idempotency Key)"]
    Urgent["Unpublish / Legal: revalidateTag(tag, { expire: 0 }) + revalidatePath"]
    Routine["Ordinary Update: revalidateTag(tag, { expire: 0 }) or 'max'"]
    Reader["arovyannt_public_reader (Views: published only)"]
    Route["Public Page / Metadata / Sitemap"]
  end

  Tx --> Job -->|"Retries w/ Backoff"| AuthInv
  AuthInv -->|"Withdraw / Unpublish"| Urgent
  AuthInv -->|"Ordinary Publish"| Routine
  Urgent & Routine --> Route
  Route -->|"Cache Miss (Singleflight)"| Reader
```

**Verified Next.js `16.5.3` Capabilities (`node_modules/next/dist/docs/`):**

- Current repo uses the **previous caching model** (`cacheComponents` is not set in `apps/web/next.config.ts`): `unstable_cache(fn, keyParts, { tags, revalidate })` + two-arg `revalidateTag(tag, profile)` / `revalidatePath(path)`. _(Single-arg `revalidateTag(tag)` is deprecated in `16.5.3`!)_
- Next.js `16.5.3` also offers `cacheComponents: true` + `partialPrefetching: true` (`'use cache'`, `cacheTag`, `cacheLife`). **Recommendation (`P-M05-07`):** Stay on the existing stable model with `unstable_cache` + `revalidateTag(tag, { expire: 0 })` for minimal blast radius to M03 Hero V4 during M05 — OR opt in explicitly to `cacheComponents: true` only after verifying zero regression on Hero V4 SSR/LCP/PPR!
- **Cache-Key & Tag Taxonomy (strictly bounded, zero query-param/user cardinality):**
  - `cms:nav` (header/footer navigation), `cms:seo` (global metadata), `cms:sitemap` (XML sitemap), `cms:home` (homepage CMS blocks), `cms:services`, `cms:service:<slug>`, `cms:products`, `cms:product:<slug>`, `cms:insights`, `cms:insight:<slug>`, `cms:about`, `cms:legal:<policyType>`.
  - Tag lengths well under Next.js's `256`-char limit; **never** derive cache keys from cookies, auth headers, `searchParams`, or user IDs.
  - **Strict draft & preview isolation:** Authenticated preview route lives in **`apps/admin`** (`/cms/preview/[id]`, protected by M04 session + `Cache-Control: private, no-store`) — drafts **never** enter `apps/web`'s cache or `public_published_content_v`!
  - **Withdrawn content rule:** Unpublish / legal withdrawal calls `revalidateTag(tag, { expire: 0 })` AND sets `Cache-Control: s-maxage=60, stale-while-revalidate=0` (or platform CDN purge adapter hook) so stale edge caches cannot serve withdrawn legal/sensitive pages beyond `0–60s`.
  - **Monotonic version guard:** `cache_invalidation_events` records `revision_version` + `event_id`; replayed or older invalidation requests (`revision_version < last_applied_version`) are ignored cleanly (never regressing fresh content!).
  - **Stampede protection:** In-process promise coalescing per cache key inside `apps/web` + bounded TTLs (`revalidate: 3600` for routine, `300` for listings/sitemap, `0` after withdrawal) + retry backoff in Admin job queue.
  - **Observability honesty:** Next.js / Vercel do **not** expose raw cache memory size or exact CDN eviction/hit-ratio APIs to app code. M05 tracks **what we own reliably**: invalidation attempts, failures, latency, revision skew, tag count, and synthetic canary freshness probes — reporting provider-level cache internals explicitly as `unavailable`.
  - **Cache freshness target (`D-42` / `P-M05-07`):** Target public content freshness within **2 minutes** under normal operational conditions (**measurable engineering target, NOT an established SLA**). If on-demand cross-app invalidation fails, retries execute via `background_jobs` with backoff and escalate via critical alerts + the hourly recovery sweep (explicit degraded mode; sensitive/legal withdrawals never intentionally serve stale fallback content).
- **Scheduler timing (`D-46` / `P-M05-11`):** Event-driven nudges plus an **hourly recovery sweep** (temporary GitHub Actions scheduler for eligible dev/Preview environments; production-grade autonomous orchestration remains M12). **No minute-exact scheduling or guaranteed execution timing is claimed during M05.**
- **Docker / self-hosted compatibility (`D-33`):** Single-container `next start` works via built-in disk/memory cache; multi-replica Docker deployments plug into Next.js's documented `cacheHandler` interface (optional Redis/shared handler in M12/M13) without changing application code.

---

## 9. Proposed Database Entity Relationship Diagram (Additive Only)

**Zero modifications to M04's 24 tables** (except optional additive `role_permissions` / `permissions` seed rows — zero breaking changes to `develop` `686fbb8`!).

```mermaid
erDiagram
  content_items ||--o{ content_revisions : has
  content_items ||--o{ legal_content_versions : archives
  content_revisions ||--o{ content_media_refs : references
  media_assets ||--o{ content_media_refs : used_by
  content_revisions ||--o{ content_approval_requests : submits
  content_approval_requests ||--o{ content_approval_decisions : collects
  content_revisions ||--o{ content_schedules : schedules
  content_items ||--o{ cache_invalidation_events : triggers
  vendor_subscriptions ||--o{ vendor_renewal_history : logs
  vendor_subscriptions ||--o{ subscription_reminders : schedules
  newsletter_subscribers ||--o{ newsletter_consent_events : records
  newsletter_subscribers ||--o{ newsletter_deliveries : tracks
  background_jobs ||--o{ job_attempts : executes
  health_check_runs ||--o{ health_check_findings : reports
```

### Summary of Proposed Additive Tables (20 Additive Tables — Total 44 + 2 SQL Views)

1. **CMS Core (6):**
   - `content_items` (`id`, `content_type`, `slug`, `classification` `'ordinary'|'legal'|'critical'`, `section_visibility_json`, `current_published_revision_id`, `published_version_number`, `status`, `seo_meta_json`, `version`, timestamps) — `UNIQUE(content_type, slug)`.
   - `content_revisions` (`id`, `content_item_id`, `revision_number`, `is_published_snapshot`, `body_ast_json`, `seo_snapshot_json`, `payload_hash` SHA-256, `change_summary`, `author_id`, `published_at_utc`, `pruned_at_utc`, `version`).
   - `legal_content_versions` (**immutable — runtime `SELECT, INSERT` only!** `id`, `content_item_id`, `previous_version_id`, `version_label`, `effective_at_utc`, `body_ast_json`, `content_hash`, `approval_request_id`, `published_by_user_id`, `published_at_utc`).
   - `content_approval_requests` (`id`, `content_item_id`, `revision_id`, `bound_payload_hash`, `classification`, `linked_governance_request_id` nullable FK to M04 `approval_requests`, `status`, `requested_by_user_id`, `urgent_bypass_reason`, `urgent_ack_phrase`).
   - `content_approval_decisions` (`id`, `request_id`, `reviewer_user_id`, `bound_payload_hash`, `decision`, `comment`, `created_at_utc`) — `UNIQUE(request_id, reviewer_user_id, bound_payload_hash)`.
   - `content_schedules` (`id`, `content_item_id`, `revision_id`, `bound_payload_hash`, `scheduled_for_utc`, `reminder_minutes_before`, `schedule_version`, `status` `'pending'|'executed'|'cancelled'|'failed'`, `job_id`, `created_by_user_id`).
2. **Media (2):**
   - `media_assets` (`id`, `object_key` UUID-based safe key, `env_prefix`, `bucket_scope`, `media_kind` `'image'|'pdf'`, `mime_type`, `byte_size`, `sha256_hash`, `width`, `height`, `alt_text`, `caption`, `visibility` `'private'|'public'`, `status` `'uploading'|'ready'|'quarantined'|'orphan_pending'|'deleted'`, `uploaded_by_user_id`).
   - `content_media_refs` (`id`, `media_asset_id`, `content_item_id`, `revision_id`, `ref_role` `'body'|'cover'|'og'|'document'`, `is_active_pin`).
3. **Cache & Outbox / Jobs (4):**
   - `cache_invalidation_events` (`id`, `event_id` UNIQUE, `content_item_id`, `revision_version`, `tags_json`, `paths_json`, `urgency` `'immediate'|'swr'`, `status` `'pending'|'applied'|'failed'`, `last_error`, `applied_at_utc`).
   - `outbox_events` (`id`, `event_id` UNIQUE, `aggregate_type`, `aggregate_id`, `event_type`, `payload_json`, `status`, `created_at_utc`, `dispatched_at_utc`).
   - `background_jobs` (`id`, `idempotency_key` UNIQUE, `job_type`, `env_marker`, `payload_json`, `run_after_utc`, `locked_at_utc`, `lease_expires_at_utc`, `locked_by`, `attempt_count`, `max_attempts`, `status` `'queued'|'running'|'succeeded'|'failed'|'dead_letter'|'cancelled_stale'`, `last_error_redacted`, `schedule_version`).
   - `job_attempts` (`id`, `job_id`, `attempt_number`, `started_at_utc`, `finished_at_utc`, `duration_ms`, `outcome`, `error_summary_redacted`).
4. **Vendor Subscriptions (3):**
   - `vendor_subscriptions` (`id`, `vendor_name`, `service_name`, `category`, `billing_cycle` `'monthly'|'quarterly'|'annual'|'custom'`, `amount_minor`, `currency` ISO-4217, `start_date_utc`, `next_renewal_at_utc`, `owner_user_id`, `status` `'active'|'approaching'|'overdue'|'cancelled'|'expired'`, `reminder_offsets_json` default `[1m,15d,7d,3d,2d,1d]`, `notes_non_sensitive`). _(Zero card numbers, zero vendor passwords/API keys!)_
   - `vendor_renewal_history` (`id`, `subscription_id`, `renewed_at_utc`, `period_start_utc`, `period_end_utc`, `amount_minor`, `currency`, `is_early_renewal`, `recorded_by_user_id`, `note`).
   - `subscription_reminders` (`id`, `subscription_id`, `renewal_cycle_anchor_utc`, `offset_code`, `due_at_utc`, `dedup_key` UNIQUE, `status` `'scheduled'|'sent'|'cancelled_recalc'|'failed'`, `job_id`).
5. **Newsletter (3 — Strictly Isolated From Vendor Subscriptions):**
   - `newsletter_subscribers` (`id`, `email_normalized` UNIQUE lowercase, `status` `'pending'|'active'|'unsubscribed'|'deleted'`, `source`, `confirm_token_hash`, `unsubscribe_token_hash`, `consented_at_utc`, `unsubscribed_at_utc`, `deleted_at_utc`, `suppression_reason`).
   - `newsletter_consent_events` (`id`, `subscriber_id`, `event_type` `'opt_in_requested'|'confirmed'|'unsubscribed'|'deleted'`, `source`, `policy_version`, `occurred_at_utc`, `redacted_ip_hash`).
   - `newsletter_deliveries` (`id`, `subscriber_id`, `campaign_ref`, `provider`, `external_message_id`, `status`, `attempted_at_utc`).
6. **Health & Maintenance Reports (2):**
   - `health_check_runs` (`id`, `run_type` `'nightly'|'on_demand'|'pre_maint'|'post_maint'`, `env_marker`, `overall_status` `'healthy'|'degraded'|'failed'|'unknown'`, `started_at_utc`, `finished_at_utc`, `duration_ms`, `summary_json`).
   - `health_check_findings` (`id`, `run_id`, `component`, `status`, `finding_summary`, `corrective_action`, `action_outcome`, `unresolved`).
7. **Published-Only SQL Views (for `arovyannt_public_reader`):**
   - `public_published_content_v` (joins `content_items.current_published_revision_id` → `content_revisions` where `status = 'published'`).
   - `public_published_media_v` (`media_assets` where `visibility = 'public' AND status = 'ready'` referenced by published revisions).

_(Note: Count = 6 + 2 + 4 + 3 + 3 + 2 = **20** additive tables → **44** total tables + **2** read-only SQL views!)_

---

## 10. Proposed Role & Permission Matrix (M05 Additions)

All M04 rules remain unchanged: default-deny, `deny` overrides `grant`, `super_administrator` holds **zero** director quorum voting rights, and **all** `director` accounts hold equal governance authority.

| Permission Key (New = `*`)                              |       Super Admin        |         Director         | Administrator |      Content Manager      |        Viewer         |
| ------------------------------------------------------- | :----------------------: | :----------------------: | :-----------: | :-----------------------: | :-------------------: |
| `content:read` _(existing)_                             |           Yes            |           Yes            |      Yes      |            Yes            |          Yes          |
| `content:write` _(existing)_                            |           Yes            |        — _(opt)_         |      Yes      |            Yes            |           —           |
| `content:preview`*                                      |           Yes            |           Yes            |      Yes      |            Yes            |    Yes (read-only)    |
| `content:approve_ordinary`* _(1 peer, no self-approve)_ |            —             |           Yes            |   — _(opt)_   |            Yes            |           —           |
| `content:publish_ordinary`*                             |           Yes            |           Yes            |       —       |            Yes            |           —           |
| `content:publish_urgent`* _(typed `I AM RESPONSIBLE`)_  |            —             |           Yes            |       —       | Yes _(policy-controlled)_ |           —           |
| `content:publish_legal`* _(after 2-director quorum)_    | Yes _(post-quorum only)_ | Yes _(post-quorum only)_ |       —       |             —             |           —           |
| `content:unpublish`* / `content:rollback`*              |           Yes            |           Yes            |       —       |   Yes _(ordinary only)_   |           —           |
| `content:schedule`*                                     |           Yes            |           Yes            |       —       |     Yes _(ordinary)_      |           —           |
| `media:read`* / `media:upload`*                         |        Yes / Yes         |         Yes / —          |   Yes / Yes   |         Yes / Yes         | Yes (public/meta) / — |
| `media:delete`* _(reference-checked)_                   |           Yes            |            —             |      Yes      | Yes _(own unreferenced)_  |           —           |
| `subscriptions:read`* / `subscriptions:manage`*         |        Yes / Yes         |        Yes / Yes         |    Yes / —    |           — / —           |         — / —         |
| `newsletter:read`* / `newsletter:manage`*               |        Yes / Yes         |         Yes / —          |   Yes / Yes   |           — / —           |         — / —         |
| `newsletter:export_delete`* _(privacy/DPDP)_            |           Yes            |            —             |       —       |             —             |           —           |
| `jobs:read`* / `jobs:retry`*                            |        Yes / Yes         |         Yes / —          |    Yes / —    |           — / —           |         — / —         |
| `ops:health:read`* / `ops:maintenance:run`*             |        Yes / Yes         |         Yes / —          |    Yes / —    |           — / —           |         — / —         |
| `analytics:read`* _(M10 GA4 slot)_                      |            —             |      Yes _(09-M02)_      |       —       |             —             |           —           |
| `governance:requests:review` _(existing M04)_           |          **NO**          |         **Yes**          |    **NO**     |          **NO**           |        **NO**         |

_(Owner confirmation required in `P-M05-04` for exact assignment of `content:publish_urgent` and `subscriptions:manage`.)_

---

## 11. Infrastructure & Provider Comparison (Verified Official Docs, Dec 2026)

### 11.1 S3-Compatible Object Storage (Media Library — No Provisioning Yet)

| Provider                         | Free Tier (Monthly)                           | Standard Storage Beyond Free                                     | API Ops Beyond Free               | Egress                                                                 | APAC / India Region                                                     | Regional & Portability Verdict                                                                                                     |
| -------------------------------- | --------------------------------------------- | ---------------------------------------------------------------- | --------------------------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| **Cloudflare R2**                | **10 GB**, 1M Class A, 10M Class B            | `$0.0185/GB-mo` _(new PAYG; `$0.015` grandfathered to Mar 2027)_ | `$4.50/M` A, `$0.36/M` B          | **$0 (Free)**                                                          | `apac` **hint only** _(no strict SG/IN jurisdiction lock — EU/US only)_ | **Best cost/egress pick** for non-PII public/admin images & PDFs; full S3 API (`@aws-sdk/client-s3` or lightweight signed S3 REST) |
| **Backblaze B2**                 | **10 GB always free**                         | `$6.95/TB-mo` (`$0.00695/GB`)                                    | Class A/B/C **Free**              | 3× stored free; `$0.01/GB` after _(free via CF/Fastly)_                | **None** (US-W/E, EU, CA only)                                          | Weak `D-33` regional proximity for India/Singapore users; great future encrypted backup candidate (M12)                            |
| **AWS S3 (`ap-south-1` Mumbai)** | 5 GB, 20k GET, 2k PUT _(12 mo for new accts)_ | `~$0.025/GB-mo` (+18% GST via AISPL)                             | `$0.005/1k` PUT, `$0.0004/1k` GET | 100 GB free, then `~$0.09–0.109/GB`                                    | **Strict India `ap-south-1`** / SG `ap-southeast-1`                     | Best if strict India residency is ever mandated; higher egress & post-free-tier complexity                                         |
| **Supabase Storage**             | 1 GB total, 50 MB max file                    | Pro plan required (`$25/mo+`)                                    | Bundled                           | 5 GB uncached + 5 GB cached _(shared w/ DB)_; **pauses after 7d idle** | SG / Mumbai selectable                                                  | Poor standalone pick (low 1 GB cap, 7d pause, shared egress)                                                                       |

**Verified Sources:**

- Cloudflare R2 Pricing & Locations: `https://developers.cloudflare.com/r2/pricing/`, `https://developers.cloudflare.com/r2/reference/data-location/`
- Backblaze B2 Pricing & Regions: `https://www.backblaze.com/cloud-storage/pricing`, `https://www.backblaze.com/docs/cloud-storage-about-regions`
- AWS S3 Pricing (`ap-south-1`): `https://aws.amazon.com/s3/pricing/`
- Supabase Storage & Billing: `https://supabase.com/docs/guides/storage/management/s3-compatibility`, `https://supabase.com/pricing`

### 11.2 Scheduler & Background Execution Options

| Option                                      | Min Interval     | Jitter / Timing                                                                | Preview Support                   | Cost                                 | Portability (`D-33`)       |
| ------------------------------------------- | ---------------- | ------------------------------------------------------------------------------ | --------------------------------- | ------------------------------------ | -------------------------- |
| **Vercel Hobby Legacy Cron**                | **Once/day max** | Up to 60 min                                                                   | **NO (Production target only)**   | `$0`                                 | Low (Vercel manifest)      |
| **Vercel Pro Cron**                         | 1 min            | Tighter (1–15m)                                                                | **NO (Production target only)**   | `$20/mo/seat`                        | Low                        |
| **GitHub Actions `schedule`**               | **5 min**        | High load delays; **public repos disable after 60d idle**; default branch only | Yes (hits Preview URL if desired) | `$0` public / `2,000 min/mo` private | High (calls HMAC endpoint) |
| **Render Cron / Docker `cron` / `systemd`** | 1 min            | Exact                                                                          | Yes                               | Future hosting cost (M12)            | **Highest (OCI native)**   |

**Verified Sources:**

- Vercel Cron Jobs: `https://vercel.com/docs/cron-jobs`
- GitHub Actions Scheduled Events: `https://docs.github.com/en/actions/writing-workflows/choosing-when-your-workflow-runs/events-that-trigger-workflows#schedule`

### 11.3 Transactional vs. Marketing Email (`Resend`)

- **Free Tier (`$0`):** `3,000` transactional emails/month (`100/day` hard cap, `429` above cap), **`1,000` marketing contacts/month** (unlimited broadcasts to those contacts), `3` verified domains.
- **Pro Tier:** Transactional **`$20/mo`** (`50,000/mo`, no daily cap, `$0.90/1k` overage); Marketing **`$40/mo`** (`5,000` contacts).
- **Double Opt-In finding:** Resend's Contacts API (`POST /contacts`) **does not** provide a built-in DOI flag; we implement DOI directly in PostgreSQL (`status='pending'`) → send single-use hashed token via transactional `/emails` → verify click → activate (`status='active'`) and optionally sync to Resend Segment.

**Verified Source:** `https://resend.com/pricing`, `https://resend.com/docs/api-reference/contacts/create-contact`

---

## 12. Free-Tier & Operating Cost Feasibility Assessment

| Resource                          | Official Free Allowance                                                                                                     | M05 Dev/Preview Projection                                                                                                                                            | Headroom / Risk                                         |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| **Neon PostgreSQL** _(Free plan)_ | `100 CU-h/mo/project`, `1 GB` storage/project, `10` branches, `5 GB` egress, `6h` PITR _(verify live quota inside console)_ | `< 20 MB` extra schema/data; **1-min polling = ~180 CU-h (EXCEEDS!)**; **15-min polling = ~60 CU-h**; **30-min = ~30 CU-h**; **event-driven + 1h sweep = ~5–12 CU-h** | **Safe ONLY with sparse sweep + event-driven nudges**   |
| **Object Storage (R2)**           | `10 GB`, `1M` A, `10M` B, `$0` egress                                                                                       | `< 500 MB` images/PDFs, `< 10k` ops/mo                                                                                                                                | **>95% free headroom**                                  |
| **Resend**                        | `3,000/mo` (`100/day`), `1,000` contacts                                                                                    | `< 200` test/ops emails/mo (synthetic `.invalid` skipped in bulk tests)                                                                                               | **>93% free headroom**                                  |
| **Vercel (dev only, `D-34`)**     | Hobby `$0` _(commercial TOS & Admin Password Protection unresolved!)_                                                       | `sin1` compute, preview deploys                                                                                                                                       | **TOS/protection risk remains open (`D-32`/`D-34`)**    |
| **GitHub Actions**                | Unlimited public / `2,000 min/mo` private                                                                                   | Sparse sweep (`~15–30s/run` × `24/day` ≈ `360 min/mo`)                                                                                                                | Fits free tier even after `Private` conversion (`D-32`) |
| **Total M05 Incremental Spend**   | **`$0/month`** target                                                                                                       | **`INR 0`** during Batch A–F dev (within existing `INR 500–1,000/mo` historical non-binding planning target)                                                          | **Zero spend without owner approval**                   |

---

## 13. Security Threat Model & Failure-Mode Matrix (M05 Additions)

| Threat / Failure Mode                                  | Severity | Mitigation                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------ | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Stored XSS via CMS rich text**                       | High     | Zod-validated structured JSON AST only; React typed rendering; zero `dangerouslySetInnerHTML`; strict `https`/`mailto`/`tel` URL scheme allowlist (blocks `javascript:`, `data:`)                                                                                                 |
| **Draft / legal-preview leakage into public cache**    | Critical | Previews live exclusively on session-protected `apps/admin` (`private, no-store`); `apps/web` uses `arovyannt_public_reader` views exposing `status='published'` rows only                                                                                                        |
| **Withdrawn legal content served from stale cache**    | Critical | `revalidateTag(tag, { expire: 0 })` + `revalidatePath` + short CDN `s-maxage` (`60s`, `swr=0`) + immediate retry alert if revalidation fails                                                                                                                                      |
| **Malicious upload / SVG XSS / polyglot PDF**          | High     | Reject arbitrary SVGs by default (raster `png/jpeg/webp/avif` + `pdf` only); verify **magic-byte file signature** + MIME + extension + size limit; random UUID object keys; `Content-Disposition: attachment` for PDFs; `X-Content-Type-Options: nosniff`; private bucket default |
| **Forged / replayed `/api/internal/*` calls**          | Critical | HMAC-SHA256 over `timestamp.nonce.rawBody` using distinct `INTERNAL_JOB_SECRET` / `REVALIDATE_SECRET`, `±5m` window, durable nonce/event-id replay table, `timingSafeEqual`, rate limit                                                                                           |
| **Stale / unauthorized scheduled publish**             | High     | Re-verify `environment.identity`, `payload_hash`, `schedule_version`, active/allowlisted author, and valid 2-director quorum **inside the execution transaction**                                                                                                                 |
| **Duplicate job execution / serverless crash mid-job** | High     | `UNIQUE idempotency_key`, `FOR UPDATE SKIP LOCKED` atomic lease, lease expiry reaper, `AbortSignal` timeouts, bounded retries → `dead_letter`                                                                                                                                     |
| **Concurrent tab edit / silent overwrite**             | Medium   | Optimistic `version` check on draft save, autosave, approve, schedule & publish → `HTTP 409 CONFLICT`                                                                                                                                                                             |
| **Legal archive mutation / ordinary version loss**     | Critical | `legal_content_versions` granted `SELECT, INSERT` ONLY (`UPDATE/DELETE/TRUNCATE` revoked); pruning skips active-approval/schedule-pinned snapshots; `audit_events` intact                                                                                                         |
| **Orphan media deletion race**                         | Medium   | Reference scan across drafts + published + retained ordinary + legal archives; mark `orphan_pending` with grace period (e.g., 7 days) before delete                                                                                                                               |
| **Newsletter abuse / email enumeration / spam**        | High     | Durable PostgreSQL rate limit, honeypot/turnstile hook (M08), uniform anti-enumeration responses, DOI hashed token, one-click unsubscribe + suppression check, zero bulk sends to real recipients in M05 testing                                                                  |
| **Vendor credentials/card data in subscription notes** | High     | Schema-free plain metadata only; UI warning prohibiting card/credential storage; automatic redaction on audit logs; `audit_events` safe                                                                                                                                           |
| **Cross-env cache or storage pollution**               | Critical | Bucket prefix `<env>/` (or separate buckets), DB `environment.identity` assertion in both apps, distinct per-env HMAC secrets                                                                                                                                                     |
| **Prototype B / A animation violating brand or a11y**  | Low      | Preserve original emblem image untouched; CSS/overlay arcs only (no redrawing logo); `prefers-reduced-motion` static fallback; remove rejected code after owner pick                                                                                                              |

---

## 14. Semantic Status System Proposal (`P-M05-08`)

M04 currently hardcodes binary pills (`bg-pine text-mint` vs `bg-tint text-pine`) across `access-view.tsx`, `notifications-view.tsx`, `governance-view.tsx`, `audit-view.tsx`, and `overview-view.tsx` — making **revoked invitations**, **failed deliveries**, **denied audits**, and **rejected governance requests** visually indistinguishable.

Proposed WCAG 2.2 AA tokens (`>= 4.5:1` contrast against light surfaces — **requires explicit owner approval** because `AGENTS.md` §1 locks existing palette only):

| Semantic Tone | Meaning                                           | Background / Text / Border (Proposed)                       | Approx Contrast | Supporting Icon (Lucide)  |
| ------------- | ------------------------------------------------- | ----------------------------------------------------------- | --------------- | ------------------------- |
| **Green**     | Healthy, active, success, published               | `#EBF5EC` / `#0B2E1E` _(or existing Pine/Mint)_ / `#2E6A42` | `> 12:1`        | `CheckCircle2`            |
| **Amber**     | Warning, pending approval, approaching expiry     | `#FDF4E3` / `#6E4306` / `#B7791F`                           | `~6.8:1`        | `Clock` / `AlertTriangle` |
| **Red**       | Critical failure, rejected, denied, security risk | `#FBEAEA` / `#7A1F1F` / `#B42318`                           | `~6.7:1`        | `XCircle` / `ShieldAlert` |
| **Blue**      | Informational, scheduled, processing              | `#EAF2FB` / `#13447A` / `#2B6CB0`                           | `~8.0:1`        | `Info` / `CalendarClock`  |
| **Grey**      | Revoked, inactive, cancelled, unavailable         | `#ECEAE2` _(Tint)_ / `#3D5247` _(Secondary)_ / `#6B7D73`    | `~7.0:1`        | `MinusCircle` / `Ban`     |

_Never rely on colour alone: every badge renders icon + explicit human-readable text label._

---

## 15. Batch-Wise Implementation Plan & Measurable Acceptance Criteria

| Batch             | Scope                          | Subdivisions                                                                                                                                                                                                                                                                                                                                                             | Measurable Acceptance Criteria                                                                                                                                                                                                                                                                                                                                                                                                |
| ----------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A** _(current)_ | Architecture Validation        | Single doc batch                                                                                                                                                                                                                                                                                                                                                         | All 28 investigations, 5 diagrams, ERD, RBAC matrix, provider comparisons, cost math, threats, decisions & validations complete; zero code/DB/infra changes                                                                                                                                                                                                                                                                   |
| **B**             | Shared Foundations             | B1: Additive DB schema + `0002` migration + `roles-and-grants.sql` (`legal_content_versions`, `arovyannt_public_reader`) · B2: Contracts, permissions, audit actions, storage adapter, durable job queue + outbox + HMAC tick API                                                                                                                                        | `0002` backward-compatible with `develop` `686fbb8`; PGlite + live PG `legal_content_versions` `UPDATE/DELETE` denied; `arovyannt_public_reader` denied `users`/`sessions`/`drafts`; duplicate job `idempotency_key` blocked; lease recovery tested; HMAC replay/skew rejected; M04 `42/42` + E2E `13/13` green                                                                                                               |
| **C**             | Complete CMS                   | C1: Structured schemas + editor + draft autosave + concurrency + AST XSS defense · C2: S3 media adapter + magic bytes + refs + orphan scan · C3: Editorial + 2-director legal approvals + urgent `I AM RESPONSIBLE` + scheduling (IST/UTC) + retention (3 ordinary / unlimited legal) + rollback · C4: `apps/web` cached reader + cross-app `{ expire: 0 }` invalidation | Zero stored XSS (`script`/`javascript:` rejected); concurrent `409` edit conflict; self-approval & legal bypass blocked (`403`); legal archive immutable; ordinary pruned to 3 keeping audit & pinned snapshots; unpub withdrawal `expire: 0` serves 404/updated within `<= 5s` local / `< 60s` edge; zero draft leakage in `apps/web` cache; E2E draft → preview → approve → schedule → publish → rollback → unpublish green |
| **D**             | Business Management            | D1: Vendor subscriptions (`04-S01`), renewal/early-renewal recalculation, cost summaries, reminder offsets · D2: Newsletter subscribers (`04-S02`), DOI tokens, suppression, privacy delete, rate limits (zero bulk real-recipient sends)                                                                                                                                | Early renewal cancels obsolete reminders & creates new cycle with zero duplicates; zero card/credential fields allowed; vendor vs newsletter tables/routes/perms 100% isolated; DOI pending→active & unsubscribe suppression verified; privacy delete preserves non-PII consent log; rate-limit `429` verified                                                                                                                |
| **E**             | Operational Intelligence       | E1: Semantic status system across M04 + M05 (incl. revoked invitations!) · E2: Fixed-layout role-aware Operational Command Centre (independent card states, freshness, `analytics:read` stub) · E3: Nightly `02:00 AM IST` health-check & bounded cache-maintenance handlers + reports                                                                                   | Zero hardcoded binary pills left in M04/M05 status columns; axe WCAG contrast `0` violations across Chromium & WebKit; Viewer/CM/Admin/Director see strictly permitted dashboard cards; failing health probe degrades single card only (zero fake green); maintenance retries failed invalidations without blanket flush                                                                                                      |
| **F**             | Final Integration & Acceptance | F1: Temporary loading Prototypes A & B below public hero (gated dev/Preview only) → owner picks 1 → remove comparison + rejected code · F2: Full security, perf, query-budget, a11y, M04 regression, Preview verification & formal docs                                                                                                                                  | Selected animation respects `prefers-reduced-motion` & keeps existing auth duplicate-submit lock intact; rejected prototype completely removed; zero new `N+1` queries on Overview; `verify` + Chromium/WebKit E2E + hosted Preview smoke green; updated KB/blog register with **real measured outcomes**                                                                                                                     |

---

## 16. Dependencies on M06–M13 (Milestone Boundaries)

- **M06–M07 (Public Homepage / 3D / Services / Products):** Consume `public_published_content_v` & `cms:*` tags; do **not** redesign public pages inside M05.
- **M08 (About / Directors / Insights / Public Newsletter Signup `08-S01`):** Adds public signup form, article-update triggers, and final director biographies (no invented bios in M05).
- **M09 (Contact / Enquiries / Attachments / WhatsApp):** Reuses M05 S3 adapter with private **quarantine** + malware scanning (`07-M08`, `07-M09`).
- **M10 (Legal Pages / Cookie Consent / GA4 `09-M01`–`09-M08` / Privacy `18-S01`):** Supplies legally reviewed policy copy, consent gate, live GA4 feed into M05's `analytics:read` Command Centre slot, and privacy deletion policy.
- **M11 (SEO / Hardening / AI Assistant `11-S01` / `D-28` review):** Nonce-based CSP, `D-28` SC 2.2.2 review, real-device `E11`, read-only RAG assistant (reuses KB + static `BrandEmblem`).
- **M12 (Phase 2 Ops):** OCI Dockerfiles (`16-S02`), external cron/worker orchestration for `02:00 AM IST` checks, Sentinel Telegram Bot (`13-S01`/`13-S02`), independent encrypted S3 backups + off-DB audit archive, CI/CD.
- **M13 (Phase 3 Release):** Legal sign-off, GitHub repo `Private` conversion (`D-32`), two-host OCI portability demo (`16-S06`), Search Console, domain cutover.

---

## 17. Owner-Approved Decisions Record (`D-36`–`D-47`, 31 December 2026)

All twelve Batch A decisions were **formally approved** by Shashank Gupta with the conditions recorded in [APPROVED_DECISIONS.md](../decisions/APPROVED_DECISIONS.md) (`D-36`–`D-47`) and [PENDING_DECISIONS.md](../decisions/PENDING_DECISIONS.md):

1. **`P-M05-01` → `D-36`:** Fixed predefined sections, zero reordering; optional-section visibility toggles only; Hero V4 preserved.
2. **`P-M05-02` → `D-37`:** Promote `04-N01` & `04-N02` into M05; explicit IST/UTC scheduling; rollback creates a new draft following full approval policy.
3. **`P-M05-03` → `D-38`:** Ordinary max `3` published snapshots (incl. current); legal unlimited runtime-immutable archive; active/scheduled pins protected; audit permanent.
4. **`P-M05-04` → `D-39`:** Ordinary 1 CM peer (no self-approve; urgent `I AM RESPONSIBLE` bypass for directors & explicitly authorized CMs); legal/critical 2-director quorum (no bypass, no Super Admin override; approver dialog without typed phrase; final author `I CONFIRM` + `5m` critical re-auth); vendor subs: Super Admin/Director manage, Admin read-only, others denied.
5. **`P-M05-05` → `D-40`:** Dedicated read-only `arovyannt_public_reader` SQL role restricted to `public_published_content_v` & `public_published_media_v` (plus `get_db_env_marker()` for fail-closed env verification; amending M04 `apps/web` zero-DB note).
6. **`P-M05-06` → `D-41`:** Cloudflare R2 Standard (`apac` hint, no guaranteed SG/IN legal residency — benchmark latency from Singapore before acceptance); images `<= 10 MB`, PDFs `<= 15 MB`, auto optimization, no arbitrary SVGs, no video, zero provisioning/spend yet.
7. **`P-M05-07` → `D-42`:** Retain `unstable_cache` + two-arg `revalidateTag` (`{ expire: 0 }` for withdrawals); no Cache Components migration; `<= 2m` normal freshness engineering target (not SLA); degraded-mode behavior documented.
8. **`P-M05-08` → `D-43`:** Approve 5 semantic status colour families (Green/Amber/Red/Blue/Grey) as a controlled semantic-only exception to `AGENTS.md` §1 (icon + label + WCAG 2.2 AA contrast in both themes).
9. **`P-M05-09` → `D-44`:** Tiptap open-source core (validated in Batch C; zero paid plugins), canonical Zod-validated JSON AST, zero raw HTML/`dangerouslySetInnerHTML`, Philosopher headings / Manrope body, **zero italics (incl. synthetic)**, paste normalization + server-side enforcement.
10. **`P-M05-10` → `D-45`:** Vendor reminders at `1m/15d/7d/3d/2d/1d`, **renewal date**, **daily × 3 overdue**, **weekly thereafter**; permanent history; dedup per occurrence/cycle/channel; early renewal cancels obsolete; in-app/email M05, Telegram contract M12.
11. **`P-M05-11` → `D-46`:** Event-driven + **hourly recovery sweep** on PostgreSQL durable jobs/outbox; GitHub Actions temporary scheduler for eligible dev/Preview; Neon Free compute projections are estimates; zero minute-exact claims; production orchestration M12.
12. **`P-M05-12` → `D-47`:** Temporary Prototype A/B comparison below public hero on dev/Preview only (never `main`/prod); non-destructive CSS overlays for B; static reduced-motion fallback; remove rejected prototype after selection.

---

## 18. Known Limitations & Unresolved Blockers

- **No autonomous sub-hourly scheduling on Vercel Hobby Preview** — cannot be marked autonomously verified on Preview until backed by an authorized external scheduler or M12 runtime.
- **No provider-level cache size/eviction telemetry** from Next.js/Vercel — dashboard reports owned invalidation/canary metrics and labels provider internals `unavailable`.
- **Raster emblem constraint on Prototype B** — original supplied emblem is PNG/WebP, not vector SVG; filling three internal arcs must use non-destructive overlay/clip layers without redrawing or altering the supplied artwork.
- **Image optimization host memory** — `sharp` inside container/serverless environments needs memory validation on the chosen M12 host.
- **All M04 open items remain unresolved** (`D-28` SC 2.2.2 M11, `D-32`/`D-34` Vercel Hobby TOS & Admin Preview protection, public repo `Private` conversion pre-launch, `P-DEPS` `drizzle-kit` 4 moderate dev-only advisories, Gmail Spam placement, `P-AUTH` recovery/deadlock/cancel policies, Firefox macOS `27.2.1` crash, `E11` real devices, manual screen reader).
