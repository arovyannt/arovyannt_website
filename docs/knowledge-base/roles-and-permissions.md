---
id: kb-roles-and-permissions
title: Roles and Permissions Matrix
summary: Defines the four active system roles, default permission assignments, explicit-deny precedence, and governance-voting separation.
module: rbac
audience:
  - viewer
  - content_manager
  - director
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
lastVerified: 2027-01-02
keywords:
  - roles
  - permissions
  - rbac
  - super administrator
  - director
  - content manager
  - viewer
---

# Roles and Permissions

Authorization is default-deny and enforced on the server for every page loader, API route, and service mutation.

## Four System Roles

| Role                                            | Governance Voter? | Primary Scope                                                                                                                                                                                                                                                                                  |
| ----------------------------------------------- | ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Super Administrator** (`super_administrator`) | No                | Technical administration, identity, security, governance configuration, audit, diagnostics, vendor subscriptions, analytics, and unreferenced media maintenance (`media:read`, `media:delete` only — any owner/orphan). No upload, editorial, newsletter, voting, execution, or bypass rights. |
| **Director** (`director`)                       | Yes (equal)       | Broad business and operational access: full ordinary content authoring, media management (delete own only), independent ordinary approval, urgent publish by default, critical/legal governance voting and execution, subscriptions, newsletter, audit, and diagnostics.                       |
| **Content Manager** (`content_manager`)         | No                | Full ordinary editorial workflow, media management (delete own only), independent ordinary approval, newsletter management, and analytics. Urgent publication privilege requires approved governance grant/revoke.                                                                             |
| **Viewer** (`viewer`)                           | No                | Read-only business overview and analytics, personal notifications, and own account security. No content, media, governance, access control, audit, or raw diagnostics access.                                                                                                                  |

## Effective Permission Evaluation

Effective permissions are calculated on every authenticated request as:

`(Role Permissions ∪ Explicit User Grants) \ Explicit User Denies`

- Explicit **deny** always overrides both role permissions and explicit grants.
- Users cannot grant permissions to themselves.
- Governance voting (`governance:requests:review`) and execution (`governance:requests:execute`) rights are enforced by both RBAC **and** an active allowlisted `director` role check.
- **Urgent publication & Director promotion governance:** `content:publish_urgent` is granted to `director` by default and excluded from `content_manager` and `super_administrator`. Both granting/revoking `content:publish_urgent` for non-directors and promoting an existing user to `director` are **always blocked unilaterally** (even during `initial_delivery` mode) and require an approved `critical_access_change` governance request executed after critical director quorum (`>= 2` approvals).
- **Catalog protection (`44` permissions, `86` role mappings):** The application runtime database role holds **`SELECT`-only** access on `roles`, `permissions`, and `role_permissions`; reference-catalogue additions occur strictly through authorized provisioning/migration credentials (`DATABASE_MIGRATION_URL`) using additive, idempotent seeding. Per-user assignments (`user_roles`), overrides (`user_permissions`), and governance policies remain managed through authorized runtime workflows.
- **Note:** The legacy `administrator` role was physically removed in forward migration `0006_m05_remove_administrator_role.sql`, permissions were realigned in `0007_m05_four_role_permission_realignment.sql`, and Super Administrator maintenance media deletion (`media:read`, `media:delete`) was added in `0008_m05_sa_media_maintenance.sql`. Historical M04 matrix snapshots remain preserved in `docs/evidence/M04_MANUAL_ROLE_PERMISSION_MATRIX.md`.

## Related Guides

- [Account Management](./account-management.md)
- [Governance](./governance.md)
