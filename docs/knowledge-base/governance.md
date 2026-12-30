---
id: kb-governance
title: Director Governance, Quorum, and Policy Controls
summary: Explains equal peer approvals, SHA-256 payload binding, configurable thresholds, operating modes, locked policies, and deadlock recovery.
module: governance
audience:
  - director
  - super_administrator
  - content_manager
  - viewer
visibility: restricted_admin_guidance
requiredPermissions:
  - governance:requests:read
  - governance:requests:create
  - governance:requests:review
  - governance:policies:manage
milestone: M04
status: implemented
sources:
  - packages/contracts/src/governance.ts
  - packages/auth/src/governance.ts
  - apps/admin/src/components/governance-view.tsx
lastVerified: 2026-12-30
keywords:
  - governance
  - quorum
  - peer approval
  - deadlock
  - threshold
  - operating mode
  - policy
---

# Director Governance

## Equal Director Authority & Default Quorum

Only active, allowlisted users holding the **Director** role may cast governance votes or execute approved requests. Non-director roles—including **Super Administrator**—are blocked server-side.

- **Routine publication:** Requires **1** eligible peer director approval.
- **Critical operations** (deletion, access change, policy weakening): Require **both other active directors** when 3 active directors exist.
- **No self-approval:** The requester is always excluded from voting on their own request.
- **Non-director requester:** All active allowlisted directors are eligible voters.

## Payload-Hash Binding & Revision Invalidation

Every request stores a canonical SHA-256 payload hash. Every approval decision binds to that exact hash. Revising a request payload generates a new revision and hash, automatically invalidating prior approvals.

## Request Lifecycle

Allowed transitions: `pending` → `changes_requested` / `approved` / `rejected` / `invalidated` / `cancelled`, and `approved` → `executed` (atomic, single-execution guard).

- **Revisions (Requester-Only):** The original requester can revise eligible non-terminal requests (`pending`, `changes_requested`, `approved`, `invalidated`) via the inline **Revise request** form. Material changes increment the revision number, compute a new SHA-256 payload hash, invalidate prior approvals, reset status to `pending`, and notify eligible peer directors (`governance.request_revised`).
- **Cancellation (Requester-Only):** Only the original requester may cancel eligible non-terminal requests. `super_administrator` holds **no** unrestricted unilateral cancellation override over other users' requests. Any future exceptional administrative cancellation policy requires peer-approved governance design and explicit owner approval.

## Configurable Approval Thresholds

Authorized policy managers (`governance:policies:manage`) can configure non-core workflow policies with:

- `fixed_count`
- `all_other_active_directors`
- `simple_majority` (>50%)
- `supermajority_two_thirds`

Each mode defines its eligible voting population (`active_directors_excluding_requester` or `all_active_directors`) and shows the live denominator preview. All threshold changes require `I CONFIRM`, a reason, and fresh re-authentication. In formal governance mode, **any weakening change creates a dual-approval peer request**.

## Operating Modes

- **Initial Delivery Mode:** Active during Phase 1 development using synthetic test accounts.
- **Formal Director Governance:** Policy disables, threshold weakenings, and governance role changes require peer approval. Once enabled, formal mode **cannot be reverted unilaterally** through the console UI.

## Locked Policies & Future Integrations

- **Locked Core Security Controls** (`core.*`): Permanently enabled; cannot be disabled or weakened.
- **Strict Invitation-Only Onboarding** (`restriction.strict_invite_only`): Enforced and locked pending explicit owner policy decision, because public registration is not authorized.
- **GitHub Peer Review Policy** (`github.peer_review_policy`): Unavailable — awaiting future supported GitHub API integration. Cannot be enabled yet.

## Deadlock Handling

If eligible peer directors fall below the required quorum, the request enters **deadlock** (`deadlockState = true`). Execution is blocked and **quorum is never silently reduced**. See `docs/architecture/SECURITY_THREAT_MODEL.md` for the proposed MFA-loss and deadlock recovery procedure (no emergency bypass exists).

## Denial-Audit Persistence

Rejected governance actions return non-mutating typed sentinels from the database transaction and persist their `outcome: "denied"` audit records outside the rolled-back transaction before throwing HTTP `403`/`409`. This ensures blocked self-approval (`governance.self_approval_blocked`), non-requester revision (`governance.revise_denied_not_requester`), non-requester cancellation (`governance.cancel_denied_not_requester`), and insufficient-approver execution (`governance.insufficient_approvers_blocked`) attempts remain visible under **Audit Trail** (`Category: Governance`, `Outcome: Denied`) without modifying governance tables.

## Related Guides

- [Roles and Permissions](./roles-and-permissions.md)
- [Notifications](./notifications.md)
- [Future Capabilities](./future-capabilities.md)
