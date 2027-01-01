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

- **Allowed types & revised source caps:** Raster images (`PNG`, `JPEG`, `WebP`, `AVIF` ≤ **5 MB**) and `PDF` documents (≤ **10 MB**). SVGs, videos, HTML, XML, executables, and spoofed file signatures are rejected server-side via magic-byte verification.
- **Staged presigned uploads (hosting compatibility):** Direct server-mediated uploads are capped at `4 MB` (`HTTP 413` above `4 MB` on S3/R2 drivers) to remain below Vercel's `4.5 MB` request body limit. When live R2/S3 storage is active, the console automatically uses a two-phase flow: short-lived (`5`-minute) presigned `PUT` into private `<env>/staging/` storage, followed by server-side size, signature, and optimization verification before moving to ready storage. Unvalidated staging objects cannot be previewed (`HTTP 404`) or published.
- **Optimization pipeline:**
  - **Images (`sharp`):** Bounded decoding (`40 MP` pixel cap, `16,384 px` edge cap against decompression bombs), EXIF orientation correction, complete EXIF/GPS/IPTC metadata stripping, `sRGB` normalization, transparency preservation, downscaling above `2,560 px` (never upscaling), and smart WebP/PNG selection keeping fewer bytes without storing duplicate original copies.
  - **PDFs:** Validated (`%PDF-`, minimum length, trailing `%%EOF`) and preserved unmodified without rasterizing or altering signatures/legal integrity.
- **Environment-scoped SHA-256 deduplication:** Identical canonical stored bytes inside the same environment share one `media_objects` physical object while keeping independent logical `media_assets` metadata (alt text, caption, ownership). Upload deduplication and last-reference deletion serialize on the exact same advisory lock key (`media:<env>:<sha256>`). Deduplication never crosses environments and never discloses another user's private asset.
- **ETag pinning, idempotency, reservation caps & claim-token masking:** Upload finalization pins `GET` to `HEAD`'s ETag (`IfMatch`), verifies post-read byte size, claims finalization atomically using an internal ownership token (`FINALIZING:<token>`, reclaimable after `2` minutes with `FOR UPDATE` fencing blocking superseded slow workers; concurrent finalize returns `HTTP 409`; replay on a finalized asset returns canonical metadata idempotently), re-verifies `media:upload` permission, and caps each user at `10` incomplete `uploading` reservations (`HTTP 429`). **Internal `FINALIZING:<token>` values are sensitive operational metadata** — always display the sanitized `'FINALIZING'` state via `sanitizeMediaErrorCode()` in any API response, error banner, or future Batch E reconciliation dashboard.
- **Optimization savings indicator:** Image cards display `Original: X · Stored: Y · Z% saved` whenever optimization actually reduced file size. PDFs, legacy assets without original size, and non-reduced images omit the indicator. Per-asset optimization savings are distinct from physical R2 deduplication savings.
- **Private by default & reference-safe deletion:** Previews stream through `/api/admin/media/[id]/preview` with `Cache-Control: private, no-store, max-age=0` and `X-Content-Type-Options: nosniff` (PDFs use `Content-Disposition: attachment`). Assets referenced by any draft, published, retained revision, or legal archive cannot be deleted (`HTTP 409`). Deleting one logical asset preserves the shared physical object while any other logical asset still references it.
- **Storage mode & lifecycle defaults:** Live **Cloudflare R2** (`arovyannt-media-dev` / `arovyannt-media-preview`, private, zero public access) is active via the provider-independent S3-compatible adapter when `MEDIA_STORAGE_DRIVER=r2`. If R2 configuration is missing or invalid, the server fails closed instead of falling back to simulated in-memory storage (reserved for isolated local tests). Proposed Batch E lifecycle defaults (pending owner confirmation): daily reconciliation, abandoned/failed upload cleanup after `24` hours, confirmed orphan grace period of `30` days (never auto-deleting legitimate unreferenced library assets).

## Responsive Inventory & Urgent Re-Authentication

- **Mobile CMS Inventory (`/content`):** Below the `md` breakpoint, `/content` renders accessible stacked cards exposing title, slug, type, unclipped status badge, governance tier, published/draft state, timestamp, and **Open** link with zero horizontal scrolling.
- **Inline & Google OAuth urgent-publishing re-authentication:** When an urgent ordinary publish lacks a fresh `5`-minute critical window, the dialog prompts password + 6-digit TOTP inline (reusing `POST /api/auth/reauth`), clears inputs immediately on submit/close, and preserves `I AM RESPONSIBLE`, reason (`>= 10` chars), and Director notifications. When Google SSO is configured, users may click **Re-verify with Google** to complete identity-bound OAuth + mandatory TOTP and return safely to `/content/<id>?tab=workflow` via a strict allowlisted `HttpOnly` cookie — **never** auto-publishing.

## Public Website Delivery Boundary (`apps/web`)

- `apps/web/src/lib/public-content.ts` reads published snapshots exclusively through `@arovyannt/db/public-reader` (`CMS_READER_DATABASE_URL`, never `DATABASE_URL` or `DATABASE_MIGRATION_URL`), verified via `public.get_db_env_marker()`, and cached with `unstable_cache` (`120`-second freshness target, not a contractual SLA).
- `apps/web/src/app/api/internal/revalidate/route.ts` verifies HMAC-SHA256 (`REVALIDATE_SECRET`, `±5m` skew, nonce dedup, monotonic `revisionVersion`) and uses Next.js `16.5.3` two-argument `revalidateTag(tag, { expire: 0 })` for immediate withdrawal eviction. Admin's outbound `cache.invalidate_public` job handler supports optional generic transport authentication (`REVALIDATE_TRANSPORT_HEADER_NAME` + `REVALIDATE_TRANSPORT_HEADER_VALUE`) strictly bound to `PUBLIC_WEB_REVALIDATE_URL` with `redirect: 'error'` for protected Preview/gateway targets (`D-33`).
- No unapproved public pages or demo routes have been added to `apps/web` during Batch C; Hero V4, header, and footer remain untouched.
