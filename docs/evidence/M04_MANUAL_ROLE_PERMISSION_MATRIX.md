# M04 Manual Role-Permission Matrix (Code-Verified)

Date: 2026-12-29 · Branch: `milestone-04` · Verified directly against `packages/db/src/seed.ts`, live Neon `development` `role_permissions` counts (`super_administrator=21`, `director=15`, `administrator=12`, `content_manager=7`, `viewer=6`), `apps/admin/src/components/admin-shell.tsx`, page guards (`requireAdminPage`), and API handlers.

> **Effective permission formula (evaluated server-side on every request):**
> `(Role Permissions ∪ Explicit User Grants) \ Explicit User Denies`
>
> Explicit `deny` always overrides both role permissions and explicit grants. Users cannot grant permissions to themselves. Direct access to any unauthorized page redirects (`307`) to `/?denied=1` with a permission-denied banner; unauthorized API calls return HTTP `403`.

## 1. Current M04 Sidebar & Route Access Summary

| Role                                            | Perm Count | Visible Sidebar Modules                                                               | Accessible Routes                                                      | Direct Access to Restricted Routes                                                                   |
| ----------------------------------------------- | ---------: | ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| **Super Administrator** (`super_administrator`) |         21 | Overview, Access Control, Governance, Audit Trail, Notifications, Security & Sessions | `/`, `/access`, `/governance`, `/audit`, `/notifications`, `/security` | All M04 routes accessible (voting/execution still blocked server-side)                               |
| **Director** (`director`)                       |         15 | Overview, Access Control, Governance, Audit Trail, Notifications, Security & Sessions | `/`, `/access`, `/governance`, `/audit`, `/notifications`, `/security` | All M04 routes accessible (operational mutations hidden & blocked `403`)                             |
| **Administrator** (`administrator`)             |         12 | Overview, Access Control, Audit Trail, Notifications, Security & Sessions             | `/`, `/access`, `/audit`, `/notifications`, `/security`                | `/governance` → redirects to `/?denied=1` (`GET /api/admin/governance` → `403`)                      |
| **Content Manager** (`content_manager`)         |          7 | Overview, Governance, Notifications, Security & Sessions                              | `/`, `/governance`, `/notifications`, `/security`                      | `/access`, `/audit` → redirect to `/?denied=1` (`GET /api/admin/access`, `/api/admin/audit` → `403`) |
| **Viewer** (`viewer`)                           |          6 | Overview, Governance, Notifications, Security & Sessions                              | `/`, `/governance`, `/notifications`, `/security`                      | `/access`, `/audit` → redirect to `/?denied=1` (`GET /api/admin/access`, `/api/admin/audit` → `403`) |

## 2. Detailed Role-by-Role Acceptance Matrix (M04 Implemented Scope)

### Super Administrator (`super_administrator`) — _NOT a governance voter_

- **Read-only scope:** View all overview metrics, audit trail, user/allowlist/invitation lists, governance requests, policies, notifications inbox & global delivery log, own sessions/recovery code count.
- **Permitted writes:** Add/revoke allowlist (`I CONFIRM` + 5m fresh re-auth), create/reissue/revoke invitations, suspend/reactivate accounts (cannot self-suspend or suspend last active Super Admin), reassign roles (cannot self-reassign; director/SA blocked unilaterally in formal mode), grant/deny/clear permission overrides (cannot self-grant; cannot grant `governance:requests:review/execute` to non-directors), create/revise/cancel **own** governance requests, toggle/configure non-core workflow policies (`I CONFIRM` + fresh re-auth), switch operating mode to `formal_director_governance` (cannot revert unilaterally), view global delivery log / mark notifications read / retry non-token emails, manage own recovery codes & sessions.
- **Prohibited operations:** Cannot vote (`Approve`, `Request changes`, `Reject`) or execute approved governance requests (`governance:requests:review` and `governance:requests:execute` intentionally absent + `director` role gate enforced). Cannot revise or cancel governance requests created by other users (no unrestricted unilateral override). Cannot disable `core.*` policies, `restriction.strict_invite_only`, or enable `github.peer_review_policy`. Cannot bypass MFA or audit integrity.

### Director (`director`) — _Equal governance voter_

- **Read-only scope:** Overview (all metrics), `/access` (users, allowlist, invitations — **read-only**), Governance Policy Controls panel (**read-only**), `/audit` (read-only redacted events), own sessions/MFA metadata.
- **Permitted writes:** Create, revise, and cancel **own** governance requests, cast peer votes (`Approve`, `Request changes`, `Reject`) on non-self requests bound to SHA-256 payload hash, execute quorum-met approved requests (`I CONFIRM` required for `quorumRequired >= 2`), mark own notifications read / view & retry **own** email delivery attempts (`notifications:manage` scoped to self), manage own recovery codes & sessions.
- **Prohibited operations:** Cannot modify allowlist, create/reissue/revoke invitations, suspend/reactivate users, reassign roles, manage permission overrides, toggle policies, configure quorum thresholds, or switch operating mode (all hidden in UI & return `403` server-side). Cannot self-approve own requests.

