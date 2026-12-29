# M04 Validation Evidence

Date: 2026-12-29 · Branch: `milestone-04` (baseline `ec3279c`, M04 development closure complete — ready for owner-authorized commit, push & Batch C hosted preview)

## Automated Checks Run (M04 Final Development Closure)

| Check                     | Command                                                              | Result                                                                                                                                                                                                                                      |
| ------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Format check              | `npm run format:check`                                               | **PASS** (100% Prettier compliant)                                                                                                                                                                                                          |
| ESLint                    | `npm run lint`                                                       | **PASS** (**0 errors, 0 warnings**)                                                                                                                                                                                                         |
| TypeScript                | `npm run typecheck`                                                  | **PASS** (root + `@arovyannt/web` + `@arovyannt/admin`, 0 errors)                                                                                                                                                                           |
| Unit & PGlite Integration | `npm test`                                                           | **PASS** (13 test files, **31/31 tests** in 5.92s; incl. requester-only revision, peer re-approval alerts, terminal-status guard, `super_administrator` cancel denial, Resend HTTP 403 JSON redaction, 5-role RBAC, reset, sign-out dialog) |
| Knowledge Base Validator  | `npm run check:kb`                                                   | **PASS** (13 document(s), 13 unique ID(s), 0 errors, valid links & sources, 0 secret patterns)                                                                                                                                              |
| Secret Scan (Repo)        | `npm run check:secrets`                                              | **PASS** (235 files inspected, 0 findings)                                                                                                                                                                                                  |
| Git History Secret Scan   | `git log --all -G ...`                                               | **PASS** (`GIT_HISTORY_CLEAN`)                                                                                                                                                                                                              |
| Client Bundle Secret Scan | `grep` across `apps/{admin,web}/.next-e2e/static/`                   | **PASS** (`NO_SECRETS_IN_CLIENT_BUNDLES`)                                                                                                                                                                                                   |
| Dependency Audit          | `npm audit --json`                                                   | **0 crit/high** — 4 moderate dev-only (`drizzle-kit` → `@esbuild-kit/*` → `esbuild`; zero uncontrolled RC upgrades)                                                                                                                         |
| Isolated Admin Build      | `NEXT_DIST_DIR=.next-e2e npm run build --workspace=@arovyannt/admin` | **PASS** (30 routes compiled; `/mfa/verify`, `/mfa/enroll`, `/session-locked` dynamic SSR; hosted CSP omits `'unsafe-eval'`)                                                                                                                |
| Isolated Web Build        | `NEXT_DIST_DIR=.next-e2e npm run build --workspace=@arovyannt/web`   | **PASS** (4 routes compiled; `apps/web/` untouched)                                                                                                                                                                                         |
| Playwright Chromium       | `npx playwright test --project=chromium` (`.pglite-e2e`)             | **PASS** (**13/13 tests**, 11.1s; 0 axe/hydration/console errors; `Verifying account` read-only MFA email; inline **Revise request** → `Rev 2 · Quorum 0/1`; branded OAuth error redirects)                                                 |
| Playwright WebKit         | `npx playwright test --project=webkit` (`.pglite-e2e`)               | **PASS** (**13/13 tests**, 12.4s; 0 React #418 hydration errors; 0 axe/console errors)                                                                                                                                                      |
| Playwright Firefox        | Not executed (macOS `27.2.1` upstream crash)                         | **NOT VERIFIED** — known crash (`Could not find profile folder.`, Firefox `162.0.1` `v1589`)                                                                                                                                                |

## Exposed Synthetic MFA Remediation Status (Remediated & Verified 2026-12-29)

Executed owner-authorized `apps/admin/scripts/remediate-mfa-dev.ts --emails=content@test.arovyannt.invalid,director-1@test.arovyannt.invalid` against Neon `development` (`totp_cleared=true`, `rc_cleared=10`, `sessions_cleared=0` on both). Read-only verification across all 8 synthetic accounts confirmed:

| Account                             | `user_status` | `allowlist_status` | `two_factor_enabled` | `tf_rows` | `unused_rc` | `active_sessions` |
| ----------------------------------- | ------------- | ------------------ | -------------------- | --------- | ----------- | ----------------- |
| `director-1@test.arovyannt.invalid` | `active`      | **`revoked`**      | **`false`**          | **`0`**   | **`0`**     | `0`               |
| `content@test.arovyannt.invalid`    | `active`      | **`revoked`**      | **`false`**          | **`0`**   | **`0`**     | `0`               |
| `superadmin@test.arovyannt.invalid` | `active`      | `allowed`          | `true`               | `1`       | `10`        | `2`               |
| `admin@test.arovyannt.invalid`      | `active`      | `allowed`          | `true`               | `1`       | `10`        | `0`               |
| `viewer@test.arovyannt.invalid`     | `active`      | `allowed`          | `true`               | `1`       | `10`        | `0`               |
| `content02@test.arovyannt.invalid`  | `active`      | `allowed`          | `true`               | `1`       | `10`        | `0`               |
| `director-2@test.arovyannt.invalid` | `active`      | `allowed`          | `false`              | `0`       | `0`         | `0`               |
| `director-3@test.arovyannt.invalid` | `active`      | `allowed`          | `false`              | `0`       | `0`         | `0`               |

- Two `security.mfa_compromise_remediated` (`outcome='success'`) audit records recorded.
- Revoked status preserved on both affected accounts; all 6 unaffected accounts remain unchanged.

## Owner-Confirmed Manual Validation (Batch A & Batch B — Neon `development`)

- **Branding & UI:** All **6 branding criteria** confirmed; latest trimmed glowing emblem static; `/session-locked` displays read-only email without internal user ID.
- **Password & session:** All **15 password authentication/session criteria** confirmed; previously redeemed invitations rejected.
- **Live Google OAuth:** Account selection & consent work; registered Google-linked account reaches mandatory MFA; non-allowlisted & suspended Google-linked accounts rejected; cancelled consent returns branded cancellation message; unauthorised sign-in returns branded generic rejection message; different Google identity during session unlock intentionally rejected while preserving locked session.
- **Live Resend:** Delivered invitation to exact registered Resend account email (acceptance, `Administrator` role, MFA enrolment & console access succeeded); delivered password reset email; incorrectly typed reset email received generic anti-enumeration response.
- **Not inferred / still unobserved live:** Password reset completion & old-session revocation (automated PASS, live owner check pending); correct-identity Google session-lock unlock (pending Batch C Preview); manual 3-director quorum walkthrough (prepared in [M04_DIRECTOR_GOVERNANCE_WALKTHROUGH.md](./M04_DIRECTOR_GOVERNANCE_WALKTHROUGH.md) for Batch C Preview).
- **82-criteria traceability:** Full reconciliation in [M04_82_ACCEPTANCE_CRITERIA_RECONCILIATION.md](./M04_82_ACCEPTANCE_CRITERIA_RECONCILIATION.md).

## Live External Integration Diagnostics (29 Dec 2026)

- **Resend root cause confirmed (Neon `development`):** Both external `gmail.com` invitation attempts (`2026-12-29T13:51:18.455Z`, `2026-12-29T14:12:28.980Z` — covering both the initial and second Gmail test recipients) **invoked `resend` directly with zero silent fallback** and failed with **`Resend HTTP 403`** (`hasExtId=false`). Effective runtime env confirmed `EMAIL_PROVIDER=resend`, `EMAIL_FROM_DOMAIN=resend.dev` (`onboarding@resend.dev`), `HAS_KEY=true`. Per Resend policy, `onboarding@resend.dev` blocks every recipient except the Resend account's exact registered email until a custom domain is verified. Safe JSON error parsing and inline invitation-failure alert banner added.
- **Google OAuth suspended-account rejection (`unable_to_create_session`) verified:** Owner suspended the Google-linked test account (`dom=gmail.com`, `status=suspended`, `verified=true`, `allow=allowed`) and attempted Google sign-in. Confirmed **specifically caused by the suspension guard**: `databaseHooks.session.create.before` in `packages/auth/src/auth.ts` returned `false` on `user.status !== 'active'`, causing Better Auth `oauth2/link-account.mjs:375` to emit `"unable to create session"` (`unable_to_create_session`). **Hardened:** Explicitly mapped `unable_to_create_session` to the uniform generic anti-enumeration message on `/sign-in` (never disclosing `suspended` or internal code), added sanitized server-side warning logging in `session.create.before`, and covered `unable_to_create_session` in Playwright E2E.
- **Google OAuth error handling corrected:** Added Better Auth `onAPIError.errorURL` (`/sign-in`), sanitized structured `onError` logging, `errorCallbackURL`, and generic anti-enumeration messages covering cancelled consent, `access_denied`, `signup_disabled`, `unable_to_create_session`, suspended/revoked, provider/callback failures, and `identity_mismatch`. **Awaiting owner re-test** of live cancelled consent, unregistered sign-in, and suspended-account sign-in (restart `npm run dev --workspace=@arovyannt/admin` first).
- **Resend inbox receipt pending:** Test invitation and password-reset delivery to the Resend account owner's verified email (or after verifying `arovyannt.in` in a later milestone).
- **Manual RBAC & governance guides prepared:** [M04_MANUAL_ROLE_PERMISSION_MATRIX.md](./M04_MANUAL_ROLE_PERMISSION_MATRIX.md) and [M04_DIRECTOR_GOVERNANCE_WALKTHROUGH.md](./M04_DIRECTOR_GOVERNANCE_WALKTHROUGH.md).
- **Hosted Admin preview deployment (Batch C):** Documented in `docs/release/VERCEL_ADMIN_DEPLOYMENT.md`; not executed.
- **Deferred limits:** Firefox (`macOS 27.2.1`), physical iOS/Android (`E11`), manual screen-reader pass, and SC 2.2.2 exception `D-28` (footer continuous motion, review M11) — full WCAG 2.2 AA compliance is **not** claimed.

## Artifacts Captured (Latest Batch B Run)

Stored under conversation artifact directory `screenshots/m04-batch/`:

- `admin-m04-sign-in-desktop.png` (trimmed static `BrandEmblem` `296×256` from updated `Arovyannt_Glowing_Logo.png` + static Alabaster wordmark)
- `admin-m04-overview-desktop.png` (sidebar trimmed static `BrandEmblem` + static Alabaster wordmark)
- `admin-m04-access-desktop.png`, `admin-m04-governance-desktop.png`, `admin-m04-governance-mobile.png`
- `admin-m04-mfa-verify-desktop.png`, `admin-m04-critical-dialog-desktop.png`, `admin-m04-signout-dialog-mobile.png`
- `admin-m04-audit-desktop.png`, `admin-m04-notifications-desktop.png`, `admin-m04-security-desktop.png`
