---
id: kb-security-and-sessions
title: Security Policy and Session Management
summary: Documents server-enforced inactivity lock, session expiry, fresh re-authentication windows, rate limiting, and active session revocation.
module: security
audience:
  - viewer
  - content_manager
  - director
  - administrator
  - super_administrator
visibility: general
requiredPermissions:
  - settings:security:manage
milestone: M04
status: implemented
sources:
  - packages/contracts/src/auth.ts
  - packages/auth/src/session.ts
  - packages/auth/src/rate-limit.ts
  - apps/admin/src/components/security-view.tsx
  - apps/admin/src/app/session-locked/page.tsx
  - apps/admin/src/components/session-locked-form.tsx
  - apps/admin/src/app/api/auth/reauth/google/route.ts
lastVerified: 2026-12-29
keywords:
  - sessions
  - inactivity lock
  - reauth
  - recovery codes
  - rate limit
  - cookies
---

# Security & Sessions

All session checks run server-side against PostgreSQL (`sessions` table stores SHA-256 hashes of opaque session tokens — never raw cookie values).

## Approved Session Policy Defaults

The following policy values were formally approved by the project owner on **29 December 2026** (`D-30`):

- **Inactivity Lock:** 15 minutes (background polls do not extend activity).
- **Absolute Session Expiry:** 12 hours.
- **Fresh Re-Authentication Window:** 5 minutes (required for critical access, role, policy, threshold, mode, and recovery-code regeneration actions).
- **TOTP Failed-Attempt Threshold:** 5 attempts → 15-minute MFA lockout.
- **Registration & MFA:** Mandatory invitation-only registration and mandatory application-level MFA.

Future changes to these policy values must go through authorized configuration, validation, governance approval, and audit logging. Unrestricted database-level or application-level bypasses are prohibited. Director MFA-loss and quorum deadlock recovery procedures remain pending separate owner approval.

## Session Lock & Identity-Bound Re-Authentication

After 15 minutes of inactivity, protected admin routes redirect to the full-page `/session-locked` screen while keeping the server session locked:

- **Read-only account identity:** Displays the locked session's server-derived `email` address as a read-only field (internal user IDs are not displayed in the UI) so users do not need to re-type their identifier.
- **Password accounts:** Re-authenticate using password **and** a 6-digit TOTP code (`POST /api/auth/reauth`).
- **Google OAuth-linked accounts:** Re-authenticate via **Verify with Google** (`POST /api/auth/reauth/google` → `/api/auth/oauth/complete?intent=reauth`). A single-use hashed binding cookie and `verifications` record bind the Google callback strictly to the original locked `sessionId`, `userId`, and `email`.
- **No account switching:** Signing in with a different Google account is rejected, audited (`auth.reauth_identity_mismatch`), and leaves the original session locked.
- **Mandatory MFA after unlock:** Successful Google re-authentication clears the inactivity lock but resets `mfaVerifiedAt` to `null` and redirects directly to `/mfa/verify` (or `/mfa/enroll`).
- **Sign out completely:** Opens the branded **Sign out?** confirmation dialog and invalidates the locked session server-side when confirmed.

## Managing Active Sessions

From **Security & Sessions**, you can:

- Inspect all active sessions (session prefix, client IP/user-agent summary, last active time, expiry).
- **Revoke** any other session immediately.
- **Revoke other sessions** in one click while keeping your current session active.
- **Sign out** of your current session (opens the branded confirmation dialog).
- **Regenerate recovery codes** (requires fresh re-authentication and `I CONFIRM`; invalidates all previous recovery codes).

## Rate Limiting & Recovery

Durable PostgreSQL-backed rate limits protect sign-in, MFA, invitation acceptance, and password reset endpoints across serverless instances. If locked out after failed MFA attempts, wait for the 15-minute lockout window to expire or contact an authorized operator.

## Related Guides

- [Authentication](./authentication.md)
- [Troubleshooting](./troubleshooting.md)
