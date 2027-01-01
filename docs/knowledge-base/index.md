---
id: kb-index
title: Admin Knowledge Base Index
summary: Topic index mapping every implemented, planned, and restricted AROVYANNT Admin Console guide.
module: knowledge-base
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
  - docs/knowledge-base/README.md
lastVerified: 2026-12-31
keywords:
  - index
  - navigation
  - topics
  - search
  - catalog
---

# Topic Index

## General Console Guidance

| Document                                               | Module                | Status      | Summary                                                                                         |
| ------------------------------------------------------ | --------------------- | ----------- | ----------------------------------------------------------------------------------------------- |
| [getting-started.md](./getting-started.md)             | Overview & Navigation | Implemented | First sign-in, sidebar modules, overview metrics, and permission scoping                        |
| [authentication.md](./authentication.md)               | Authentication        | Implemented | Password sign-in, mandatory TOTP, recovery codes, password reset, and sign-out dialog           |
| [security-and-sessions.md](./security-and-sessions.md) | Security & Sessions   | Implemented | Inactivity lock, absolute expiry, fresh re-authentication, and session revocation               |
| [notifications.md](./notifications.md)                 | Notifications         | Implemented | In-app inbox, governance lifecycle badges, simulated local email delivery, and future Telegram  |
| [glossary.md](./glossary.md)                           | Reference             | Implemented | Definitions of business, governance, and security terminology                                   |
| [troubleshooting.md](./troubleshooting.md)             | Support               | Implemented | Safe resolution guidance for sign-in, MFA, invite, governance, HTTP `307`, and `INVALID_ORIGIN` |
| [cms-and-media.md](./cms-and-media.md)                 | CMS & Media           | Implemented | Content inventory, MIT Tiptap no-italic editor, approvals, scheduling, Media Library, reader    |
| [future-capabilities.md](./future-capabilities.md)     | Roadmap               | Planned     | Upcoming modules not yet active in the current build                                            |

## Administrator & Governance Guidance

| Document                                                   | Module         | Status      | Summary                                                                                                      |
| ---------------------------------------------------------- | -------------- | ----------- | ------------------------------------------------------------------------------------------------------------ |
| [account-management.md](./account-management.md)           | Access Control | Implemented | Allowlisting, single-use invitations, reissue, suspension, role reassignment, and bootstrap CLI              |
| [roles-and-permissions.md](./roles-and-permissions.md)     | RBAC           | Implemented | Five-role matrix, explicit deny overrides, and anti-escalation safeguards                                    |
| [governance.md](./governance.md)                           | Governance     | Implemented | Equal director quorum, payload-hash binding, thresholds, locked policies, and deadlock handling              |
| [audit-trail.md](./audit-trail.md)                         | Audit Trail    | Implemented | Protected append-only hash-chained events, filtering, redaction, and limitations                             |
| [hosting-and-portability.md](./hosting-and-portability.md) | Infrastructure | Planned     | Permanent D-33 portability, D-13 branching & `develop` Preview URL, regional alignment, and D-34 dev hosting |

See [README.md](./README.md) for maintenance rules and public-repository safety requirements.
