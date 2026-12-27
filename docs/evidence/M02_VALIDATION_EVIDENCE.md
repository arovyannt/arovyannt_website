# Milestone 02 — Validation Evidence

Date: 25 December 2026 · Branch: `website-setup-hero-section` (uncommitted) · Node: `v24.21.0` · npm: `12.1.0`

## Automated Validation Results

| Check                          | Command                 | Result                                                                                         |
| ------------------------------ | ----------------------- | ---------------------------------------------------------------------------------------------- |
| Format                         | `npm run format:check`  | **PASS** — all matched files Prettier-clean                                                    |
| Lint                           | `npm run lint`          | **PASS** — 0 errors, 0 warnings (`no-alert: "error"`, no `any`)                                |
| Typecheck                      | `npm run typecheck`     | **PASS** — root, `apps/web`, `apps/admin` clean (`strict` + `noUncheckedIndexedAccess`)        |
| Unit & Component Tests         | `npm test`              | **PASS** — 4/4 files, 12/12 tests (449ms)                                                      |
| Secret Scan                    | `npm run check:secrets` | **PASS** — 78 files inspected, 0 findings                                                      |
| Security Audit                 | `npm audit --json`      | **PASS** — 0 vulnerabilities (`info/low/moderate/high/critical: 0`)                            |
| Production Builds              | `npm run build`         | **PASS** — `apps/web` (1.16s) & `apps/admin` (0.92s) on Next.js 16.5.3 Turbopack               |
| E2E & WCAG 2.2 AA (`axe-core`) | `npm run test:e2e`      | **PASS** — 6/6 tests (3.1s) on Chromium 161.0.8219.4, 0 axe violations (resting & dialog open) |

## Known Non-Blocking Warnings / Environment Notes

- `eslint@9.39.5` shows npm deprecation notice; pinned intentionally because `eslint-config-next@16.5.3` bundles plugins declaring `eslint <= 9`.
- `fsevents@2.3.3` optional install script blocked by npm `allowScripts` policy; builds and tests unaffected.
- `next build` requires outbound network for `next/font/google` self-hosting and loopback TCP for Turbopack PostCSS loader workers (verified outside sandbox).
- `playwright.config.ts` passes `-p 3000`/`-p 3001` in addition to the app `start` scripts; harmless duplicate flag to tidy in a future maintenance edit.
- Playwright Chromium only was tested in M02; real iOS Safari and mid-range Android Chrome testing is required in Milestone 03 (Hero V4).
