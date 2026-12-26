# AROVYANNT Engineering Standards

## TypeScript & Code Quality

- Strict mode enabled across all workspaces (`strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `noFallthroughCasesInSwitch`, `verbatimModuleSyntax`).
- Explicit `any` is banned (`@typescript-eslint/no-explicit-any: "error"`).
- Type-only imports enforced (`consistent-type-imports`).
- Formatting enforced via Prettier (`npm run format:check`).

## UI, Design System & Accessibility

- Target **WCAG 2.2 AA** for both public and admin apps.
- Public headings use **Philosopher**; all body/UI and the entire admin app use **Manrope**.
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

- Work incrementally on `website-setup-hero-section`; do not create a branch per section.
- Every increment runs `npm run verify` + `npm run test:e2e` as relevant before requesting owner review.
- Commit and push only when explicitly authorized by Shashank Gupta.
