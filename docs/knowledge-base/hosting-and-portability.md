---
id: kb-hosting-and-portability
title: Hosting Independence & Deployment Portability
summary: Defines AROVYANNT's permanent D-33 hosting-independence architecture, OCI container direction, provider-independent interfaces, nonstandard runtime caveats, and D-34 immediate development hosting direction.
module: infrastructure-and-portability
audience:
  - director
  - administrator
  - super_administrator
visibility: restricted_admin_guidance
requiredPermissions:
  - settings:security:manage
milestone: M04
status: planned
sources:
  - AGENTS.md
  - docs/decisions/APPROVED_DECISIONS.md
  - docs/decisions/PENDING_DECISIONS.md
  - docs/architecture/ADR-0001-monorepo-foundation.md
  - docs/architecture/ENVIRONMENT_ISOLATION.md
  - docs/traceability/REQUIREMENTS_MATRIX.md
lastVerified: 2026-12-31
keywords:
  - hosting independence
  - portability
  - regional alignment
  - latency
  - data residency
  - docker
  - oci
  - render
  - vercel
  - cloudflare
  - deployment
  - runtime
  - environment variables
  - health check
  - graceful shutdown
---

# Hosting Independence & Deployment Portability (`D-33`)

> **Implementation status:** Architectural policy approved under owner decision **`D-33`** (29 December 2026). OCI Dockerfiles, container build pipelines, and two-host portability validation are **not yet implemented** in Milestone 04.

This guide documents AROVYANNT's permanent hosting-independence and deployment-portability rules (`D-33`, `16-M10`, `16-S02`–`16-S07`) alongside the immediate development hosting direction (`D-34`). Because this repository is currently public under temporary owner exception `D-32`, all content here intentionally excludes credentials, connection strings, account IDs, internal emails, and deployment secrets.

## 1. Core Architectural Principles

1. **Permanent provider independence:** AROVYANNT must remain hosting-provider-independent across every milestone — never architecting business logic or runtime code around a single vendor's platform.
2. **Standard open technology stack:** Preserve the standard Node.js, Next.js App Router, PostgreSQL (`pg`), Drizzle ORM, and Better Auth architecture.
3. **Independent OCI container packaging (`16-S02`):** Both `apps/web` and `apps/admin` must be independently packageable as standard OCI-compatible Docker images. (Packaging is an approved architectural requirement; Dockerfiles will be authored in the authorized infrastructure milestone.)
4. **Zero-code-change migration (`16-S03`):** Migrating either application between compatible Node.js/container hosting platforms must not require changes to application source code.
5. **Isolated provider configuration (`16-S03`):** Provider-specific deployment manifests, routing rules, and infrastructure definitions must stay strictly isolated from application and business logic.
6. **Standard runtime contract (`16-S04`):** Rely exclusively on standard runtime environment variables, portable HTTP health endpoints (`/api/health`), configurable listening ports, graceful shutdown handling (`SIGTERM`/`SIGINT`), and externally managed secrets.
7. **Provider-independent integration interfaces (`16-S05`):** Maintain abstract adapter interfaces for object storage, transactional email, scheduled jobs, monitoring, and future AI integrations so providers can be replaced cleanly.
8. **No proprietary SDK lock-in (`16-S05`):** Do not introduce proprietary hosting SDKs or vendor-specific runtime dependencies without explicit owner approval.
9. **Zero security compromises for hosting plans:** Never weaken authentication, mandatory MFA, RBAC, director governance, audit log integrity, or environment isolation to work around hosting-plan limits or free-tier restrictions.
10. **Two-host portability demonstration (`16-S06`):** Before final production release, demonstrate deployment portability across **at least two independent compatible hosting environments** using the **same application images**.
11. **Nonstandard runtime caveat (`16-S07`):** Cloudflare Workers and other nonstandard edge/isolate runtimes require separate compatibility validation; do **not** claim universal runtime compatibility.
12. **Regional alignment (`D-33`):** Prioritize geographic and network proximity between latency-sensitive backend services (application runtimes / serverless functions) and primary databases so multi-query request paths do not incur cross-continent RTT penalties. Always evaluate region placement jointly across **data residency**, **availability**, **cost**, and **measured performance** — verify actual execution regions via response telemetry rather than assuming defaults. _(Verified in Preview: aligning compute with the primary database region reduced warm page latency from ~3.3–5.1 s to ~154–184 ms; subsequent Phase C optimization tightened JSON APIs ~6.5–13.3% further, while verified idle serverless database wake-up added ~1.8 s on the first cold query.)_

## 2. Permanent Branching & Preview Deployment Workflow (`D-13`)

