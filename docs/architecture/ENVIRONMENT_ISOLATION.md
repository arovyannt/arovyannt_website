# Environment Isolation Matrix & Fail-Closed Safeguards

Last updated: 2026-12-30 (M04 — `D-35` Tiered Re-Auth & Resend Verification Reconciled)

## 1. Environment, Database Branch & Deployment Mapping

| Environment            | `APP_ENV`     | Purpose                             | Database Target / Branch                                                                                           | Deployment Target                                                                                             | Data Class                                 | Email Provider                                                             |
| ---------------------- | ------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | -------------------------------------------------------------------------- |
| **Local Development**  | `development` | Engineering & manual UI review      | Neon `development` branch (`arovyannt_runtime`) **or** local `.pglite-dev` (never remote prod)                     | Localhost (`:3000` web / `:3001` admin)                                                                       | Synthetic only (`@test.arovyannt.invalid`) | `resend` (`notify.arovyannt.in`, dev key; external delivery OK, spam open) |
| **Controlled Preview** | `preview`     | Remote PR/milestone review (gated)  | Neon `preview` branch (`br-icy-snow-bsyk0l91`, `arovyannt_runtime_preview`, TLS required)                          | Vercel immediate dev candidate (`D-34`, eligibility & Admin protection unresolved; Render/Hostinger deferred) | Synthetic only                             | `resend` (`notify.arovyannt.in`, preview key — hosted delivery unverified) |
| **Automated Tests**    | `test`        | Vitest integration & Playwright E2E | Ephemeral in-memory / `.pglite-e2e` **or** isolated Neon `test` branch                                             | CI / local runner (`NEXT_DIST_DIR=.next-e2e`, ports `3100`/`3101`)                                            | Synthetic only                             | `local_test`                                                               |
| **Future Production**  | `production`  | Live AROVYANNT operations (Phase 3) | Dedicated Neon `production` branch/project (separate `arovyannt_runtime` + migration roles) — **untouched in M04** | Final authorized host (`https://arovyannt.in/` + separate admin origin)                                       | Live operational data                      | `resend` (verified domain mandatory)                                       |

> `apps/web` stays completely decoupled from PostgreSQL and authentication secrets across ALL four environments.
>
> **Portability contract (`D-33`, `16-S02`–`16-S07`):** Both applications must remain independently packageable as standard OCI-compatible Docker images with provider-specific deployment configs kept isolated from application logic. Never weaken authentication, MFA, RBAC, governance, audit integrity, or environment isolation to fit hosting-plan restrictions. Before final production release, demonstrate deployment portability across at least two independent compatible hosting environments using the same images. Nonstandard runtimes (e.g., Cloudflare Workers) require separate validation; do not claim universal runtime compatibility. See `docs/knowledge-base/hosting-and-portability.md`.

## 2. Sanitized Environment-Variable Matrix

_(Variable names and policies only — ZERO real values or secrets.)_

| Variable                        | Scope                        | Dev                                                        | Preview                                            | Test                             | Production                                                                |
| ------------------------------- | ---------------------------- | ---------------------------------------------------------- | -------------------------------------------------- | -------------------------------- | ------------------------------------------------------------------------- |
| `APP_ENV`                       | Server                       | `development`                                              | `preview`                                          | `test`                           | `production`                                                              |
| `EXPECTED_DB_ENV_MARKER`        | Server                       | `development`                                              | `preview`                                          | `test`                           | `production`                                                              |
| `DB_DRIVER`                     | Server (Admin)               | `pg` or `pglite`                                           | `pg` (**`pglite` blocked**)                        | `pglite` or `pg`                 | `pg` (**`pglite` blocked**)                                               |
| `DATABASE_URL`                  | Server (Admin, runtime role) | Dev pooled TLS (`arovyannt_runtime`) / omitted for PGlite  | Preview pooled TLS (`arovyannt_runtime_preview`)   | Test branch / omitted for PGlite | Prod pooled TLS (`arovyannt_runtime`, **must differ** from migration URL) |
| `DATABASE_MIGRATION_URL`        | CLI / CI only                | Dev direct URL                                             | Preview direct URL                                 | Test direct URL                  | Prod direct owner URL (**never** in app runtime)                          |
| `BETTER_AUTH_SECRET`            | Server (Admin)               | Optional locally                                           | **Required** (`>= 32` chars, unique)               | Ephemeral test key               | **Required** (`>= 32` chars, unique)                                      |
| `AUTH_ENCRYPTION_KEY`           | Server (Admin)               | Optional locally                                           | **Required** (`>= 32` chars, unique)               | Ephemeral test key               | **Required** (`>= 32` chars, unique)                                      |
| `BETTER_AUTH_URL`               | Server (Admin)               | `http://localhost:3001`                                    | HTTPS preview URL (**required**)                   | `http://127.0.0.1:3101`          | HTTPS prod admin URL (**required, HTTPS enforced**)                       |
| `TRUSTED_ORIGINS`               | Server (Admin)               | Local origins                                              | Exact preview origin(s)                            | `http://127.0.0.1:3101`          | Exact prod admin origin only                                              |
| `GOOGLE_CLIENT_ID` / `SECRET`   | Server (Admin)               | Optional                                                   | Separate OAuth client recommended                  | Disabled / mocked                | Dedicated prod OAuth client                                               |
| `EMAIL_PROVIDER`                | Server (Admin)               | `resend` (Dev domain-restricted key) or `local_test`       | `resend` (Preview key; unverified) or `local_test` | `local_test`                     | `resend` (**`local_test` blocked**)                                       |
| `EMAIL_FROM` / `RESEND_API_KEY` | Server (Admin)               | **Required** for `resend` (`security@notify.arovyannt.in`) | **Required** for `resend` (separate Preview key)   | Never set                        | **Required** (verified domain)                                            |
| `NEXT_PUBLIC_SITE_URL`          | Client/Server (`web`)        | `http://localhost:3000`                                    | Preview web URL                                    | `http://127.0.0.1:3100`          | `https://arovyannt.in`                                                    |

_(No secrets may EVER use the `NEXT_PUBLIC_` prefix.)_

## 3. Code-Enforced Fail-Closed Safeguards

1. **Driver Lock (`packages/db/src/env.ts`):** `DB_DRIVER="pglite"` throws immediately when `APP_ENV` is `preview`, `staging`, or `production`.
2. **TLS & Host Lock:** `DATABASE_URL` pointing to `localhost`, `127.0.0.1`, or `sslmode=disable` throws immediately in `preview`, `staging`, and `production`.
3. **Production Role Separation:** `DATABASE_URL === DATABASE_MIGRATION_URL` throws immediately in `production`.
4. **HTTPS & Email Lock:** Non-HTTPS `BETTER_AUTH_URL` and `EMAIL_PROVIDER="local_test"` throw immediately in `production`.
5. **Database Environment Marker (`assertDatabaseEnvironmentMatch`):** `seedDatabase()` stamps `app_settings['environment.identity'] = { appEnv }`. Both `seedDatabase()` and `checkDatabaseReadiness()` fail closed (`ENVIRONMENT_MISMATCH`) if a runtime or seed process connects to a database stamped for another environment.
6. **Secret-Safe Validation Errors:** `getServerEnv()` reports invalid **key names only**, never printing credential values.
7. **Isolated Test Tooling:** `apps/admin/scripts/seed-e2e.ts` hard-exits unless `APP_ENV=test` and `DB_DRIVER=pglite`. E2E builds use `NEXT_DIST_DIR=.next-e2e` and dedicated ports `3100`/`3101`.
