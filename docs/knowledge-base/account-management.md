---
id: kb-account-management
title: Account Management, Allowlist, Invitations, and Bootstrap
summary: Documents email allowlisting, allowlist-derived invitations, atomic reissue, suspension, role reassignment, and the one-time initial administrator bootstrap CLI.
module: access-control
audience:
  - administrator
  - super_administrator
  - director
visibility: restricted_admin_guidance
requiredPermissions:
  - access:users:read
  - access:allowlist:manage
  - access:invitations:manage
  - access:users:suspend
  - access:roles:manage
milestone: M04
status: implemented
sources:
  - packages/auth/src/rbac.ts
  - packages/auth/src/session.ts
  - packages/auth/src/lifecycle-admin.ts
  - apps/admin/src/components/access-view.tsx
lastVerified: 2026-12-28
keywords:
  - allowlist
  - invitation
  - reissue
  - suspend
  - reactivate
  - role reassignment
  - bootstrap
---

# Account Management

Access Control separates **reading** records from **modifying** records. Directors and Administrators see read-only tables unless granted specific mutation permissions (for example, Administrators can issue and revoke invitations by default, while suspension and role reassignment require `access:users:suspend` and `access:roles:manage`).

## Account Readiness States

- **Active & ready:** User account is `active`, email is `allowed` on the allowlist, and TOTP MFA is enrolled.
- **Pending MFA setup:** Account is active and allowlisted, but first-time TOTP enrollment is incomplete.
- **Allowlist revoked:** Registered account exists, but its allowlist entry is `revoked`, blocking sign-in and session validation.
- **Suspended:** Account is explicitly suspended; all active sessions are deleted immediately.

## Server-Side Email Allowlist

- Explicit role selection is required when adding an email (there is no default role).
- Adding or revoking an entry requires fresh re-authentication, a brief audit reason, and typing `I CONFIRM`.
- Revoking an allowlist email immediately purges active sessions and revokes any pending invitations for that address.
- The last active Super Administrator cannot be revoked, suspended, or demoted.

## Single-Use Invitations

- Only **allowlisted, unregistered** emails may receive invitations.
- **Role derivation:** The invitation role is derived strictly from the server-side allowlist entry. Independent role substitution during creation or acceptance is rejected.
- Tokens are hashed at rest using SHA-256 and displayed once over a non-cached HTTPS response (and prepared for outgoing email transport when Resend is enabled). Tokens are never persisted in notification records or audit logs.
- **Atomic reissue:** Clicking **Reissue** atomically revokes prior pending invitations for the same email and generates a fresh single-use link.
- **Concurrent protection:** Acceptance uses an atomic compare-and-swap update inside a database transaction so duplicate or concurrent redemptions fail safely.
- Only **pending** invitations can be revoked; accepted invitations cannot be retroactively altered.

## Role Reassignment & Permission Overrides

- Authorized role managers (`access:roles:manage`) can reassign another user's role with fresh re-authentication, a reason, and `I CONFIRM`.
- Reassignment updates `user_roles`, synchronizes `email_allowlist.role_key`, revokes pending invitations, and terminates all active sessions for the target user.
- In formal governance mode, changing Director or Super Administrator roles requires a peer-approved `critical_access_change` request.
- Director membership cannot be modified while open governance requests exist (preventing quorum manipulation).
- Explicit `deny` overrides always take precedence over role grants. Director quorum permissions cannot be granted via overrides to non-directors. Self-grants are blocked.

## Initial Administrator Bootstrap (CLI Only)

To initialize an empty database without public registration or a web backdoor, authorized operators run `apps/admin/scripts/bootstrap-initial-admin.ts` interactively with `BOOTSTRAP_CONFIRM_ENV` matching the database environment marker.

- Refuses execution if **any** user row already exists.
- Uses hidden TTY password input with zero hardcoded defaults.
- Requires mandatory TOTP enrollment on first sign-in.
- Records a `bootstrap.initial_admin_created` audit event.

## Related Guides

- [Roles and Permissions](./roles-and-permissions.md)
- [Governance](./governance.md)
- [Audit Trail](./audit-trail.md)