- **`main`:** Owner-approved release baseline. Merging into `main` requires explicit release approval.
- **`develop`:** Permanent integration and Preview branch (protected — never push directly).
- **Permanent Admin Preview URL:** `https://arovyannt-admin-git-develop-arovyannt.vercel.app` (bound to `BETTER_AUTH_URL`, `TRUSTED_ORIGINS`, and Google OAuth redirect URI; protected behind Vercel Deployment Protection). Deployment-specific commit URLs intentionally return `HTTP 403 INVALID_ORIGIN` — see [Troubleshooting](./troubleshooting.md#http-403-invalid_origin-on-preview-urls).
- **Starting any new milestone or feature branch:** Always branch from the latest `develop` after confirming the branch name with the project owner:

  ```bash
  git switch develop
  git pull --ff-only origin develop
  git switch -c <new-branch-name>
  ```

- **Pull requests:** Target all implementation and documentation closure PRs to `develop`.

## 3. Deployment & Hosting Candidate Direction

| Stage / Target                             | Current Status (`D-32` / `D-33` / `D-34`)                                                                                                                                                        | Key Guardrails                                                                                                                                                                                 |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Local Development**                      | Active (`apps/web` `:3000`, `apps/admin` `:3001`; Neon `development` or PGlite for automated tests)                                                                                              | Runtime and migration credentials separated; zero secrets in Git.                                                                                                                              |
| **Vercel (Immediate Dev Candidate)**       | **Retained as immediate development hosting candidate** (`D-34`) to prioritise M04 and product delivery; **to be decommissioned before final business release** (`D-32`).                        | Subject to applicable plan eligibility and Admin Preview access protection. **Hobby commercial-use TOS and Password Protection limitations remain explicitly unresolved (not risk-accepted).** |
| **Render & Hostinger (Future Candidates)** | **Render** migration/evaluation **deferred** (`D-34`); both **Render** and **Hostinger** remain future hosting candidates.                                                                       | Zero additional expenditure, no custom domain/DNS changes, no deployment, and no production credentials until explicitly authorized by owner.                                                  |
| **Future Production (`Phase 2 / 3`)**      | Unselected; must satisfy OCI Docker packaging (M12, `16-S02`) and **two-host OCI image portability proof** (M13, `16-S06`) with isolated `production` Neon/PostgreSQL credentials before launch. | `arovyannt/arovyannt_website` must be converted to `Private` (`D-32`) prior to real director onboarding or final business release.                                                             |

## 4. Environment & Runtime Portability Checklist (Target Architecture)

When containerization and hosted environments are implemented in authorized milestones, each deployable image must satisfy:

- **Configurable port binding:** Respect `PORT` and `HOSTNAME` supplied by the platform rather than hardcoding local ports.
- **Portable health checks:** Expose `/api/health` returning structured JSON without leaking secrets, credentials, or internal stack traces (`apps/admin` reports database readiness separately without auto-migrating).
- **Graceful shutdown:** Handle `SIGTERM` and `SIGINT` so in-flight HTTP requests complete and PostgreSQL connection pools close cleanly during rolling restarts or container rescheduling.
- **External secret management:** Inject all credentials through platform secret stores at runtime; bake zero secrets into container images or `NEXT_PUBLIC_*` client bundles.
- **No startup migrations:** Keep schema migrations strictly in separate migration-only CLI/CI jobs with isolated credentials (`DATABASE_MIGRATION_URL`), never loaded into the application runtime.
- **Fail-closed environment identity:** Retain `APP_ENV`, `EXPECTED_DB_ENV_MARKER`, and server-enforced database marker checks across every hosted environment (see `docs/architecture/ENVIRONMENT_ISOLATION.md`).

## 5. Access Classification, Future RAG & Public Blog Separation

- **Front-matter is not access control:** The `visibility: restricted_admin_guidance` and `requiredPermissions: [settings:security:manage]` fields classify this document for human readers and future indexing pipelines only. The planned M11 read-only AI assistant **must** enforce server-side authorization **before** retrieval and generation.
- **Public-repository sanitization:** Because this document is committed to a temporarily public repository, never add hosting account IDs, dashboard URLs containing tokens, private IP addresses, webhook secrets, or real operator emails.
- **Separation from Engineering Blog Register:** Operational hosting policies and deployment checklists belong in `docs/knowledge-base/` and `docs/architecture/`. High-level public-safe engineering stories and trade-offs belong separately in `docs/engineering-blogs/`.

## 6. Authorization Boundaries

Without explicit written approval from the project owner:

- Do **not** incur any hosting, database, storage, or email expenditure.
- Do **not** modify DNS records or attach `arovyannt.in`.
- Do **not** configure or bind real production credentials.
- Do **not** deploy `apps/admin` to an unprotected or policy-ineligible hosting tier.
