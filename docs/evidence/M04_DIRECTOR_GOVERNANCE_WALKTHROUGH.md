# M04 Director Governance Walkthrough (Batch C Preview Acceptance Guide)

Date: 2026-12-29 · Target Environment: **Batch C Preview** (Neon `preview` branch — **do NOT switch `development` or `production` governance mode without explicit owner approval, and do NOT reactivate revoked `director-1@test.arovyannt.invalid`**).

## 1. Operating Modes Explained

| Aspect                                                                                    | `initial_delivery` (Current Default)                                                                          | `formal_director_governance`                                                                 |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Purpose                                                                                   | Phase 1 engineering & initial setup                                                                           | Live multi-director oversight                                                                |
| Policy disable / threshold weakening                                                      | Direct update with `I CONFIRM` + fresh re-auth (still audited)                                                | **Creates a dual-approval peer request** (`approval_requested`) instead of applying directly |
| Reassigning/adding `director` or `super_administrator`                                    | Allowed by `super_administrator` with `I CONFIRM` + fresh re-auth (blocked if open governance requests exist) | **Blocked unilaterally** (`403`) — requires peer-approved critical access change             |
| Reverting to `initial_delivery`                                                           | N/A                                                                                                           | **Blocked unilaterally** (`403`) — cannot be downgraded through UI                           |
| Core safeguards (`core.*`), `restriction.strict_invite_only`, `github.peer_review_policy` | Permanently locked / unavailable                                                                              | Permanently locked / unavailable                                                             |

## 2. Prerequisites (3 Eligible Active Synthetic Directors on Preview)

Provision **3 fresh active allowlisted synthetic `director` accounts** (plus 1 `super_administrator` and 1 `content_manager` for bypass/negative tests) strictly on the Preview database, each enrolled in TOTP:

- `Dir A` (`director-p1@test.arovyannt.invalid`, role `director`)
- `Dir B` (`director-p2@test.arovyannt.invalid`, role `director`)
- `Dir C` (`director-p3@test.arovyannt.invalid`, role `director`)
- `SA` (`superadmin-p@test.arovyannt.invalid`, role `super_administrator`)
- `CM` (`content-p@test.arovyannt.invalid`, role `content_manager`)

> **Important:** Verify `Governance` header badge displays **`3 active director(s)`**. Never reactivate revoked `director-1@test.arovyannt.invalid` on `development`.

## 3. Exact Implemented UI Controls & Supported Request Types

Open **Governance** (`/governance`) → **Create approval request** form:

- **Request type** options (`requestType`):
  - `routine_publication` — Routine Publication (`workflow.routine_peer_approval`: `fixed_count = 1` eligible peer director)
  - `critical_deletion` — Critical Deletion (`workflow.critical_dual_approval`: `all_other_active_directors`, i.e., **2** when 3 active directors exist)
  - `critical_access_change` — Critical Access Change (**2** peers)
  - `critical_policy_change` — Critical Policy Change (**2** peers)
  - `policy_weakening` — Policy Weakening (**2** peers)
- **Fields:** `Title`, `Summary`, `Target resource type` (defaults to `test_artifact` in non-production / `publication` in production).
- **Queue item controls:** Comment input (`Optional review or cancellation note…`), **Approve**, **Request changes**, **Reject**, **Revise request** (requester-only on non-terminal requests), **Cancel request** (requester-only on non-terminal requests — no unilateral `super_administrator` override), **Execute approved request** (opens `I CONFIRM` dialog when `quorumRequired >= 2`).

## 4. Step-by-Step Walkthrough

1. **Routine publication (1 eligible peer required):**
   - Sign in as **`Dir A`** → `/governance` → submit `routine_publication` (Title: `Preview Routine Check`, Summary: `Verify 1-peer quorum`).
   - Confirm card shows `Quorum 0/1 (eligible: 2, denom: 2)`, `Pending review`, and a `Payload SHA-256`.
   - **Self-approval check (`Dir A`):** Confirm **Approve / Request changes / Reject** buttons are **absent** for `Dir A`; optional API check with `Dir A`'s session returns `403` and logs `governance.self_approval_blocked`.
   - **Notifications check (`Dir B` & `Dir C`):** Open **Notifications** → confirm peer approval alerts exist for both `Dir B` and `Dir C` (and **not** `Dir A`, `SA`, or `CM`).
   - **Approve (`Dir B`):** Sign in as `Dir B` → `/governance` → add note `Routine peer approved` → click **Approve**. Confirm status changes to **`Approved`** (`Quorum 1/1`).
   - **Execute once (`Dir B`):** Click **Execute approved request** → confirm status becomes **`Completed (executed)`** and button disappears. (Direct repeat API call `action: 'execute'` returns `409 Conflict`.)
