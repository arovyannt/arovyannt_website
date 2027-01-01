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

| Capability                                                                                                                                                                  | Target Milestone          | Current Status                                                                                                                                                                                                                                            |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Structured CMS, Content Publishing, Dual Retention & Cross-App Caching** (`04-M02`–`04-M12`, `04-S04`–`04-S07`, `16-S09`)                                                 | M05 (Batch B–C)           | **B1–B2 & Batch C implemented** (`/content` mobile cards + desktop table, `/content/[id]` inline urgent re-auth, MIT Tiptap, `/media`, `apps/web` reader + `/api/internal/revalidate`); pending owner acceptance & Vercel Preview vars                    |
| **S3-Compatible Media Library** (images ≤ 5 MB, PDFs ≤ 10 MB; video/SVG excluded; private by default; Sharp optimization; env-scoped SHA-256 dedup; reference-safe cleanup) | M05 (Batch B–C)           | **Live Cloudflare R2 verified on `arovyannt-media-dev` & `arovyannt-media-preview`** (S3 adapter, presigned staging, Sharp WebP/PNG, dedup, cross-bucket denial; dev CORS `http://localhost:3001` verified); Vercel Preview env vars pending owner config |
| **Durable PostgreSQL Job Queue & Scheduler Adapter** (`16-S08`, HMAC-signed trigger, leases, retries, DLQ)                                                                  | M05 (Batch B–E)           | B1–B2 **verified on Neon dev & local HTTP `tick`**; hosted Preview `tick` returned `HTTP 401` (Vercel Deployment Protection, bypass not enabled); `<= 64 KB` body cap & external cron sweep remain Batch E/M12                                            |
| **Company Subscription Management** (paid vendor services, renewal reminders at 1 month / 15 / 7 / 3 / 2 / 1 days; zero cards/credentials)                                  | M05 (Batch D) / M12       | Planned (`04-S01`, `13-S01`); renewal-day/overdue/dedup details pending owner confirmation (`P-M05-10`)                                                                                                                                                   |
| **Newsletter Subscriptions** (separate from company paid services — email-only, double opt-in, unsubscribe, suppression, privacy delete)                                    | M05 (Batch D) / M08 / M10 | Planned (`04-S02`, `08-S01`, `18-S01`); public signup form remains M08                                                                                                                                                                                    |
| **Operational Command Centre, Intelligence Centre & 5-Tone Semantic Status System** (`04-S08`, `17-S01`–`17-S06`, `D-43`, `D-48`–`D-50`)                                    | M05 (Batch E) / M06–M12   | Semantic status exception (`D-43`), Intelligence Centre 3-card design (`D-49`), privacy-conscious analytics (`D-48`), and R2 storage/optimisation formula (`D-50`) approved — **UI & analytics runtime not yet implemented**                              |
| **Branded Loading Animation Prototypes** (`04-S09` — Prototypes A & B selection, cleanup of rejected prototype)                                                             | M05 (Batch F)             | Planned (`D-47`) — **not yet implemented**                                                                                                                                                                                                                |
| **Legal Pages, Cookie Consent & GA4 Analytics**                                                                                                                             | M10                       | Planned (M05 provides immutable legal archive & `analytics:read` stub only)                                                                                                                                                                               |
| **Admin AI Assistant** (read-only, role-aware, authz-before-retrieval, reuses static `BrandEmblem` per `04-S03`, floating/draggable + keyboard positioning alternative)     | M11                       | Planned (`11-S01`); provider, model, retrieval architecture, and cost require owner approval                                                                                                                                                              |
| **Telegram Sentinel, External Cron & Encrypted Backups**                                                                                                                    | M12                       | Planned (`13-S01`, `13-S02`, `16-S02`); PII/secret rejection enforced                                                                                                                                                                                     |
| **GitHub Peer-Review Governance Integration**                                                                                                                               | M12–M13                   | Unavailable (`16-S01`); toggle locked until supported API integration exists                                                                                                                                                                              |

## Owner Decisions & Deferred Register

- **M05 Batch A decisions (`D-36`–`D-47`):** **Formally approved** (31 Dec 2026). Batch B1 database foundations are verified on Neon `development` and `preview` (1 Jan 2027; `production` untouched). **Batch B2** backend services, additive `44`-permission RBAC seed (applied on dev & preview), public-reader helper, and local HTTP `POST /api/internal/jobs/tick` are verified locally / on Neon dev pending owner acceptance; hosted Preview `INTERNAL_JOB_SECRET` configuration, Batch C–F UI, R2 provisioning, and scheduled sweeps are **not yet available** to console users.
- **Carried-forward M04 deferred follow-up register (`docs/decisions/PENDING_DECISIONS.md`):** director MFA-loss & quorum deadlock recovery procedures, optional exceptional administrative cancellation policy, optional live session-policy JSON update, Vercel Hobby commercial-use eligibility & Admin Preview protection (`D-32`/`D-34`), pre-launch repository `Private` conversion (`D-32`), `drizzle-kit` moderate dev-only advisories, Gmail Spam placement, Firefox macOS crash, real-device `E11`, manual screen-reader pass, and `D-28` SC 2.2.2 exception (M11). Deferral is **not** risk acceptance or waiver.
