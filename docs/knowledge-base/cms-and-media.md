---
id: kb-cms-and-media
title: Structured CMS, Publishing Workflows & Media Library
summary: Operational guide for the M05 Batch C Content Inventory, MIT Tiptap editor, revision/rollback flows, publishing governance, scheduling, Media Library, and read-only public delivery.
module: cms
audience:
  - viewer
  - content_manager
  - director
  - administrator
  - super_administrator
visibility: general
requiredPermissions:
  - content:read
milestone: M05
status: implemented
sources:
  - apps/admin/src/components/content-inventory-view.tsx
  - apps/admin/src/components/content-detail-view.tsx
  - apps/admin/src/components/cms-tiptap-editor.tsx
  - apps/admin/src/components/media-library-view.tsx
  - packages/auth/src/cms-service.ts
  - apps/web/src/lib/public-content.ts
  - apps/web/src/app/api/internal/revalidate/route.ts
lastVerified: 2027-01-01
keywords:
  - cms
  - content
  - tiptap
  - revisions
  - rollback
  - publishing
  - scheduling
  - withdrawal
  - media
  - revalidate
---

# Structured CMS, Publishing Workflows & Media Library

The M05 Batch C Admin Console modules provide structured content authoring (`/content`, `/content/[id]`), private-by-default media asset management (`/media`), and a read-only public delivery boundary for `apps/web`.

## Content Inventory & Editor (`/content`, `/content/[id]`)

- **Fixed sections, zero page-builder reordering (`D-36`):** Content types enforce predefined sections. Only approved optional sections can be toggled visible or hidden under **SEO & Sections**.
- **MIT open-source Tiptap editor (`D-44`):** Stores canonical Zod-validated JSON AST blocks (`CmsBodyAstSchema`) with zero raw HTML injection and zero `dangerouslySetInnerHTML`.
- **Typography guardrails:** Supports paragraphs, `H2`–`H4` headings, bold, underline, inline/block code, bullet/ordered lists, blockquotes, horizontal rules, and allowlisted links (`https`, `http`, `mailto`, `tel`, single-slash relative paths). **Italics and strikethrough are disabled** in both toolbar and paste sanitizer and rejected server-side.
- **Draft isolation & conflict handling:** Saving a draft creates a new revision (`r2`, `r3`, …) without changing live public content. Optimistic concurrency returns `HTTP 409` if another user saved a newer version; local edits remain visible until you reload.

## Revisions, Diff & Safe Rollback (`D-37`, `D-38`)

- **Ordinary retention:** Retains the latest `3` published snapshots (including the live version), protecting any revision pinned to an active approval or pending schedule.
- **Legal/critical retention:** Writes immutable published records into `legal_content_versions` (`SELECT, INSERT` only for the runtime role).
- **Rollback:** **Restore as draft** always creates a brand-new draft revision. It never replaces live public content directly and must pass the normal approval workflow.

## Approval, Urgent Bypass & Legal Quorum (`D-39`)

- **Ordinary content:** Requires one independent peer approval (authors cannot approve their own submission). Urgent publication bypass requires `content:publish_urgent`, the typed phrase `I AM RESPONSIBLE`, at least `10` characters of justification, a fresh `5`-minute critical re-authentication window, and immediately notifies Directors.
- **Legal/critical content:** Strictly requires an executed two-director governance request bound to the exact content payload hash, author typed confirmation `I CONFIRM`, and a fresh `5`-minute critical re-authentication window. Urgent bypass and Super Administrator overrides are blocked.

## Scheduling & Emergency Withdrawal (`D-37`, `D-42`)

- **Timezones:** Schedule approved revisions using explicit `Asia/Kolkata` (IST) or `UTC` timestamps.
- **Withdrawal cancels pending schedules:** Withdrawing published content (`unpublishContent`) immediately queues targeted cache eviction (`expire: 0`) **and** transactionally cancels all pending schedules for that item, marking their queued jobs `cancelled_stale` so racing executions cannot republish withdrawn content.
- **Scheduler limitation:** Exact minute-level execution requires an external cron trigger calling HMAC-signed `POST /api/internal/jobs/tick`. Until an external scheduler is active, pending schedules execute when the internal job processor runs.

## Media Library (`/media`)

- **Allowed types & caps:** Raster images (`PNG`, `JPEG`, `WebP`, `AVIF` ≤ `10 MB`) and `PDF` documents (≤ `15 MB`). SVGs, videos, HTML, and spoofed file signatures are rejected server-side via magic-byte verification.
- **Private by default:** Previews stream through `/api/admin/media/[id]/preview` with `Cache-Control: no-store` and `X-Content-Type-Options: nosniff` (PDFs use `Content-Disposition: attachment`).
- **Reference-safe deletion:** Assets referenced by any content revision cannot be deleted (`HTTP 409`).
- **Current storage mode:** A **simulated in-memory adapter** (`InMemoryMediaStorageAdapter`) is currently active; uploaded binaries do not persist across server restarts until owner-approved Cloudflare R2 (`D-41`) is provisioned.

## Public Website Delivery Boundary (`apps/web`)

- `apps/web/src/lib/public-content.ts` reads published snapshots exclusively through `@arovyannt/db/public-reader` (`PUBLIC_CONTENT_DATABASE_URL`, never `DATABASE_URL` or `DATABASE_MIGRATION_URL`), verified via `public.get_db_env_marker()`, and cached with `unstable_cache` (`120`-second freshness target, not a contractual SLA).
- `apps/web/src/app/api/internal/revalidate/route.ts` verifies HMAC-SHA256 (`REVALIDATE_SECRET`, `±5m` skew, nonce dedup, monotonic `revisionVersion`) and uses Next.js `16.5.3` two-argument `revalidateTag(tag, { expire: 0 })` for immediate withdrawal eviction.
- No unapproved public pages or demo routes have been added to `apps/web` during Batch C; Hero V4, header, and footer remain untouched.
