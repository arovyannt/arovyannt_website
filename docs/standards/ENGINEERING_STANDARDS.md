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

### Console-Wide Admin Visual & Interaction Standards (`D-49`, Incremental Adoption Batch E+)

- **Direction:** Compact horizontal navigation cards (`~180–210 px` on desktop, illustrations above titles/descriptions), subtle dimensional surfaces, resting shadows, lightweight isometric SVG/CSS illustrations, and selective lightweight 3D rendering only where justified by visual value, performance, and accessibility (no heavy rendering dependencies without owner approval).
- **Flexible interaction defaults:** Hover elevation `~3–5 px`, hover scale `~1.02–1.025`, transition duration `~150–250 ms`, smooth restrained easing, visible keyboard focus, and reduced-motion static/minimal fallbacks. Zero unnecessary continuous animation, layout shifts, or distracting motion.
- **Applicable components:** Navigation/dashboard cards, KPI panels, buttons, charts/data transitions, dialogs, sidebar interactions, loading/feedback states, and contextual illustrations.
- **Palette & typography:** Approved brand palette only (`#0B2E1E` Pine, `#4E7A5B` Sage, `#8FE388` Mint, `#C9A961` Gold, `#F6F5F0` Alabaster) plus derived shades, gradients, opacity variations, and shadows. Keep **Manrope** exclusively across Admin, preserve independent semantic status colours (`D-43`), WCAG 2.2 AA contrast, information density, and responsive behaviour.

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
- **Continuous caching & performance optimization:** Evaluate caching, query efficiency, resource utilization, cache invalidation, security boundaries, and measurable performance regressions in every applicable milestone (M11 is for consolidated hardening and benchmarking, not first implementation).
- **P0–P3 improvement protocol:** Resolve `P0` blockers and `P1` acceptance defects immediately; prefer resolving small/moderate, directly relevant `P2`/`P3` items in the current milestone rather than accumulating debt into M11/M12, while deferring major redesigns or unrelated work with owner approval.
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
