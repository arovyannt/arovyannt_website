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
lastVerified: 2026-12-30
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

## Approved Session Policy Defaults (`D-30` & `D-35`)

The following policy values were approved by the project owner (**29 December 2026**, `D-30`; refined **30 December 2026**, `D-35`):

- **Inactivity Lock:** 15 minutes (background polls do not extend activity). Locking immediately clears cached re-authentication (`freshUntil = null`).
- **Absolute Session Expiry:** 12 hours.
- **Tiered Fresh Re-Authentication Windows (`D-35`):**
  - **Routine sensitive operations — 40 minutes:** Non-director allowlist add/revoke/restore, non-director invitations (create/reissue/revoke), non-privileged account suspension/reactivation, and routine approved request execution (`quorumRequired < 2`).
  - **Critical operations — 5 minutes:** Director or Super Administrator allowlist/invitation/suspension changes, **any** role reassignment or per-user permission override, governance policy toggles, approval threshold updates, operating mode changes, critical request execution (`quorumRequired >= 2`), MFA recovery code regeneration, and session policy updates.
  - **Fail-closed default:** Any unclassified or unknown operation strictly defaults to the **5-minute critical window**. Routine freshness can never bypass critical freshness requirements.
- **TOTP Failed-Attempt Threshold:** 5 attempts → 15-minute MFA lockout (unchanged).
- **Registration & MFA:** Mandatory invitation-only registration and mandatory application-level MFA.
- **Invalidation rule:** Session locking, logout, session revocation, account suspension, and privilege changes immediately invalidate cached re-authentication authorisation.

Policy values are validated through `SessionPolicyConfigSchema` and stored in `app_settings['security.session_policy']`. Live runtime edits to that row remain blocked on PostgreSQL by `trg_protect_critical_app_settings` (owner role required) until an owner-approved change mechanism is authorized. Director MFA-loss and quorum deadlock recovery procedures remain pending separate owner approval.

## Session Lock & Identity-Bound Re-Authentication

After 15 minutes of inactivity, protected admin routes redirect to the full-page `/session-locked` screen while keeping the server session locked:

- **Read-only account identity:** Displays the locked session's server-derived `email` address as a read-only field (internal user IDs are not displayed in the UI) so users do not need to re-type their identifier.
- **Password accounts:** Re-authenticate using password **and** a 6-digit TOTP code (`POST /api/auth/reauth`).
- **Google OAuth-linked accounts:** Re-authenticate via **Verify with Google** (`POST /api/auth/reauth/google` → `/api/auth/oauth/complete?intent=reauth`). A single-use hashed binding cookie and `verifications` record bind the Google callback strictly to the original locked `sessionId`, `userId`, and `email`.
- **No account switching:** Signing in with a different Google account is rejected, audited (`auth.reauth_identity_mismatch`), and leaves the original session locked.
- **Mandatory MFA after unlock:** Successful Google re-authentication clears the inactivity lock but resets `mfaVerifiedAt` to `null` and redirects directly to `/mfa/verify` (or `/mfa/enroll`).
- **Sign out completely:** Opens the branded **Sign out?** confirmation dialog and invalidates the locked session server-side when confirmed.

## Managing Active Sessions

- **Fresh server verification on every request:** Session status, allowlist validity, suspension state, and role/permission overrides are read live from PostgreSQL on every request (no cross-request authorization caching; server-render helpers only deduplicate work within a single render). Revoking a session, suspending a user, or adding a `deny` override takes effect on the very next request, and concurrent activity updates cannot revive revoked sessions or touch locked/suspended records.
- **Duplicate-submission & stalled-navigation protection:** Authentication forms (`Sign in`, `MFA Verify`, and `MFA Enroll` confirmation) disable controls while requests and post-success navigation are pending. After a successful sign-in or MFA challenge, controls stay locked so a stalled client route transition cannot trigger duplicate session creation or resubmit a consumed single-use TOTP/recovery code; if navigation takes longer than 10 seconds, a safe **Continue** link appears instead.

From **Security & Sessions**, you can:

- Inspect all active sessions (session prefix, client IP/user-agent summary, last active time, expiry).
- **Revoke** any other session immediately.
- **Revoke other sessions** in one click while keeping your current session active.
- **Sign out** of your current session (opens the branded confirmation dialog).
- **Regenerate recovery codes** (requires fresh critical re-authentication and `I CONFIRM`; atomically deletes all previous codes and inserts 10 fresh hashed single-use codes inside a single database transaction).

## Rate Limiting & Recovery

Durable PostgreSQL-backed rate limits protect sign-in, MFA, invitation acceptance, and password reset endpoints across serverless instances. If locked out after failed MFA attempts, wait for the 15-minute lockout window to expire or contact an authorized operator.

## Related Guides

- [Authentication](./authentication.md)
- [Troubleshooting](./troubleshooting.md)
