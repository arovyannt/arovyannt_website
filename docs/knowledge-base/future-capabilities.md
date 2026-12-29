---
id: kb-future-capabilities
title: Planned and Unavailable Capabilities
summary: Clearly separates planned future milestone modules from currently implemented Admin Console capabilities.
module: roadmap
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
status: planned
sources:
  - docs/traceability/REQUIREMENTS_MATRIX.md
  - docs/decisions/PENDING_DECISIONS.md
lastVerified: 2026-12-29
keywords:
  - roadmap
  - planned
  - subscriptions
  - newsletter
  - ai assistant
  - telegram
  - github
  - google oauth
  - resend
---

# Future Capabilities (Not Yet Implemented)

This page tracks planned or pending items so console users and future retrieval systems never treat roadmap items as currently active features.

| Capability                                                                                                                                                                          | Target Milestone | Current Status                                                                               |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | -------------------------------------------------------------------------------------------- |
| **Google OAuth SSO (live login)**                                                                                                                                                   | M04 Batch B      | Code hardened & ready; awaiting owner company Google Cloud OAuth credentials                 |
| **Resend Live Email Delivery**                                                                                                                                                      | M04 Batch B      | Branded templates & no-silent-fallback adapter ready; awaiting API key & sender setup        |
| **Admin Deployment (Hosted Preview)**                                                                                                                                               | M04 Batch C      | Locally implemented and tested; hosted Vercel Admin preview deployment pending authorization |
| **CMS Content Editor & Media**                                                                                                                                                      | M05              | Planned (not yet implemented)                                                                |
| **Company Subscription Management** (paid vendor services, renewal reminders at 1 month / 15 / 7 / 3 / 2 / 1 days)                                                                  | M05 / M12        | Planned (`04-S01`, `13-S01`); renewal-day/overdue/dedup details pending owner confirmation   |
| **Newsletter Subscriptions** (separate from company paid services — subscriber list, double opt-in, unsubscribe, privacy/retention)                                                 | M05 / M08 / M10  | Planned (`04-S02`, `08-S01`, `18-S01`)                                                       |
| **Legal Pages** (Privacy Policy, Terms & Conditions)                                                                                                                                | M10              | Planned                                                                                      |
| **Admin AI Assistant** (read-only, role-aware, emblem entry, floating/draggable + keyboard positioning, subtle breathing glow, occasional horizontal swirl, reduced-motion support) | M11              | Planned (`11-S01`); provider, model, retrieval architecture, and cost require owner approval |
| **Telegram Sentinel & Renewal Alerts**                                                                                                                                              | M12              | Planned (`13-S01`, `13-S02`); PII/secret rejection enforced                                  |
| **GitHub Peer-Review Governance Integration**                                                                                                                                       | M12–M13          | Unavailable (`16-S01`); toggle locked until supported API integration exists                 |

## Owner Decisions Pending

- Session duration confirmation (currently 15m inactivity, 12h absolute, 5m fresh window, 5 TOTP attempts).
- Final policy decision on `restriction.strict_invite_only` (locked enabled while public registration is unauthorized).
- Proposed director MFA-loss and deadlock recovery procedure (`docs/architecture/SECURITY_THREAT_MODEL.md`).
- Vercel Admin hosting plan, commercial-use eligibility, and Deployment Protection settings (`docs/release/VERCEL_ADMIN_DEPLOYMENT.md`).
