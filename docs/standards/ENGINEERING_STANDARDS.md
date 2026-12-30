# AROVYANNT Engineering Standards

## TypeScript & Code Quality

- Strict mode enabled across all workspaces (`strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `noFallthroughCasesInSwitch`, `verbatimModuleSyntax`).
- Explicit `any` is banned (`@typescript-eslint/no-explicit-any: "error"`).
- Type-only imports enforced (`consistent-type-imports`).
- Formatting enforced via Prettier (`npm run format:check`).

## UI, Design System & Accessibility

- Target **WCAG 2.2 AA** for both public and admin apps.
- Public headings use **Philosopher**; all body/UI and the entire admin app use **Manrope** (local TTFs via `next/font/local` under `packages/ui/fonts/`, `font-synthesis: none`, zero external font requests).
- **Never** use default browser `alert()`, `confirm()`, or `prompt()` (`no-alert: "error"`). Use `@arovyannt/ui` `ConfirmDialog` (native `<dialog>` with `showModal()`, `overscroll-behavior: contain`, safe `Cancel` focus for destructive actions, `returnValue` reset on close, and pointer fallback for Safari light-dismiss).
- Do not add unapproved colour derivatives without owner approval (see Decision E5).
- Always respect `prefers-reduced-motion: reduce`.

## Security, Privacy & Observability

- Never commit secrets or `.env*` files (run `npm run check:secrets`).
- All APIs follow `@arovyannt/contracts` envelopes with UTC ISO-8601 timestamps and correlation IDs.
- All logs pass through `redactRecord()` in `@arovyannt/utils`.
- Enforce authorization, allowlist, TOTP, quorum, and audit controls strictly server-side.
- Admin and non-production web environments emit `X-Robots-Tag: noindex, nofollow` and disallow crawling via `robots.ts`.

## Git & Testing Discipline

- **Permanent branching strategy (`D-13`):** `main` is the owner-approved release baseline; `develop` is the permanent integration and Preview branch. Branch every new milestone/feature from the latest `develop` (confirm with owner first and run `git switch develop && git pull --ff-only origin develop && git switch -c <new-branch-name>`). Target all implementation PRs to `develop`; merging into `main` requires explicit release approval. Do not create unapproved branches per task/subsection or push directly to protected `develop`/`main`.
- Production E2E builds use isolated `NEXT_DIST_DIR=.next-e2e` (`npm run build:e2e`) and dedicated Playwright ports (`3100`/`3101`) so active `next dev` servers on `.next/dev` (`3000`/`3001`) are never disrupted. Never run `rm -rf apps/*/.next` while an owner-managed dev server is running.
- Every increment runs `npm run verify` + `npm run test:e2e` as relevant before requesting owner review.
- Commit and push only when explicitly authorized by Shashank Gupta.

## Permanent Milestone Completion Protocol

Every code-generating milestone concludes with:

1. Concise implementation summary.
2. Acceptance criteria verification.
3. Actual test results, including failures and untested scenarios.
4. Guardrail compliance and deviations.
5. Outstanding blockers and decisions.
6. Exact commands to run and test locally.
7. Suggested conventional commit message.
8. Exact Git staging, commit and push commands.
