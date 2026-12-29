# AROVYANNT Engineering Blog Register

This directory is the version-controlled editorial planning register documenting real engineering decisions, trade-offs, and verified milestones across the AROVYANNT platform.

It is **separate** from the operational Admin AI Knowledge Base (`docs/knowledge-base/`). No public blog publishing module is implemented here; article authoring and publishing remain Milestone 08 scope.

## Public-Repository Safety Rules

Because this repository is currently public:

- **Never** include credentials, API keys, secrets, internal database branch/endpoint IDs, real personal data, unconfirmed office addresses, recovery bypasses, or exploitable security details.
- **Never** fabricate metrics, performance claims, client names, or unverified test results. Reference actual repository ADRs and validated evidence documents only.
- Mark every entry with explicit **Publication Readiness** and **Security / Confidentiality Review** statuses before drafting or publishing in M08.

## Maintenance Contract

Every forthcoming milestone with meaningful architecture, security, performance, or UX decisions should add or update concise entries in [REGISTER.md](./REGISTER.md) within the same milestone.

## Status Definitions

- **Publication Readiness:** `Candidate (Seeded)` · `Outline Ready` · `Drafted` · `Owner Approved` · `Published (M08+)`
- **Security Review:** `Public-Safe Summary` · `Requires Redaction Review` · `Cleared for Publication`
