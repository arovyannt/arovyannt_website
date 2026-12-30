---
id: kb-readme
title: Admin Knowledge Base — Purpose and Maintenance Contract
summary: Explains the organization, metadata schema, public-repository safety rules, and milestone maintenance contract for the AROVYANNT Admin Console knowledge base.
module: knowledge-base
audience:
  - administrator
  - super_administrator
  - director
  - content_manager
  - viewer
visibility: general
requiredPermissions:
  - admin:overview:read
milestone: M04
status: implemented
sources:
  - AGENTS.md
  - docs/traceability/REQUIREMENTS_MATRIX.md
lastVerified: 2026-12-28
keywords:
  - knowledge base
  - documentation
  - maintenance
  - metadata
  - ai assistant
---

# AROVYANNT Admin Knowledge Base

This directory is the version-controlled knowledge foundation for the AROVYANNT Admin Console and its planned future read-only AI assistant.

No AI assistant, LLM integration, embedding pipeline, vector database, or floating chat widget is implemented yet. Those capabilities remain planned for Milestone 11 pending separate architecture, provider, and cost approval.

## Organization

See [index.md](./index.md) for the complete topic directory. General user guidance is separated from administrator and security guidance via structured front-matter metadata (`audience`, `visibility`, and `requiredPermissions`).

## Mandatory Security Boundaries

- **Public-repository safety:** Because the repository is currently public, **every document here must remain safe for public exposure**. Never commit passwords, API keys, TOTP secrets, recovery codes, invitation tokens, database URLs, personal data, or sensitive operational exploits.
- **Metadata is not access control:** Front-matter fields (`visibility`, `requiredPermissions`) describe intended classification only. The future AI assistant **must** enforce server-side authorization **before** retrieving chunks and before generating responses.
- **Permission-scoped retrieval strategy:** Documents that blend general overview concepts with privileged operational actions (such as `account-management.md` and `governance.md`) must be chunked or split at section boundaries by `requiredPermissions` prior to M11 indexing, so lower-privilege roles receive general guidance (e.g., requesting access or viewing status) without retrieving privileged mutation procedures. Keep the Engineering Blog Register (`docs/engineering-blogs/`) completely separate from this operational knowledge base.
- **Read-only assistant principle:** Any future assistant may explain workflows, policies, and troubleshooting steps using authorized documents only. It must never mutate data, approve requests, reassign roles, change policies, or execute administrative operations.

## Required YAML Front Matter

Every Markdown document in `docs/knowledge-base/` must declare:

- `id` — unique stable identifier (`kb-*`)
- `title` — concise human-readable title
- `summary` — one-sentence summary
- `module` — primary admin area or cross-cutting concern
- `audience` — list of intended roles
- `visibility` — `general` or `restricted_admin_guidance`
- `requiredPermissions` — permission keys aligned with the console RBAC model
- `milestone` — milestone that introduced or last materially changed the topic
- `status` — `implemented`, `planned`, `unavailable`, or `owner_decision_pending`
- `sources` — authoritative repository paths
- `lastVerified` — ISO date (`YYYY-MM-DD`)
- `keywords` — searchable terms

## Maintenance Contract

Every forthcoming milestone that introduces or modifies an admin feature, workflow, navigation item, permission, governance rule, error procedure, configuration option, or feature availability **must** update the corresponding document(s) here in the same milestone.

Run `npm run check:kb` (also included in `npm run verify`) to verify front-matter completeness, unique IDs, valid internal Markdown links, and zero obvious secret patterns.
