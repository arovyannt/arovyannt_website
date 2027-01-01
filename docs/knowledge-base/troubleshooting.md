---
id: kb-troubleshooting
title: Troubleshooting Common Issues
summary: Safe, non-destructive resolution guidance for sign-in, MFA, invitations, governance deadlocks, and permission notices.
module: support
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
status: implemented
sources:
  - apps/admin/src/components/access-view.tsx
  - apps/admin/src/components/governance-view.tsx
  - packages/auth/src/session.ts
lastVerified: 2026-12-31
keywords:
  - troubleshooting
  - error
  - locked
  - expired
  - deadlock
  - permission denied
  - hydration
---

# Troubleshooting

## Access Denied Redirect

If you are redirected to Overview with an access-denied notice, your role lacks the required server-side permission for that route or action. Access denials are logged in the Audit Trail. Contact a Super Administrator if your role assignment should change.

## HTTP 403 `INVALID_ORIGIN` on Preview URLs

When signing in, submitting forms, or returning from Google OAuth on a hosted Preview deployment, an **`HTTP 403 INVALID_ORIGIN`** response usually means you opened an **ephemeral deployment-specific preview URL** (containing a unique deployment hash) instead of the stable integration-branch URL.

- **Why this is intentional:** `BETTER_AUTH_URL`, `TRUSTED_ORIGINS`, and Google OAuth redirect URIs are pinned strictly to the single permanent `develop` Preview origin to prevent CSRF, cross-preview phishing, and wildcard `*.vercel.app` exposure. Do **not** weaken origin validation or add wildcard trusted origins.
- **Resolution:** Close the deployment-specific URL and open the permanent Admin Preview URL instead: **`https://arovyannt-admin-git-develop-arovyannt.vercel.app`**.
- **If the error appears on the permanent URL:** Verify `BETTER_AUTH_URL` and `TRUSTED_ORIGINS` match the exact HTTPS scheme and host (no trailing slash) and clear stale browser cookies before retrying. See [Hosting Independence & Deployment Portability](./hosting-and-portability.md#2-permanent-branching--preview-deployment-workflow-d-13).

## Cannot Sign In

- Verify you are using an active, allowlisted email address.
- Suspended or allowlist-revoked accounts receive the same generic error as invalid passwords to prevent enumeration.
- If you forgot your password, use `/reset-password`. Note that email delivery in local development is simulated when `EMAIL_PROVIDER=local_test`; live environments configured with Resend send via the verified transactional subdomain (see [Notifications](./notifications.md)).

## Frequently Asked Question: Sign-In or MFA Button Stays Disabled After Submitting

After a successful password sign-in, MFA verification, or session unlock, the console intentionally keeps form buttons, tabs, and sign-out controls disabled while navigation completes. This prevents accidentally resubmitting a single-use TOTP code or recovery code (which would trigger a replay block or lockout counter). If automatic navigation takes longer than 10 seconds on a slow connection, use the **Continue to verification** / **Continue** link displayed in the banner — do not re-enter your code.

## Frequently Asked Question: Why Do Protected Routes Return HTTP `307` or Stream Redirects?

Protected Admin API endpoints (`/api/admin/*`) always return strict HTTP `401` when unauthenticated. Unauthenticated, locked, and pre-MFA requests to protected HTML pages (`/`, `/access`, `/governance`, `/audit`, `/notifications`, `/security`) are gated in `(protected)/layout.tsx` before `(protected)/loading.tsx` streams and return strict **`HTTP 307`** redirects to `/sign-in`, `/session-locked`, `/mfa/verify`, or `/mfa/enroll`. Only already-authenticated role-denied redirects (for example a Viewer requesting `/access` directly) run inside the page component and may stream `200` + Next.js's `NEXT_REDIRECT` instruction to `/?denied=1` with zero protected data rendered.

## TOTP Code Rejected or Locked

- Check device clock synchronization (TOTP uses 30-second steps).
- Wait for the next 30-second code if you see a replay error.
- After 5 failed attempts, wait 15 minutes for the automatic lockout window to clear, or sign in with an unused single-use recovery code.

## Invitation Rejected or Expired

- Ensure the email is still `allowed` on the allowlist and not already registered.
- If an allowlist role changed after an invitation was issued, acceptance fails cleanly to prevent role mismatch; an authorized operator must click **Reissue** to generate a new invitation.
- Already-accepted or revoked invitations cannot be reused.

## Governance Request in Deadlock

When eligible peer directors drop below the required quorum, execution is intentionally blocked. Do not lower quorum silently; follow the proposed director recovery procedure in `docs/architecture/SECURITY_THREAT_MODEL.md`.

## Development Hydration Attribute Warning

Browser extensions (for example ColorZilla adding `cz-shortcut-listen="true"` to `<body>`) can trigger React hydration warnings locally without indicating an application defect. Re-test in a clean incognito profile with extensions disabled before filing a bug.

## Media Upload Failures (`/media`)

- **Exceeds size limit (`5 MB` image / `10 MB` PDF):** Compress or resize the source file before uploading. On hosted S3/R2 deployments, files over `4 MB` automatically use the two-phase presigned staging flow to bypass Vercel's `4.5 MB` request body cap.
- **Direct storage upload / CORS failure:** Confirm the R2 bucket CORS rule explicitly permits `PUT` from the active Admin origin with `content-type`, `content-length`, and `x-amz-content-sha256` headers. Do not enable public bucket access to bypass CORS.
- **Unsupported signature / MIME mismatch:** Only verified raster `PNG`, `JPEG`, `WebP`, `AVIF`, and structurally valid `PDF` (`%%EOF` present) files are accepted. Renamed SVGs, HTML, videos, and files exceeding `40 MP` / `16,384 px` are rejected and quarantined automatically.
- **Deletion blocked (`HTTP 409`):** The asset is referenced by a draft, published, retained revision, or legal archive record. Remove references before retrying deletion.
- **Private preview returns `404`:** Unvalidated `uploading` or `quarantined` staging records are intentionally blocked from preview until server verification finishes.

## Related Guides

- [Authentication](./authentication.md)
- [Account Management](./account-management.md)
- [Governance](./governance.md)
