---
id: kb-notifications
title: Notifications Inbox and Delivery History
summary: Explains in-app alerts, live governance lifecycle badges, deduplication, simulated local email delivery, and future Telegram integration.
module: notifications
audience:
  - viewer
  - content_manager
  - director
  - super_administrator
visibility: general
requiredPermissions:
  - notifications:read
milestone: M04
status: implemented
sources:
  - packages/auth/src/notifications.ts
  - packages/auth/src/email.ts
  - apps/admin/src/components/notifications-view.tsx
lastVerified: 2026-12-30
keywords:
  - notifications
  - inbox
  - unread
  - email
  - simulated delivery
  - resend
  - telegram
---

# Notifications

## In-App Inbox

- Displays notifications addressed directly to your account email on the `in_app` channel.
- Duplicate alerts for the same logical event are prevented through unique `dedupKey` constraints.
- Approval notifications join directly against live `approval_requests` rows so each card reflects current request state (**Pending review**, **Changes requested**, **Approved**, **Completed (executed)**, **Superseded / invalidated**, **Rejected**, **Cancelled**). Orphaned alerts referencing deleted requests are excluded from active inbox lists and unread counts.
- Viewing a notification link to `/governance` never grants voting authority; voting remains restricted server-side to eligible peer Directors.

## Delivery History (`notifications:manage` — Least-Privilege Scoped)

- **Global delivery log (`notifications:manage` + `audit:events:export`):** Currently **Super Administrator** only; displays recent delivery attempts across recipients and templates.
- **Invitation + personal scope (`notifications:manage` + `access:invitations:manage`):** Any role granted both permissions (without `audit:events:export`) sees delivery attempts for their own account and `auth.invitation_issued` records only (email retries restricted to own email).
- **Personal scope (`notifications:manage` only):** **Director** sees delivery attempts addressed strictly to their own account.
- **Inbox only (`notifications:read`):** **Content Manager** and **Viewer** see only their personal `in_app` inbox.

- **In-app inbox:** Delivered directly inside the console.
- **Simulated delivery (local):** Used explicitly in local development when `EMAIL_PROVIDER=local_test`. Displayed as **Simulated** (not real external delivery).
- **Resend email:** Branded HTML + plain-text adapter implemented using native `fetch` (zero extra SDK dependency). An HTTP success from Resend is recorded accurately as **Accepted by provider** (not confirmed inbox delivery). Non-2xx responses record sanitized error details (`name` + redacted message, zero keys/emails/URLs) and display an inline warning during invitation creation. Fails closed if `EMAIL_PROVIDER=resend` is set without `RESEND_API_KEY` and `EMAIL_FROM` (no silent fallback to simulated delivery).
  - **Owner-verified domain status (`D-35`, 30 December 2026):** Subdomain **`notify.arovyannt.in`** verified in Resend (**Tokyo** region; narrow DNS exception — website domain `arovyannt.in` remains untouched). Separate domain-restricted, sending-only **Development** and **Preview** API keys created; the **new Development key** is installed in `apps/admin/.env.local` (local Admin restarted) with sender `AROVYANNT Security <security@notify.arovyannt.in>`, and the **old Resend API key has been revoked**. Delivery succeeded to two initial external Gmail recipients **and** a completely new external email recipient using the new key, with **SPF, DKIM, and DMARC passed** and **TLS 1.3** observed. No further DNS changes are required.
  - **Open Resend follow-ups (Phase D read-only investigation, 30 December 2026):** Earlier invitation emails were classified as spam across independent Gmail recipients on both local and hosted Preview HTTPS links despite passing SPF, DKIM, and DMARC. **Positive delivery observation (30 December 2026):** A subsequent owner-verified **password reset email landed directly in Gmail Inbox**; this is recorded as a positive single-template observation and does **not** mean the broader spam-placement concern is resolved. **Verified DNS/code facts:** the sending subdomain has no dedicated `_dmarc` override (inherits the root domain's `p=quarantine` DMARC policy, whose aggregate `rua=` mailbox points to the registrar rather than an AROVYANNT inbox), no `MX` record on the sending subdomain itself, no custom tracking CNAMEs, and no `Reply-To` header in the current email adapter. **Unconfirmed hypotheses:** cold subdomain reputation on shared IPs, sender-to-link domain mismatch (`*.vercel.app` / `localhost` vs `*.arovyannt.in`), and `"Security"` sender wording paired with long token query URLs. Next approved steps (deferred): inspect Gmail `"Show original"` headers, register in Google Postmaster Tools, reassess with production-domain links, and evaluate adding a monitored `Reply-To` inbox. Verified `delivered`/`bounced` webhooks require a hosted endpoint and are deferred. Open/click tracking stays disabled so auth links are never rewritten.
- **Telegram:** Not yet integrated (planned for Milestone 12). Customer PII and secrets are strictly rejected before external chat dispatch.
- **Token-bearing emails** (invitations, password resets) cannot be retried from stored logs because raw tokens are never persisted. Reissue the invitation or request a fresh password reset instead.

## Related Guides

- [Governance](./governance.md)
- [Future Capabilities](./future-capabilities.md)
