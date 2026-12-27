# ADR-0001: Monorepo & Foundation Architecture

- **Status:** Accepted (Milestone 02, 25 December 2026)
- **Decider:** Shashank Gupta

## Context

AROVYANNT requires two independently deployable Next.js applications (public website and admin/CMS) sharing brand tokens, validation contracts, audit/notification schemas, and engineering utilities, with strict hosting portability and low overhead on Node `v24.21.0` / npm `12.1.0`.

## Decision

1. **Workspaces:** Use built-in **npm workspaces** (`apps/*`, `packages/*`). Defer Turborepo until build/task orchestration warrants it.
2. **Applications:**
   - `apps/web` — Next.js `16.5.3` App Router, self-hosted **Philosopher** + **Manrope** (`next/font/google`), port `3000` locally.
   - `apps/admin` — Next.js `16.5.3` App Router, self-hosted **Manrope** exclusively, strict `noindex, nofollow, noarchive`, port `3001` locally.
3. **Shared Packages:** Internal TypeScript source exports transpiled cleanly by Next.js (`transpilePackages`) and aliased in Vitest:
   - `@arovyannt/config` — strict shared TS configs.
   - `@arovyannt/contracts` — Zod v4 API envelopes, health, audit, and notification schemas.
   - `@arovyannt/utils` — typed `AppError`, PII/secret redaction, structured JSON logger, UTC ISO timestamps, correlation IDs.
   - `@arovyannt/ui` — locked brand/semantic tokens (no unapproved colour derivatives), Tailwind CSS v4 `@theme`, branded primitives including native `<dialog>` `ConfirmDialog`.
4. **Compatibility Pins:**
   - Pin `typescript@5.9.3` (not 7.x) because `eslint-config-next@16.5.3` requires `<6.1.0` and `typescript-eslint@8.56.0` requires `<6.0.0`.
   - Pin `eslint@9.39.5` (not 10.x) because bundled `eslint-plugin-react`, `eslint-plugin-jsx-a11y`, and `eslint-plugin-import` specify ESLint `<= 9`.
5. **Hosting Independence:** Zero reliance on Vercel-only runtime APIs; environment configuration documented in `.env.example`.

## Consequences

- Reproducible lockfile with zero global tool prerequisites beyond Node and npm.
- Both apps build, lint, typecheck, and deploy completely independently.
- Database (`packages/db` + Drizzle ORM direction) and auth/governance (`packages/domain`) plug cleanly into the workspace in Milestone 04.
