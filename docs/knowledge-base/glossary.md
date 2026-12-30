---
id: kb-glossary
title: Glossary of Console and Governance Terms
summary: Standard definitions for AROVYANNT identity, RBAC, governance, audit, and operational terms.
module: reference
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
  - packages/contracts/src/governance.ts
lastVerified: 2026-12-28
keywords:
  - glossary
  - definitions
  - quorum
  - allowlist
  - totp
  - append-only
---

# Glossary

- **Active & Ready Account:** Registered account that is `active`, `allowed` on the server-side allowlist, and has completed TOTP MFA enrollment.
- **Allowlist:** Server-side table of explicitly authorized emails and their assigned roles. Required for invitation issuance, acceptance, and sign-in.
- **Deadlock State:** Condition where fewer eligible peer directors remain than required to satisfy a governance request's quorum. Execution is blocked until resolved; quorum is never silently lowered.
- **Explicit Deny Override:** Per-user permission override that removes a permission even if granted by a role or explicit grant.
- **Formal Director Governance:** Operating mode requiring peer director approval to disable configurable policies, weaken thresholds, or modify privileged governance roles. Cannot be reverted unilaterally through the console UI.
- **Fresh Re-Authentication:** Verification of password and TOTP within the last 5 minutes, required before sensitive administrative or policy mutations.
- **Initial Delivery Mode:** Phase 1 development operating mode using synthetic accounts prior to live director onboarding.
- **Payload Hash Binding:** Cryptographic SHA-256 hash linking every director approval decision strictly to a single revision of a governance request.
- **Protected, Append-Only Audit Log:** Hash-chained audit event store with `UPDATE` and `DELETE` revoked from the application runtime database role. Distinct from absolute database-owner tamper resistance.
- **Simulated Delivery (Local):** Local email adapter recording simulated deliveries in development before Resend live credentials are configured.
- **TOTP:** Time-based One-Time Password (RFC 6238), required for all admin console sessions.
