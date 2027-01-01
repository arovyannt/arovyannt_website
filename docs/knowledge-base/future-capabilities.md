---
id: kb-future-capabilities
title: Planned and Unavailable Capabilities
summary: Clearly separates planned future milestone modules from currently implemented Admin Console capabilities.
module: roadmap
audience:
  - viewer
  - content_manager
  - director
  - administrator
  - super_administrator
visibility: general
requiredPermissions:
  - admin:overview:read
milestone: M04
status: planned
sources:
  - docs/traceability/REQUIREMENTS_MATRIX.md
  - docs/decisions/PENDING_DECISIONS.md
lastVerified: 2027-01-01
keywords:
  - roadmap
  - planned
  - cms
  - media
  - subscriptions
  - newsletter
  - ai assistant
  - telegram
  - github
  - dashboard
---

# Future Capabilities (Not Yet Implemented)

This page tracks planned or pending items so console users and future retrieval systems never treat roadmap items as currently active features. _(M04 capabilities — Google OAuth SSO, Resend live email delivery, and the permanent `develop` Admin Preview deployment — are now implemented; see [Authentication](./authentication.md) and [Hosting Independence & Deployment Portability](./hosting-and-portability.md).)_

| Capability                                                                                                                                                              | Target Milestone          | Current Status                                                                                                                                                                                    |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Structured CMS, Content Publishing, Dual Retention & Cross-App Caching** (`04-M02`–`04-M12`, `04-S04`–`04-S07`, `16-S09`)                                             | M05 (Batch B–C)           | B1 DB verified on Neon dev/preview; **B2 backend services/contracts/public-reader implemented locally** (pending review & live Neon permission seed); **Batch C UI & editor not yet implemented** |
| **S3-Compatible Media Library** (images + PDFs; video excluded; private by default; magic-byte validation; reference-safe cleanup)                                      | M05 (Batch B–C)           | B1 schema & **B2 adapter interface + magic-byte/ref-safe service + in-memory test driver implemented locally**; Cloudflare R2 (`D-41`) **not yet provisioned**; upload UI pending Batch C         |
| **Durable PostgreSQL Job Queue & Scheduler Adapter** (`16-S08`, HMAC-signed trigger, leases, retries, DLQ)                                                              | M05 (Batch B–E)           | B1 schema & **B2 queue/outbox/HMAC/nonce replay + `POST /api/internal/jobs/tick` implemented locally**; `INTERNAL_JOB_SECRET`, live HTTP tick test & external sweep cron pending Batch E / M12    |
| **Company Subscription Management** (paid vendor services, renewal reminders at 1 month / 15 / 7 / 3 / 2 / 1 days; zero cards/credentials)                              | M05 (Batch D) / M12       | Planned (`04-S01`, `13-S01`); renewal-day/overdue/dedup details pending owner confirmation (`P-M05-10`)                                                                                           |
| **Newsletter Subscriptions** (separate from company paid services — email-only, double opt-in, unsubscribe, suppression, privacy delete)                                | M05 (Batch D) / M08 / M10 | Planned (`04-S02`, `08-S01`, `18-S01`); public signup form remains M08                                                                                                                            |
| **Operational Command Centre, 5-Tone Semantic Status System & Health-Check Contracts** (`04-S08`, `17-S01`–`17-S03`)                                                    | M05 (Batch E)             | Semantic status exception approved (`D-43`); B1 health schema done — **Batch E UI & token implementation not yet started**                                                                        |
| **Branded Loading Animation Prototypes** (`04-S09` — Prototypes A & B selection, cleanup of rejected prototype)                                                         | M05 (Batch F)             | Planned (`D-47`) — **not yet implemented**                                                                                                                                                        |
| **Legal Pages, Cookie Consent & GA4 Analytics**                                                                                                                         | M10                       | Planned (M05 provides immutable legal archive & `analytics:read` stub only)                                                                                                                       |
| **Admin AI Assistant** (read-only, role-aware, authz-before-retrieval, reuses static `BrandEmblem` per `04-S03`, floating/draggable + keyboard positioning alternative) | M11                       | Planned (`11-S01`); provider, model, retrieval architecture, and cost require owner approval                                                                                                      |
| **Telegram Sentinel, External Cron & Encrypted Backups**                                                                                                                | M12                       | Planned (`13-S01`, `13-S02`, `16-S02`); PII/secret rejection enforced                                                                                                                             |
| **GitHub Peer-Review Governance Integration**                                                                                                                           | M12–M13                   | Unavailable (`16-S01`); toggle locked until supported API integration exists                                                                                                                      |

## Owner Decisions & Deferred Register

- **M05 Batch A decisions (`D-36`–`D-47`):** **Formally approved** (31 Dec 2026). Batch B1 database foundations are applied and security-validated on Neon `development` and `preview` (1 Jan 2027; `production` untouched). **Batch B2** backend contracts, `44`-key RBAC seed definitions, CMS/media/job services, public-reader helper, and `POST /api/internal/jobs/tick` are implemented locally pending owner review and live Neon permission seeding. Batch C–F UI, R2 provisioning, and scheduled sweeps are **not yet available** to console users.
- **Carried-forward M04 deferred follow-up register (`docs/decisions/PENDING_DECISIONS.md`):** director MFA-loss & quorum deadlock recovery procedures, optional exceptional administrative cancellation policy, optional live session-policy JSON update, Vercel Hobby commercial-use eligibility & Admin Preview protection (`D-32`/`D-34`), pre-launch repository `Private` conversion (`D-32`), `drizzle-kit` moderate dev-only advisories, Gmail Spam placement, Firefox macOS crash, real-device `E11`, manual screen-reader pass, and `D-28` SC 2.2.2 exception (M11). Deferral is **not** risk acceptance or waiver.
