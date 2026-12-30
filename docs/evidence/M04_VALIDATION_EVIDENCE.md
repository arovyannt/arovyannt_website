# M04 Validation Evidence

Date: 2026-12-29 · Branch: `milestone-04` (committed & pushed at `0eef23c`; Batch C Neon Preview DB + 7 synthetic accounts provisioned & verified)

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
- **82-criteria index:** Representative domain-grouped index in [M04_82_ACCEPTANCE_CRITERIA_RECONCILIATION.md](./M04_82_ACCEPTANCE_CRITERIA_RECONCILIATION.md) (does **not** claim exact 1-to-1 numbering with the owner's external checklist).

## Live External Integration Diagnostics (29 Dec 2026)

- **Resend root cause confirmed (Neon `development`):** Both external `gmail.com` invitation attempts (`2026-12-29T13:51:18.455Z`, `2026-12-29T14:12:28.980Z` — covering both the initial and second Gmail test recipients) **invoked `resend` directly with zero silent fallback** and failed with **`Resend HTTP 403`** (`hasExtId=false`). Effective runtime env confirmed `EMAIL_PROVIDER=resend`, `EMAIL_FROM_DOMAIN=resend.dev` (`onboarding@resend.dev`), `HAS_KEY=true`. Per Resend policy, `onboarding@resend.dev` blocks every recipient except the Resend account's exact registered email until a custom domain is verified. Safe JSON error parsing and inline invitation-failure alert banner added.
- **Google OAuth suspended-account rejection (`unable_to_create_session`) verified:** Owner suspended the Google-linked test account (`dom=gmail.com`, `status=suspended`, `verified=true`, `allow=allowed`) and attempted Google sign-in. Confirmed **specifically caused by the suspension guard**: `databaseHooks.session.create.before` in `packages/auth/src/auth.ts` returned `false` on `user.status !== 'active'`, causing Better Auth `oauth2/link-account.mjs:375` to emit `"unable to create session"` (`unable_to_create_session`). **Hardened:** Explicitly mapped `unable_to_create_session` to the uniform generic anti-enumeration message on `/sign-in` (never disclosing `suspended` or internal code), added sanitized server-side warning logging in `session.create.before`, and covered `unable_to_create_session` in Playwright E2E.
- **Google OAuth error handling corrected:** Added Better Auth `onAPIError.errorURL` (`/sign-in`), sanitized structured `onError` logging, `errorCallbackURL`, and generic anti-enumeration messages covering cancelled consent, `access_denied`, `signup_disabled`, `unable_to_create_session`, suspended/revoked, provider/callback failures, and `identity_mismatch`. Owner subsequently confirmed live cancelled-consent, unauthorised sign-in, and suspended-account rejections (see Owner-Confirmed section above).
- **Resend live receipt confirmed (owner account only):** Owner confirmed live invitation & password-reset email receipt to the exact registered Resend account email (see Owner-Confirmed section above); `onboarding@resend.dev` remains blocked for external recipients until `arovyannt.in` DNS verification is authorized. Live password-reset completion/session revocation remains pending Batch C Preview.
- **Manual RBAC & governance guides prepared:** [M04_MANUAL_ROLE_PERMISSION_MATRIX.md](./M04_MANUAL_ROLE_PERMISSION_MATRIX.md) and [M04_DIRECTOR_GOVERNANCE_WALKTHROUGH.md](./M04_DIRECTOR_GOVERNANCE_WALKTHROUGH.md).
- **Hosted Admin preview deployment (Batch C):** Documented in `docs/release/VERCEL_ADMIN_DEPLOYMENT.md`; not executed.
- **Deferred limits:** Firefox (`macOS 27.2.1`), physical iOS/Android (`E11`), manual screen-reader pass, and SC 2.2.2 exception `D-28` (footer continuous motion, review M11) — full WCAG 2.2 AA compliance is **not** claimed.

## Batch C — Neon Preview Provisioning Verified (2026-12-29, Commit `0eef23c`)

- **Target:** Project `flat-silence-47928446` (org `org-fragrant-credit-69694188`, profile `arovyannt`), branch `preview` (`br-icy-snow-bsyk0l91`), endpoint `ep-late-mode-bs4to48p` (`0.25–1 CU`).
- **Migrations & seed:** Applied `0000` + `0001` (`24` public tables, `drizzle_migrations=2`); seeded `5` roles, `23` permissions, `61` `role_permissions`, `10` governance policies, `3` `app_settings` (`environment.identity='preview'`), **`0` users / `0` allowlist / `0` invitations / `0` sessions / `0` audit events**.
- **Runtime role:** SQL-created `arovyannt_runtime_preview` (`NOINHERIT`, `NOCREATEDB`, `NOCREATEROLE`, `rolsuper=false`, `rolbypassrls=false`, `rolreplication=false`, `0` inherited memberships, `public CREATE=false`, `USAGE=true`). Works cleanly over Neon pooled endpoint (`ep-late-mode-bs4to48p-pooler...`).
- **TLS & denials verified:** Client `TLSv1.3` (`cert_authorized=true`, `psql` `verify-full` with `sslrootcert=system`); `assertDatabaseEnvironmentMatch('preview')` PASS; mismatched `'development'`/`'production'` rejected; `CREATE TABLE`, `ALTER TABLE`, `SET ROLE neondb_owner`, `UPDATE`/`DELETE`/`TRUNCATE` on `audit_events`, and `UPDATE`/`DELETE` on `environment.identity` / `security.session_policy` all **DENIED**. Ordinary runtime `INSERT` + audit append verified inside a rolled-back transaction (zero test rows left behind).
- **Credential separation & local files:** `apps/admin/.env.preview.local` and `apps/admin/.env.preview.migrate.local` (`0600`, gitignored by `.gitignore:15:.env.*`, untracked). Runtime vs owner & Preview vs Development usernames and passwords verified distinct.
- **Unchanged branches confirmed:** `development` (`24` tables, `5` roles, `23` perms, `10` policies, `10` users, `130` audit events, `marker=development`) identical before/after; `production` (`br-dry-sea-bss9knj1`, `state=ready`, `updated_at=2026-12-28T14:21:54Z`) untouched.
- **Note:** `pg_stat_ssl` inside PostgreSQL reports `ssl=false` because Neon terminates TLS at its front-end proxy; client-to-proxy `TLSv1.3` verified directly via Node `pg` socket (`cert_authorized=true`) and `psql` `verify-full`.

## Batch C — Step 6: Synthetic Preview Accounts Provisioned & Verified (2026-12-29)

Executed guarded Preview-only CLI `apps/admin/scripts/provision-synthetic-preview.ts` against Neon `preview` (`br-icy-snow-bsyk0l91`, `ep-late-mode-bs4to48p`, least-privilege pooled runtime role, `environment.identity='preview'` verified prior to mutation). Existing `provision-synthetic-dev.ts` remained untouched.

| Email                                 | Role                  | Status   | Allowlist | Effective Perms | Governance Voter | MFA Enrolled                      |
| ------------------------------------- | --------------------- | -------- | --------- | --------------: | ---------------- | --------------------------------- |
| `director-p1@test.arovyannt.invalid`  | `director`            | `active` | `allowed` |              15 | Yes              | `false` (required on 1st sign-in) |
| `director-p2@test.arovyannt.invalid`  | `director`            | `active` | `allowed` |              15 | Yes              | `false` (required on 1st sign-in) |
| `director-p3@test.arovyannt.invalid`  | `director`            | `active` | `allowed` |              15 | Yes              | `false` (required on 1st sign-in) |
| `superadmin-p@test.arovyannt.invalid` | `super_administrator` | `active` | `allowed` |              21 | No               | `false` (required on 1st sign-in) |
| `admin-p@test.arovyannt.invalid`      | `administrator`       | `active` | `allowed` |              12 | No               | `false` (required on 1st sign-in) |
| `content-p@test.arovyannt.invalid`    | `content_manager`     | `active` | `allowed` |               7 | No               | `false` (required on 1st sign-in) |
| `viewer-p@test.arovyannt.invalid`     | `viewer`              | `active` | `allowed` |               6 | No               | `false` (required on 1st sign-in) |

- **Director readiness:** `registered_directors = 3` · `eligible_directors = 3` · **`mfa_ready_directors = 0`** (mandatory TOTP enrollment not bypassed).
- **Non-director voting check:** `non_director_vote_perms = 0` (only the 3 `director` accounts hold `governance:requests:review` / `execute`).
- **Credentials & zero side effects:** 7 unique 29-char CSPRNG passwords written exclusively to gitignored `0600` file `apps/admin/.env.preview-accounts.local`. `emails_sent = 0`, `invitations = 0`, `sessions = 0`, `two_factor = 0`, `governance_mode = initial_delivery`.
- **Unchanged branches verified:** `development` (`24` tables, `5` roles, `23` perms, `10` policies, `10` users, `130` audit events, `marker=development`) and `production` (`br-dry-sea-bss9knj1`, `updated_at=2026-12-28T14:21:54Z`) untouched.

- **Resend domain verification & external delivery (`D-35`, owner-verified 2026-12-30):** Subdomain **`notify.arovyannt.in`** verified in Resend (**Tokyo** region; narrow DNS exception — website domain `arovyannt.in` remains untouched, no further DNS changes required). Separate domain-restricted, sending-only **Development** and **Preview** API keys created. The new Development key was installed in `apps/admin/.env.local` (local Admin restarted) with sender `AROVYANNT Security <security@notify.arovyannt.in>`, and the **old Resend API key has been revoked by the owner**. Invitation delivery succeeded to two initial external Gmail recipients **and** a fresh invitation to a completely new external recipient using the new key (zero personal addresses/tokens/credentials recorded); **SPF, DKIM, and DMARC passed; TLS 1.3 observed**. **Open deliverability concern:** emails were classified as spam (exact cause unconfirmed — reassess after hosted HTTPS deployment). **Pending:** hosted Preview email verification (separate Preview key exists, unverified).
- **Note on Batch C documentation checkpoint checks:** The Automated Checks table at the top records the historical `0eef23c` closure run (`13` KB docs / `235` files). Following `D-33` (`kb-hosting-and-portability`), `npm run check:kb` validates **`14` document(s), `14` unique ID(s), `0` errors** and `npm run check:secrets` inspects **`236` files, `0` findings**.

## Artifacts Captured (Latest Batch B Run)

Stored under conversation artifact directory `screenshots/m04-batch/`:

- `admin-m04-sign-in-desktop.png` (trimmed static `BrandEmblem` `296×256` from updated `Arovyannt_Glowing_Logo.png` + static Alabaster wordmark)
- `admin-m04-overview-desktop.png` (sidebar trimmed static `BrandEmblem` + static Alabaster wordmark)
- `admin-m04-access-desktop.png`, `admin-m04-governance-desktop.png`, `admin-m04-governance-mobile.png`
- `admin-m04-mfa-verify-desktop.png`, `admin-m04-critical-dialog-desktop.png`, `admin-m04-signout-dialog-mobile.png`
- `admin-m04-audit-desktop.png`, `admin-m04-notifications-desktop.png`, `admin-m04-security-desktop.png`