### Administrator (`administrator`) — _NOT a governance voter_

- **Read-only scope:** Overview (users, allowlist, invitations, audit count & recent activity, unread alerts — **no** pending approvals count or operating mode), `/access` (read-only users & allowlist), `/audit` (read-only redacted events), own sessions.
- **Permitted writes:** Create, reissue, and revoke (`I CONFIRM`) invitations for already-allowlisted emails (role strictly derived from allowlist), mark own notifications read / view invitation + own email delivery attempts (retries restricted to own email; token-bearing emails never retried), manage own recovery codes & sessions.
- **Prohibited operations:** Cannot access `/governance` (redirects `/?denied=1`). Cannot add/revoke allowlist entries, suspend/reactivate accounts, reassign roles, or set permission overrides. Cannot view/manage governance policies or vote.

### Content Manager (`content_manager`) — _NOT a governance voter_

- **Read-only scope:** Scoped Overview (only Governance pending approvals & own unread alerts — **no** users/allowlist/invitations/audit metrics or recent audit activity feed), `/governance` Approval Queue (read-only for others' requests), own in-app notifications inbox (no global delivery log), own sessions.
- **Permitted writes:** Create, revise, and cancel **own** governance approval requests, mark own notifications read, manage own recovery codes & sessions.
- **Prohibited operations:** Cannot access `/access` or `/audit` (redirect `/?denied=1`). Cannot view Governance Policy Controls panel (`governance:policies:read` absent). Cannot vote on or execute requests. Cannot view global email delivery log or trigger email retries (`notifications:manage` absent).

### Viewer (`viewer`) — _Strictly read-only (except own security/inbox read state)_

- **Read-only scope:** Scoped Overview (only Governance pending approvals & own unread alerts — **no** users/allowlist/invitations/audit metrics or activity feed), `/governance` Approval Queue & Governance Policy Controls panel (**read-only**), own in-app notifications inbox (no global delivery log), own sessions.
- **Permitted writes:** Mark own in-app notifications read, revoke own other sessions, regenerate own recovery codes (`I CONFIRM` + fresh re-auth), sign out.
- **Prohibited operations:** Cannot access `/access` or `/audit` (redirect `/?denied=1`). Cannot see or submit the "Create approval request" form. Cannot vote, execute, cancel requests, toggle policies, manage users/allowlist/invites, or retry emails.

## 3. Permission-Dependent Exceptions & Future CMS Scope

- **Per-user overrides:** Operational permissions (e.g., `access:invitations:manage`, `content:write`) can be granted or denied individually by `super_administrator` (`access:roles:manage`). Denies take precedence immediately and revoke active sessions. Protected voting permissions (`governance:requests:review`, `governance:requests:execute`) **cannot** be granted via override to non-director roles.
- **M04 vs Future CMS (M05+):** Seeded permissions `content:read`, `content:write`, `audit:events:export`, and `system:diagnostics:read` exist in RBAC and `seed.ts` for M05+ readiness; **no CMS editor, audit export button, or dedicated diagnostics UI exists yet in M04**.

## 4. Reconciled Findings & Least-Privilege Updates (29 Dec 2026)

1. **Governance KB audience metadata (Resolved):** Removed `administrator` from `docs/knowledge-base/governance.md` front-matter `audience` because `administrator` does not hold `governance:requests:read`.
2. **Governance request revision UI (Resolved):** Inline **Revise request** form added in `governance-view.tsx`, strictly scoped to the original requester on eligible non-terminal requests; enforces ownership server-side, increments `Rev`, computes new SHA-256 hash, invalidates prior approvals, and notifies peer directors (`governance.request_revised`).
3. **Global email delivery log least-privilege scoping (Resolved):** Separated delivery visibility without inventing new permission keys: **Global Delivery Log** requires `notifications:manage` + `audit:events:export` (`super_administrator` only); `administrator` (`access:invitations:manage`) sees **own + `auth.invitation_issued`** attempts; `director` sees **own** delivery attempts only; non-global email retries are restricted to the actor's own recipient email.
4. **Placeholder M05+ permissions:** `content:read`, `content:write`, `audit:events:export`, and `system:diagnostics:read` remain seeded without dedicated M05+ UI screens.
5. **Strict requester-only cancellation (Resolved):** Removed unilateral `super_administrator` cancellation override from `cancelApprovalRequest` and `governance-view.tsx`. Cross-user cancellation attempts fail closed (`403`, `governance.cancel_denied_not_requester`). Any future exceptional administrative cancellation policy requires explicit owner approval.
6. **Live Neon `development` synthetic director count:** `director-1@test.arovyannt.invalid` stays `revoked` (do not reactivate) and the owner's `<owner-test>@gmail.com` director account is `suspended`, leaving **2 active allowlisted directors** (`director-2`, `director-3`). Formal 3-director quorum walkthrough uses 3 fresh active synthetic directors on **Batch C Preview**.