2. **Critical approval (both eligible peers required):**
   - Sign in as **`Dir A`** → submit `critical_policy_change` (Title: `Preview Critical Dual Check`).
   - Confirm `Quorum 0/2 (eligible: 2, denom: 2)`.
   - Sign in as **`Dir B`** → click **Approve** → confirm status **stays `Pending review`** (`Quorum 1/2`). Confirm **Execute approved request** is **not** available.
   - Sign in as **`Dir C`** → click **Approve** → confirm status becomes **`Approved`** (`Quorum 2/2`).
   - Click **Execute approved request** → confirm branded **`I CONFIRM`** dialog appears and execute button stays disabled until `I CONFIRM` and a reason are entered → confirm execution succeeds once.
3. **Non-director voting & Super Administrator bypass rejection:**
   - Sign in as **`CM`** → `/governance` → confirm **no** `Approve`, `Request changes`, `Reject`, or `Execute approved request` buttons render.
   - Sign in as **`SA`** → `/governance` → confirm **no** voting or execution buttons render. Optional API POST `{ action: 'decision', ... }` as `SA` or `CM` returns **`403`** and logs `rbac.permission_denied`.
   - Verify `SA` cannot grant `governance:requests:review` or `governance:requests:execute` to `CM` or self via `/access` permission overrides (`403`).
4. **Rejection & Change-request safeguards:**
   - Submit a `routine_publication` as `Dir A`.
   - As `Dir B`, click **Request changes** with a note → confirm status becomes **`Changes requested`** and comment appears.
   - As `Dir C`, click **Reject** with a note → confirm status becomes **`Rejected`** and voting/execution buttons disappear.
5. **Revision invalidation & cancellation safeguards (UI + API):**
   - Submit a `routine_publication` as `Dir A` and approve once as `Dir B` (`Approved`).
   - Sign in as `Dir A` → click **Revise request** → update **Updated summary** + enter **Revision note** → click **Save revision & reset approvals**.
   - Confirm badge updates to **`Rev 2 · Quorum 0/1`**, status resets to **`Pending review`**, SHA-256 hash updates, prior approval is invalidated, and peer directors receive a `governance.request_revised` notification.
   - Verify `SA` and `Dir B` do **not** see **Revise request** or **Cancel request** on `Dir A`'s request (API attempts return `403`).
   - As `Dir A`, click **Cancel request** on an open request and confirm status becomes **`Cancelled`**.
6. **Formal Governance Mode check (Preview ONLY — optional final step):**
   - Sign in as **`SA`** → `/governance` → click **Enable formal mode** (fresh re-auth + `I CONFIRM` + reason).
   - Attempt to **Disable policy…** on `workflow.routine_peer_approval` → confirm it creates a **`pending` dual-approval peer request** (`Formal governance request created for peer approval.`) rather than disabling immediately.
   - Confirm attempting to revert `governance.operating_mode` back to `initial_delivery` is blocked (`403`).
   - Confirm attempting to reassign a `director` role in `/access` is blocked unilaterally (`403`).
7. **Audit trail & notification verification:**
   - Open **Audit Trail** (`/audit`) as `Dir A` or `SA` → filter category **`governance`**.
   - Confirm hash-chained records exist for `governance.request_created`, `governance.decision_approve`, `governance.decision_request_changes`, `governance.decision_reject`, `governance.request_executed`, `governance.self_approval_blocked` (if tested), and `rbac.permission_denied` (if tested).
   - Open **Notifications** → verify live lifecycle badges updated accurately (`Completed (executed)`, `Rejected`, `Cancelled`).

## 5. Rollback / Reset Note

Keep `development` in `initial_delivery` until explicitly approved by the owner. Never use real director accounts during Phase 1 testing.
