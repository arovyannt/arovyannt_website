---
id: kb-roles-and-permissions
title: Roles and Permissions Matrix
summary: Defines the five system roles, default permission assignments, explicit-deny precedence, and governance-voting separation.
module: rbac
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
  - packages/contracts/src/auth.ts
  - packages/db/src/seed.ts
  - packages/auth/src/rbac.ts
lastVerified: 2027-01-01
keywords:
  - roles
  - permissions
  - rbac
  - super administrator
  - director
  - administrator
  - content manager
  - viewer
---

# Roles and Permissions

Authorization is default-deny and enforced on the server for every page loader, API route, and service mutation.

## Five System Roles

| Role                                            | Governance Voter? | Primary Scope                                                                                                                                                   |
| ----------------------------------------------- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Super Administrator** (`super_administrator`) | No                | Controlled administrative role for access control, policy proposals, mode transition, and diagnostics. Never bypasses MFA, audit integrity, or director quorum. |
| **Director** (`director`)                       | Yes (equal)       | Equal peer approval and execution rights across all active allowlisted directors. Operational mutations are separately assignable.                              |
| **Administrator** (`administrator`)             | No                | Read-only access tables plus invitation management, audit viewing, diagnostics, notifications, and content support.                                             |
| **Content Manager** (`content_manager`)         | No                | Overview (scoped), Governance request submission/reading, Notifications, Security & Sessions, and content read/write. No Audit Trail or Access Control access.  |
| **Viewer** (`viewer`)                           | No                | Read-only Overview (scoped), Governance status & policies, Notifications, Security & Sessions, and content read. Cannot submit or vote on requests.             |

## Effective Permission Evaluation

Effective permissions are calculated on every authenticated request as:

`(Role Permissions ∪ Explicit User Grants) \ Explicit User Denies`

- Explicit **deny** always overrides both role permissions and explicit grants.
- Users cannot grant permissions to themselves.
- Governance voting (`governance:requests:review`) and execution (`governance:requests:execute`) rights are enforced by both RBAC **and** an active allowlisted `director` role check.
- **Catalog protection (`44` permissions, `115` role mappings):** The application runtime database role holds **`SELECT`-only** access on `roles`, `permissions`, and `role_permissions`; reference-catalogue additions occur strictly through authorized provisioning/migration credentials (`DATABASE_MIGRATION_URL`) using additive, idempotent seeding. Per-user assignments (`user_roles`), overrides (`user_permissions`), and governance policies remain managed through authorized runtime workflows.
- **Note:** `administrator` does **not** hold `governance:requests:read` and redirects to `/?denied=1` if opening `/governance` directly. See `docs/evidence/M04_MANUAL_ROLE_PERMISSION_MATRIX.md` for the full code-verified acceptance matrix.

## Related Guides

- [Account Management](./account-management.md)
- [Governance](./governance.md)
