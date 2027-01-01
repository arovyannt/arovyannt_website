---
id: kb-audit-trail
title: Audit Trail Interpretation and Limitations
summary: Explains protected append-only hash-chained audit events, filtering, automatic redaction, UTC forensic timestamps, and database-owner limitations.
module: audit-trail
audience:
  - administrator
  - super_administrator
  - director
visibility: restricted_admin_guidance
requiredPermissions:
  - audit:events:read
milestone: M04
status: implemented
sources:
  - packages/auth/src/audit.ts
  - apps/admin/src/components/audit-view.tsx
lastVerified: 2027-01-01
keywords:
  - audit
  - logs
  - hash chain
  - append-only
  - redaction
  - forensics
  - utc
---

# Audit Trail

The Audit Trail is restricted to roles holding `audit:events:read` (Super Administrator, Director, Administrator). Content Manager and Viewer accounts do not receive audit data in either the Audit Trail page or the Overview dashboard.

## Integrity Model & Honest Limitations

- Audit rows are **protected, append-only, and SHA-256 hash-chained** (`previousEventHash` → `eventHash`).
- Chain-head selection and appends are **serialized across concurrent connections** via PostgreSQL transaction-scoped advisory locking (`pg_advisory_xact_lock`) with strictly monotonic timestamps for new events and database-level unique partial indexes preventing chain forks or duplicate genesis records.
- The least-privilege application runtime database role has `UPDATE`, `DELETE`, and `TRUNCATE` revoked on audit tables (and is `SELECT`-only on `roles`, `permissions`, and `role_permissions`).
- **Limitation:** This protects against application-level modification, not against a privileged database owner or hosting-platform administrator rewriting tables directly. Do not claim external database-owner tamper resistance without independent off-site anchoring.

## Searching, Filtering, and Details

- Filter by free-text query (action, actor, entity, correlation ID), category (`auth`, `security`, `governance`, `content`, `system`), and outcome (`success`, `denied`, `failure`).
- Table rows display human-readable event descriptions, role names, and local-timezone timestamps.
- Opening **Details** displays exact machine-readable action codes, actor IDs, entity IDs, correlation IDs, UTC and local timestamps, hash-chain values, redacted before/after diffs, and revision snapshot loading when stored separately.

## Automatic Redaction

Secrets, passwords, tokens, TOTP secrets, recovery codes, and sensitive headers are stripped before persistence and recorded in `redactedFieldsJson`.

## Related Guides

- [Security and Sessions](./security-and-sessions.md)
- [Glossary](./glossary.md)
