# AROVYANNT Website & Admin Monorepo

Official repository for **AROVYANNT** (`https://arovyannt.in/`) — _"Innovating Today. Enriching Tomorrow."_ · _"Limitless by Nature"_.

Currently at **Milestone 02 — Architecture Foundation** on branch `website-setup-hero-section`.

## Workspace Layout

- `apps/web` — Public website (Next.js App Router, self-hosted **Philosopher** headings + **Manrope** body/UI, port `3000`).
- `apps/admin` — Independently deployable Admin & CMS shell (Next.js App Router, **Manrope** only, `noindex, nofollow`, port `3001`).
- `packages/config` — Shared strict TypeScript configs.
- `packages/contracts` — Shared Zod API, health, audit, and notification schemas.
- `packages/utils` — Structured redacted logger, typed errors, UTC time, correlation IDs.
- `packages/ui` — Locked design tokens, Tailwind CSS v4 theme, and branded primitives (including native `<dialog>` `ConfirmDialog`).
- `docs/` — Persistent project context (authoritative handoff v1.2, decision registers, 220-ID traceability matrix, asset manifest, ADRs, engineering standards, progress, release readiness).
- `AGENTS.md` — Always-on Antigravity workspace guardrails.

## Requirements

- Node.js `>= 22.12.0` (verified on `v24.21.0`)
- npm `>= 10.0.0` (verified on `12.1.0`)

## Local Development

```bash
npm install
npm run dev:web     # http://localhost:3000  (health: /api/health)
npm run dev:admin   # http://localhost:3001  (health: /api/health)
```

## Verification Commands

```bash
npm run format:check
npm run lint
npm run typecheck
npm test
npm run check:secrets
npm run build
npm run test:e2e    # Runs Playwright + axe against production builds of both apps
```

## Preview Deployment (Vercel)

Keep deployments reproducible and hosting-independent (no `vercel.json` required):

- **Framework Preset:** `Next.js`
- **Root Directory:** `apps/web` (or `apps/admin` for the admin project)
- **Include source files outside the Root Directory:** Enabled
- **Install Command:** Default (`npm install` from root directory — now resolves `@tailwindcss/postcss`, `tailwindcss`, `typescript`, and `@types/*` declared in each app's `devDependencies`), **or** explicitly `npm ci` from the repository root
- **Build Command:** Default (`next build`)
- **Output Directory:** Default (`.next`)
- **Environment:** Do **not** set `NODE_ENV=production` during install, as npm omits `devDependencies` required for CSS/TypeScript compilation during `next build`
- **Node.js Version:** `22.x` or `24.x` (matches `engines.node >= 22.12.0`)

## Documentation Index

- [Master Handoff v1.2](docs/spec/AROVYANNT_Antigravity_Master_Handoff_v1.2.md)
- [Approved Decisions](docs/decisions/APPROVED_DECISIONS.md) · [Pending Decisions](docs/decisions/PENDING_DECISIONS.md) · [Superseded Decisions](docs/decisions/SUPERSEDED_DECISIONS.md)
- [Requirements Traceability Matrix (220 IDs)](docs/traceability/REQUIREMENTS_MATRIX.md)
- [Progress Log](docs/traceability/PROGRESS.md)
- [Asset Manifest](docs/assets/ASSET_MANIFEST.md)
- [ADR-0001 Monorepo Foundation](docs/architecture/ADR-0001-monorepo-foundation.md)
- [Engineering Standards](docs/standards/ENGINEERING_STANDARDS.md)
- [Release Readiness](docs/release/RELEASE_READINESS.md)
