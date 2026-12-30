# AROVYANNT Engineering Blog Register

This directory is the version-controlled editorial planning register documenting real engineering decisions, trade-offs, and verified milestones across the AROVYANNT platform.

It is **separate** from the operational Admin AI Knowledge Base (`docs/knowledge-base/`). No public blog publishing module is implemented here; article authoring and publishing remain Milestone 08 scope.

## Public-Repository Safety Rules

Because this repository is currently public:

- **Never** include credentials, API keys, secrets, internal database branch/endpoint IDs, real personal data, unconfirmed office addresses, recovery bypasses, or exploitable security details.
- **Never** fabricate metrics, performance claims, client names, or unverified test results. Reference actual repository ADRs and validated evidence documents only.
- Mark every entry with explicit **Publication Readiness** and **Security / Confidentiality Review** statuses before drafting or publishing in M08.

## Maintenance Contract

This register is a **mandatory deliverable for every subsequent milestone** introducing notable architectural, security, performance, reliability, or UX decisions. Update [REGISTER.md](./REGISTER.md) within the same milestone (avoid duplicate files; reuse existing topics where appropriate).

Each entry must capture, in public-repo-safe form:

- Engineering challenge, root cause, architectural decision / solution, and alternatives considered.
- Trade-offs and **measurable, verified outcomes** (citing repository ADRs or validation evidence — never fabricated numbers).
- Potential **practical takeaways** and **suggested diagrams, charts, or infographics** for future publication.
- Explicit **Publication Readiness** and **Security Review** statuses clearly separating publishable engineering knowledge from confidential implementation details.

Actual blog authoring, publication, and graphic creation remain deferred until the relevant content milestone (M08+).

## Status Definitions

- **Publication Readiness:** `Candidate (Seeded)` · `Outline Ready` · `Drafted` · `Owner Approved` · `Published (M08+)`
- **Security Review:** `Public-Safe Summary` · `Requires Redaction Review` · `Cleared for Publication`
