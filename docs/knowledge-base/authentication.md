---
id: kb-authentication
title: Authentication, MFA, Recovery, and Sign-Out
summary: Explains invitation-only sign-in, mandatory TOTP enrollment, single-use recovery codes, password reset, and the branded sign-out confirmation dialog.
module: authentication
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
  - packages/auth/src/session.ts
  - apps/admin/src/components/sign-out-dialog.tsx
  - apps/admin/src/app/mfa/enroll/page.tsx
  - apps/admin/src/app/mfa/verify/page.tsx
lastVerified: 2026-12-31
keywords:
  - login
  - sign in
  - mfa
  - totp
  - recovery code
  - password reset
  - sign out
  - google oauth
---

# Authentication

## Sign-In Methods

- **Email and Password (Implemented):** Available only to active, allowlisted accounts. Authentication returns generic error messages to resist account enumeration.
- **Google OAuth SSO (Live Consent, MFA Gate & Same-Identity Unlock Confirmed):** Server integration uses Better Auth with PKCE/state, `disableImplicitSignUp: true`, verified-email/active/allowlist account-linking checks (`databaseHooks.account.create.before`), session suspension/allowlist enforcement (`databaseHooks.session.create.before`), and uniform mandatory TOTP enforcement (`mfaVerifiedAt: null`). All Better Auth errors — including cancelled consent (`access_denied`), unregistered sign-in (`signup_disabled`), and suspended/revoked session denial (`unable_to_create_session` emitted by Better Auth `oauth2/link-account.mjs` when `session.create.before` returns `false`) — redirect via `onAPIError.errorURL` and `errorCallbackURL` to the branded `/sign-in` (or `/session-locked`) page with generic anti-enumeration messages that never disclose account status or raw `error_description` strings. Locked-session Google re-authentication is strictly bound to the locked account (`POST /api/auth/reauth/google`), and both wrong-identity rejection and same-identity unlock into mandatory TOTP have been confirmed live on hosted Preview; see [Security and Sessions](./security-and-sessions.md#session-lock--identity-bound-re-authentication). Callback URL: `<BETTER_AUTH_URL>/api/auth/callback/google` (local dev: `http://localhost:3001/api/auth/callback/google`; permanent `develop` Preview: `https://arovyannt-admin-git-develop-arovyannt.vercel.app/api/auth/callback/google` — deployment-specific URLs return `HTTP 403 INVALID_ORIGIN`; see [Troubleshooting](./troubleshooting.md#http-403-invalid_origin-on-preview-urls)).
- **No Public Registration:** Self-signup is disabled permanently (`restriction.strict_invite_only`, owner-approved 29 December 2026). Accounts are created only through expiring single-use invitations (or the one-time initial administrator bootstrap CLI on an empty database). Future policy changes require authorized configuration, validation, governance, and audit logging with no unrestricted bypasses.

## Mandatory TOTP Multi-Factor Authentication

1. After accepting an invitation (or completing initial bootstrap), your first session is restricted to `/mfa/enroll`. Both `/mfa/enroll` and `/mfa/verify` display a read-only **Verifying account** email field derived strictly from the trusted server-side session (never client-supplied, never showing internal user IDs, redirecting unauthenticated requests directly to `/sign-in`).
2. Scan the QR code (or enter the manual setup key) with an RFC 6238 authenticator app and confirm a 6-digit code.
3. Ten single-use recovery codes are displayed once and stored exclusively as hashes in PostgreSQL. Save them in a secure password manager.
4. On subsequent sign-ins, your session remains blocked from console routes until you verify a current TOTP code or redeem an unused recovery code.

## TOTP Replay & Lockout Protection

- Recently accepted 30-second TOTP codes cannot be replayed.
- After **5 failed verification attempts**, MFA verification locks for **15 minutes**.

## Password Reset

- Request a reset link from `/reset-password`. The response is identical whether or not the email exists.
- Reset tokens are single-use, hashed at rest, and expire after **30 minutes**.
- Completing a password reset consumes the token atomically and **revokes all active sessions** (verified live on hosted Preview). It never removes or bypasses mandatory MFA.
- Local development uses simulated delivery when `EMAIL_PROVIDER=local_test`; hosted environments use Resend via the verified transactional subdomain (see [Notifications](./notifications.md)).

## Sign-Out Confirmation

Clicking **Sign out** in the sidebar, MFA verification page, session-locked screen, or current-session row in Security & Sessions opens a branded confirmation dialog:

- **Cancel** keeps your session active.
- **Sign out** invalidates your server-side session immediately and redirects to `/sign-in`.
- Ordinary sign-out does **not** require a password, TOTP code, or typed confirmation phrase.
- Automatic session expiration redirects directly without showing this dialog.

## Related Guides

- [Security and Sessions](./security-and-sessions.md)
- [Troubleshooting](./troubleshooting.md)
