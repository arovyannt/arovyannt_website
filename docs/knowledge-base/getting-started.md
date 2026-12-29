---
id: kb-getting-started
title: Getting Started with the AROVYANNT Admin Console
summary: Introduces the console layout, navigation visibility, overview metrics, and local timezone display.
module: overview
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
  - apps/admin/src/components/admin-shell.tsx
  - apps/admin/src/components/overview-view.tsx
lastVerified: 2026-12-28
keywords:
  - overview
  - sidebar
  - navigation
  - dashboard
  - metrics
---

# Getting Started

The AROVYANNT Admin Console is a private, invitation-only application separate from the public website. Public search engines are blocked through HTTP headers and metadata.

## Console Layout

- **Branded Sidebar:** Displays the original AROVYANNT emblem and wordmark, your authorized navigation links, your display name, role label, and the **Sign out** control.
- **Permission-Scoped Navigation:** Modules appear in the sidebar only when your account holds the matching read permission:
  - **Overview** (`admin:overview:read`)
  - **Access Control** (`access:users:read`)
  - **Governance** (`governance:requests:read`)
  - **Audit Trail** (`audit:events:read`)
  - **Notifications** (`notifications:read`)
  - **Security & Sessions** (`settings:security:manage`)
- **Direct URL Protection:** Navigating directly to an unauthorized route redirects back to Overview with an access-denied notice and records a denial event in the audit log.

## Overview Metrics

Overview KPI cards and activity feeds are queried **only** for slices your role is permitted to view:

- **Active & Ready Accounts:** Accounts that are active, allowlisted, and enrolled in TOTP MFA. Distinct from **registered**, **pending MFA**, **suspended**, and **revoked** counts.
- **Allowlisted Emails:** Emails currently authorized (`allowed`) versus `revoked`.
- **Pending Approvals:** Governance requests awaiting peer review (when authorized to view Governance).
- **Audit Events & Recent Activity:** Shown only to roles holding `audit:events:read` (Super Administrator, Director, Administrator).

## Timestamps

Tables display dates in your browser's local timezone with the timezone abbreviation shown. UTC timestamps are preserved internally and displayed in forensic detail panels and hover tooltips.

## Related Guides

- [Authentication](./authentication.md)
- [Roles and Permissions](./roles-and-permissions.md)
- [Security and Sessions](./security-and-sessions.md)
