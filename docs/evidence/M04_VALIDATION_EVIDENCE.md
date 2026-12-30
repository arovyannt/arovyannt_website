# M04 Validation Evidence

Date: 2026-12-31 · Branch: `develop` (`eb5cb04`, PR #3 — **M04 formally completed & owner-accepted**; documentation finalized on `docs/m04-closure`)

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

## Batch C — Hosted Vercel Admin Preview Evidence (Owner-Verified 2026-12-30, Commit `c522bd7`)

- **Hosted Deployment:** Independent Vercel Admin project deployed on Node.js `24.x` from `milestone-04` (`c522bd7`). Stable Preview URL: `https://arovyannt-admin-git-milestone-04-arovyannt.vercel.app`. Independent Preview auth & encryption secrets configured; Neon `preview` connected.
- **Deployment Protection Verified:** All Deployments protection enabled; owner confirmed unauthenticated incognito gate on both Production and Preview URLs. Independent read-only probe confirmed `HTTP 302` → `vercel.com/sso-api` (`x-vercel-id: bom1::...`, `133–155 ms` edge TTFB).
- **Owner-Confirmed Hosted Journeys (zero personal emails/tokens/secrets recorded):**
  - Synthetic Preview `super_administrator` completed password sign-in, mandatory TOTP enrollment, and dashboard access.
  - Owner allowlisted a controlled personal Google test account (Viewer role) exclusively for Preview acceptance, issued an invitation via Super Administrator, received it through the **separate Preview Resend API key**, and confirmed the link targeted the exact hosted HTTPS Preview URL.
  - Accepted invitation, completed registration + mandatory TOTP enrollment, accessed Viewer dashboard with restricted navigation _(UI visibility only — server-side RBAC enforcement verified separately via automated tests)_, and signed out.
  - Initiated **Sign in with Google**, selected the controlled identity, redirected to mandatory TOTP verification, intentionally submitted an invalid TOTP code → received branded inline validation error (no default Better Auth page), then submitted valid TOTP → dashboard access succeeded.
- **Read-Only Preview DB Isolation Probe (2026-12-30):**
  - Endpoint `ep-late-mode-bs4to48p-pooler.c-7.ap-southeast-1.aws.neon.tech` (`aws-ap-southeast-1`, `0.25–1 CU`, `suspend_timeout_seconds: 0` = default 5m auto-suspend), `SSLMODE=verify-full`.
  - Local → Singapore connect `538 ms`; warm `SELECT 1` RTT `[78, 82, 76, 78, 77, 94] ms`.
  - `environment.identity = {"appEnv":"preview"}`; `governance.operating_mode = {"mode":"initial_delivery"}`; `security.session_policy = {"absoluteExpiryHours":12,"freshAuthWindowMinutes":5,"inactivityTimeoutMinutes":15}` (legacy JSON compatible with `D-35`).
  - Role `arovyannt_runtime_preview`: `rolsuper=false`, `rolinherit=false`, `rolcreatedb=false`, `rolcreaterole=false`, `rolbypassrls=false`, `INHERITED_MEMB=0`; `audit_events` grants **`["INSERT","SELECT"]`**.
  - Counts: `24` tables, `5` roles, `23` permissions, `10` policies, `15` audit events. Enrolled accounts preserved untouched (`super_administrator` synthetic `two_factor_enabled=true`; controlled Viewer test account `two_factor_enabled=true`; remaining 6 synthetic accounts `two_factor_enabled=false`, incl. `3` directors).
  - `production` branch (`br-dry-sea-bss9knj1`): `updated_at=2026-12-28T14:21:54Z`, `idle`, **untouched**.
- **Hosted Regression Blockers / Pending:**
  - Remaining owner-assisted hosted checks: correct-identity Google session-lock unlock (`AC-29`), live password-reset completion & old-session revocation (`AC-40`), 3-director quorum walkthrough, and hosted inbox/spam deliverability assessment (invitations continue arriving in Gmail Spam across independent recipients despite valid HTTPS links and passing SPF/DKIM/DMARC).
  - Vercel Hobby commercial-use eligibility (`D-32`/`D-34`) remains unresolved.

## Batch C — Hosted Region Alignment Benchmarks (Phase A `iad1` vs Phase B `sin1`, 2026-12-30, Commit `c522bd7`)

- **Automation access & security checks (both runs):** Vercel Protection Bypass secret loaded strictly from gitignored `0600` file `apps/admin/.env.preview-automation.local` (never logged or forwarded to external origins). Unauthenticated requests without bypass returned `HTTP 302` → `vercel.com/sso-api`; bypass without app session returned `401` on all 6 `/api/admin/*` endpoints and `307 → /sign-in` on all 6 Admin pages; `X-Robots-Tag: noindex, nofollow, noarchive`, `env=preview`, `db=ok`.
- **Execution region verified via `x-vercel-id`:** Phase A = **`bom1::iad1::`** (Washington, D.C. vs Neon `aws-ap-southeast-1` Singapore) → Phase B = **`bom1::sin1::`** (Singapore, sole Function Region redeployed on `c522bd7`). Total benchmark script wall-clock dropped **`3m 41s` → `17s`**.
- **Test account:** Synthetic `director-p1@test.arovyannt.invalid` (TOTP secret stored strictly in gitignored `0600` `apps/admin/.env.preview-mfa-test.local`; clean sign-out after each run). Owner-enrolled `superadmin-p` and controlled personal Viewer accounts remained completely untouched.

| Endpoint / Flow                              | Sample Size (`n`) | Phase A `iad1` TTFB (ms) | Phase B `sin1` TTFB (ms) | Delta (ms) | Change |
| -------------------------------------------- | ----------------: | -----------------------: | -----------------------: | ---------: | -----: |
| `GET /api/health` (run 1, first hit)         |                 1 |                    3,491 |                      951 |     −2,540 | −72.8% |
| `GET /api/health` (run 2, first hit)         |                 1 |                    2,820 |                      136 |     −2,684 | −95.2% |
| `GET /api/health` (warm median)              |                 5 |                      688 |                      130 |       −558 | −81.1% |
| `GET /sign-in` (no DB, warm median)          |                 5 |                      263 |                      135 |       −128 | −48.7% |
| `POST /api/auth/signin` (enrolled branch)    |                 1 |                    2,513 |                      324 |     −2,189 | −87.1% |
| `POST /api/auth/mfa/enroll` (10 seq inserts) |                 1 |                    6,863 |           _(not re-run)_ |          — |      — |
| `POST /api/auth/mfa/verify`                  |                 1 |                    4,138 |                      157 |     −3,981 | −96.2% |
| `GET /` Overview (first hit)                 |                 1 |                    4,909 |                      372 |     −4,537 | −92.4% |
| `GET /` Overview (warm median)               |                 5 |                    3,354 |                      171 |     −3,183 | −94.9% |
| `GET /access` (warm median)                  |                 5 |                    3,297 |                      154 |     −3,143 | −95.3% |
| `GET /governance` (warm median)              |                 5 |                    3,715 |                      162 |     −3,553 | −95.6% |
| `GET /audit` (warm median)                   |                 5 |                    3,490 |                      179 |     −3,311 | −94.9% |
| `GET /notifications` (warm median)           |                 5 |                    3,738 |                      179 |     −3,559 | −95.2% |
| `GET /security` (first hit)                  |                 1 |                    6,429 |                      204 |     −6,225 | −96.8% |
| `GET /security` (warm median)                |                 5 |                    5,069 |                      184 |     −4,885 | −96.4% |
| `GET /api/admin/overview` (first hit)        |                 1 |                    7,827 |                      243 |     −7,584 | −96.9% |
| `GET /api/admin/overview` (warm median)      |                 3 |                    4,073 |                      149 |     −3,924 | −96.3% |
| `GET /api/admin/security` (warm median)      |                 3 |                    3,949 |                      165 |     −3,784 | −95.8% |
| `GET /api/admin/governance` (warm median)    |                 3 |                    4,291 |                      155 |     −4,136 | −96.4% |
| `POST /api/auth/signout`                     |                 1 |                    3,036 |                      161 |     −2,875 | −94.7% |

- **Raw Phase B warm samples (ms):** `health` `[136, 168, 130, 124, 130]`; `sign-in` `[151, 127, 132, 137, 135]`; `overview` `[249, 171, 173, 148, 151]`; `access` `[149, 154, 183, 185, 147]`; `governance` `[170, 166, 159, 147, 162]`; `audit` `[185, 179, 149, 191, 153]`; `notifications` `[172, 179, 242, 181, 177]`; `security` `[184, 181, 161, 185, 186]`; `api/overview` `[141, 153, 149]`; `api/security` `[171, 150, 165]`; `api/governance` `[137, 187, 155]`.
- **Statistical & methodology caveats:**
  - `p95` is **not** statistically reliable at `n=3` or `n=5`; medians and raw sample arrays are reported instead.
  - First-hit timings reflect observed first requests in each run and must **not** be conflated with verified cold starts (Vercel/Neon warm state cannot be guaranteed without dedicated cold-instance isolation).
  - Phase A `POST /api/auth/signin` pre-enrollment branch (`2,687 ms`) was **not** averaged with the enrolled `/mfa/verify` branch (`2,513 ms`).
- **Remaining post-deploy measurements (not yet executed):**
  - `POST /api/auth/mfa/enroll` under `sin1` (skipped in Phase B to avoid resetting `director-p1` enrollment).
  - Neon suspended-compute wake-up latency (after 5-minute idle auto-suspend on `free_v3`).
  - **Hosted Phase C latency delta** — Phase C optimizations below are locally implemented and unit/integration-verified only; **no hosted Phase C speedup is claimed until re-measured after deployment**.

## Batch C — Phase C Targeted Application Optimizations (Local Only, Not Yet Deployed)

- **Query-count reductions (verified locally via Drizzle query logger on PGlite + source inspection):**

| Code Path                                            | Before (Queries / Round-Trips)                         | After (Queries / Round-Trips)                       | Security Semantics Preserved                                                    |
| ---------------------------------------------------- | ------------------------------------------------------ | --------------------------------------------------- | ------------------------------------------------------------------------------- |
| `evaluateAdminSession` (`touchActivity: false`)      | 8 sequential queries (8 waves)                         | **5 queries (3 waves)** — single JOIN + parallel    | Live DB read every request; zero cross-request cache; deny/lock/revoked intact  |
| `evaluateAdminSession` (`touchActivity: true`)       | 10 sequential queries (10 waves)                       | **7 queries (4 waves)** — parallel activity write   | Same immediate suspension, allowlist, lock & `D-35` tiered freshness rules      |
| `POST /api/admin/{access,governance,security}`       | 2× `evaluateAdminSession` (**20** guard queries)       | 1× `requireApiAuth` + `assertGuardAccess` (**7**)   | Exact CSRF, permission, `D-35` tier, fail-closed unclassified key + audit log   |
| `GET /security` page                                 | `requireAdminPage` + dup guard + dup policy            | Single `getAdminGuardForRequest` (`cache()`)        | Per-RSC-render memoization only; live `sessionId`, `policy`, `twoFactorEnabled` |
| Unread badge (`server-guard`, `/api/admin/overview`) | `listNotificationsForUser` (50-row + count + backfill) | `countUnreadNotificationsForUser` (**1 read-only**) | Identical orphan-exclusion filter; zero backfill writes on unrelated pages      |
| `GET /` & `GET /api/admin/overview` readiness        | Extra `checkDatabaseReadiness()` query                 | Removed (`getDb()` enforces env marker + live SQL)  | Fail-closed `environment.identity` verification preserved on `getDb()`          |
| `finalizeTotpEnrollment` & `regenerateRecoveryCodes` | 10 sequential `INSERT`s inside transaction             | **1 batched `INSERT`** inside same transaction      | 10 CSPRNG codes, HMAC hashing, atomic delete+insert, single-use replay guard    |
| `POST /api/auth/mfa/verify`                          | Re-queried `policy` & `actorRole`                      | Reuses `guard.policy` & `guard.roles[0]`            | TOTP replay prevention, failure counter, lockout & audit logging unchanged      |

- **Connection pool audit (`packages/db/src/client.ts`):** Verified clean (`globalThis.__arovyanntDbHandle`, `max: 10`, `idleTimeoutMillis: 30_000`, `connectionTimeoutMillis: 10_000`, `ssl: { rejectUnauthorized: true }`, zero provider-specific coupling per `D-33`). Left untouched.
- **UX & duplicate-submission hardening:** Added branded accessible `apps/admin/src/app/loading.tsx` skeleton (`role="status"`, `aria-live="polite"`, `motion-safe:animate-pulse`, locked palette), derived navigation pending indicator in `admin-shell.tsx` (zero `setState` in `useEffect`), and post-success navigation locks in `sign-in-form.tsx`, `mfa-verify-form.tsx`, `mfa-enroll-form.tsx`, and `session-locked-form.tsx` (controls stay permanently locked after `200` success so stalled client routing cannot resubmit a consumed single-use TOTP/recovery code or repeat sign-in/sign-out; after `10s`, a non-mutating **Continue** link appears instead). Conditional SQL guards (`AND locked_at IS NULL`, `AND status = 'active'`) added to `evaluateAdminSession` activity updates.
- **Phase C final pre-commit validation results:** `format:check` **PASS**, `lint` **PASS** (0 errors/warnings), `typecheck` **PASS** (root + `web` + `admin`), `npm test` **PASS** (`16/16` files, **`42/42` tests** in `7.94s`, incl. `auth-forms-pending.test.tsx` `6/6` and `phase-c-perf.test.ts` `3/3`), `check:kb` **PASS** (`14/14` docs, 0 errors), `check:secrets` **PASS** (`240` files, 0 findings), `git diff --check` **PASS**, isolated `build:e2e` **PASS** (`web` 4 routes / `admin` 30 routes), client-bundle secret scan **PASS** (`NO_SECRETS_IN_CLIENT_BUNDLES`), Playwright **Chromium `13/13`** (`26.9s`) and **WebKit `13/13`** (`30.8s`).
- **Remaining limitations / not verified:** Playwright Firefox (known macOS `27.2.1` upstream crash), physical iOS/Android devices (`E11`), manual screen-reader pass, SC 2.2.2 exception `D-28` (review M11 — full WCAG 2.2 AA compliance is **not** claimed), manual 3-director UI walkthrough, broader Gmail Spam inbox placement concern (open despite positive password-reset Inbox delivery), `D-13` `develop` transition, and unresolved Vercel Hobby commercial-use eligibility (`D-32`/`D-34`).

## Batch C — Phase D Hosted Preview Verification (`d42cb94`, 2026-12-30)

### Deployment, Region & Isolation Verification

- **Local Git HEAD:** `d42cb94` (`milestone-04`, pushed to `origin/milestone-04`, clean tree prior to Phase D docs). **Note:** Vercel response headers do not expose a commit SHA header (`hasCommitShaHeader: false`); deployment alignment with `d42cb94` is confirmed by owner confirmation plus live behavioral verification of Phase C changes (batched `mfa/enroll`, streaming `loading.tsx`, strict CSP).
- **Execution region verified (`x-vercel-id`):** **`bom1::sin1::`** (Singapore) on every tested endpoint.
- **Deployment Protection & bypass isolation:** Requests without bypass header returned `HTTP 302` → `vercel.com/sso-api`. Bypass secret loaded exclusively from gitignored `0600` `apps/admin/.env.preview-automation.local` and restricted by script origin check (never forwarded externally). With bypass and no app session, all 6 `/api/admin/*` routes returned strict **`401`**.
- **Security headers (`/sign-in`):** `X-Robots-Tag: noindex, nofollow, noarchive`, `Cache-Control: private, no-cache, no-store, max-age=0, must-revalidate`, `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, strict CSP **omitting `'unsafe-eval'`** (also blocked Vercel's optional `vercel.live` preview toolbar script).
- **Database isolation & preserved accounts:** `environment.identity = {"appEnv":"preview"}`, `governance.operating_mode = {"mode":"initial_delivery"}`, `checks.database = "ok"`, `ACTIVE_DIRS = 3`. Owner-enrolled `superadmin-p` (`two_factor_enabled=true`, `perm_count=21`, `vote_perms=0`, `1` session) and `<controlled-owner-test-account>` (`viewer`, `two_factor_enabled=true`, `0` sessions) remained **completely untouched**. Neon `development` (`updated_at=2026-12-30T13:41:55Z`) and `production` (`updated_at=2026-12-28T14:21:54Z`) remained **completely untouched**.

### Three-Way Performance Comparison (`iad1` Baseline vs `sin1` Baseline vs `sin1` Optimized `d42cb94`)

- **Verified Neon suspended-compute wake-up (`ep-late-mode-bs4to48p`):** Management API confirmed `current_state: "idle"` (`suspended_at: 2026-12-30T15:17:31Z`, ~63 min idle) immediately before the first probe. First `GET /api/health` woke compute in **`1,962 ms` TTFB / `1,970 ms` total** (vs warm median `136 ms` → **~`1.83 s` idle wake-up overhead** on `free_v3` `0.25–1 CU`).
- **Important `loading.tsx` streaming caveat:** Root `loading.tsx` flushes a skeleton shell early, so page `TTFB` reports the skeleton first byte while **`total`** reports full streamed HTML completion. Both `TTFB` and `total` are reported below alongside non-streaming JSON APIs for apples-to-apples comparison. `p95` is **not** reliable for `n=3`/`5`.

| Endpoint / Flow                               | `n` | `iad1` Baseline TTFB (ms) | `sin1` Baseline TTFB (ms) | `sin1` Opt `d42cb94` TTFB / Total (ms) | Opt vs `sin1` Base (Total) | Opt vs `iad1` Base |
| --------------------------------------------- | --: | ------------------------: | ------------------------: | -------------------------------------: | -------------------------: | -----------------: |
| `GET /api/health` (verified idle wake-up)     |   1 |                         — |                         — |                        `1,962 / 1,970` | _(separate wake-up probe)_ |                  — |
| `GET /api/health` (warm median)               |   5 |                       688 |                       130 |                            `136 / 136` |            `+6 ms` (+4.6%) |             −80.2% |
| `GET /sign-in` (no DB, warm median)           |   5 |                       263 |                       135 |                            `138 / 139` |            `+4 ms` (+3.0%) |             −47.1% |
| `POST /api/auth/signin` (enrolled)            |   1 |                     2,513 |                       324 |                            `316 / 317` |            `−7 ms` (−2.2%) |             −87.4% |
| `POST /api/auth/mfa/enroll` (batched fixture) |   1 |                     6,863 |            _(not re-run)_ |                            `209 / 210` |  _(combined region+batch)_ |         **−96.9%** |
| `POST /api/auth/mfa/verify`                   |   1 |                     4,138 |                       157 |                            `185 / 187` |          `+30 ms` (+19.1%) |             −95.5% |
| `GET /` Overview (warm median)                |   5 |                     3,354 |                       171 |                            `139 / 163` |            `−8 ms` (−4.7%) |             −95.1% |
| `GET /access` (warm median)                   |   5 |                     3,297 |                       154 |                            `125 / 161` |            `+7 ms` (+4.5%) |             −95.1% |
| `GET /governance` (warm median)               |   5 |                     3,715 |                       162 |                            `128 / 226` |          `+64 ms` (+39.5%) |             −93.9% |
| `GET /audit` (warm median)                    |   5 |                     3,490 |                       179 |                            `129 / 181` |            `+2 ms` (+1.1%) |             −94.8% |
| `GET /notifications` (warm median)            |   5 |                     3,738 |                       179 |                            `132 / 151` |          `−28 ms` (−15.6%) |             −96.0% |
| `GET /security` (warm median)                 |   5 |                     5,069 |                       184 |                            `141 / 157` |          `−27 ms` (−14.7%) |             −96.9% |
| `GET /api/admin/overview` (warm median)       |   3 |                     4,073 |                       149 |                            `132 / 134` |          `−15 ms` (−10.1%) |             −96.7% |
| `GET /api/admin/security` (warm median)       |   3 |                     3,949 |                       165 |                            `142 / 143` |          `−22 ms` (−13.3%) |             −96.4% |
| `GET /api/admin/governance` (warm median)     |   3 |                     4,291 |                       155 |                            `144 / 145` |           `−10 ms` (−6.5%) |             −96.6% |
| `POST /api/auth/signout`                      |   1 |                     3,036 |                       161 |                            `149 / 149` |           `−12 ms` (−7.5%) |             −95.1% |

- **Raw `d42cb94` warm TTFB arrays (ms):** `health` `[136,124,119,144,136]`; `sign-in` `[138,118,122,212,169]`; `overview` `[115,120,139,142,1457]` _(1 transient outlier)_; `access` `[141,109,138,119,125]`; `governance` `[125,128,108,152,135]`; `audit` `[132,118,129,140,127]`; `notifications` `[126,118,136,132,132]`; `security` `[144,141,140,178,108]`; `api/overview` `[132,170,125]`; `api/security` `[142,124,171]`; `api/governance` `[146,144,140]`.
- **Wall-clock script time:** `3m 41s` (`iad1`) → `17s` (`sin1` baseline) → `18.5s` (`sin1` optimized, including the `1.96s` idle wake-up hit).
- **Interpretation:** Regional alignment (`iad1` → `sin1`) drove the overwhelming latency gain (`−93.9%` to `−96.9%`). On top of `sin1`, Phase C measurably tightened non-streaming JSON APIs (`−6.5%` to `−13.3%`), `/security` (`−14.7%` total), `/notifications` (`−15.6%` total), and combined with `sin1` reduced `POST /api/auth/mfa/enroll` from `6,863 ms` → **`210 ms`** (`−96.9%`, 1 batched insert on dedicated synthetic `viewer` fixture `mfa-bench-p2@test.arovyannt.invalid`). `/governance` showed higher warm HTML total variance (`136–362 ms`), which should be interpreted cautiously at `n=5`.

### Hosted Functional & Security Regression Results (`d42cb94`)

- **All 5 roles & RBAC:** `viewer-p` (`overview 200`, `access 403`, `audit 403`, `govGet 200`, `govCreate 403`), `content-p` (`overview 200` `canReadUsers=false`, `access 403`, `audit 403`, `govGet 200`), `admin-p` (`access 200` `canManageInvites=true`/`canManageAllowlist=false`, `governance 403`, `audit 200`, `add_allowlist 403`, `deliveryLog` strictly self + invites, bogus invite token rejected `401`), `director-p1` (`access 200`, `govGet 200` `activeDirectorCount=3`, `toggle_policy 403`, `set_mode 403`, `deliveryLog` strictly self), and preserved `superadmin-p` (verified read-only in DB: `21` perms, `0` voting/exec perms, `two_factor_enabled=true`).
- **Mandatory MFA, recovery codes, revocation, `D-35` & rate limiting:** All pre-MFA `/api/admin/overview` probes returned `403`. `viewer-p` returned `routineFreshMin=40` / `criticalFreshMin=5`; regenerating recovery codes returned `10` distinct hashed codes, old code rejected (`401`), new code redeemed once (`200`), replay rejected (`401`, DB `total=10, unused=9`); `revoke_other_sessions` invalidated session 2 immediately (`401`); invalid `/api/auth/reauth` (`401`) and unauthenticated `/api/auth/reauth/google` (`401`) rejected cleanly. **Live rate limiter verified:** running benchmark + multi-account logins from one IP triggered durable PostgreSQL `signin:<ip>` (`10/15m`, `count=11` → **`429`**) across Vercel serverless instances.
- **3-director hosted governance quorum (`director-p1/2/3`, `initial_delivery` preserved):** Routine (`quorum=1`, `eligible=2`): self-approval `403`, `content-p` vote `403`, peer notified (`true`) / `viewer-p` not notified (`true`), stale hash `409`, `revise` → Rev 2 invalidated Rev 1 approval (`governance.approvals_invalidated`), stale Rev 1 hash `409`, non-requester cancel `403`, execute once `200` / repeat `409`. Critical (`quorum=2`): 1 peer stays `pending`, premature execute `409`, 2 peers `approved`, wrong confirmation phrase `400`, `I CONFIRM` execute `200`. Cancel check: requester `cancelled` (`200`).
- **Audit trail hash-chain integrity:** **`111` rows**, **`0` orphan hash links**, **`0` non-linear adjacent links** across the entire Preview `audit_events` table.
- **Hosted Chromium UI check (`/access` → `/sign-in`):** Unauthenticated navigation cleanly resolved to `/sign-in`, **`axeViolations: 0`**, Manrope exclusively, static glowing emblem (`opacity: 1`, `animationName: none`), zero app console/hydration errors (strict CSP blocked Vercel's optional `vercel.live` preview toolbar).
- **Synthetic test fixtures created on Preview (non-director `viewer` role only):** `mfa-bench-p@test.arovyannt.invalid` and `mfa-bench-p2@test.arovyannt.invalid` (used solely for the `mfa/enroll` benchmark; zero effect on the 3-director voting population; all temporary sessions signed out). Synthetic `viewer-p`, `content-p`, `admin-p`, `director-p1`, `director-p2`, and `director-p3` TOTP secrets are saved strictly in gitignored `0600` `apps/admin/.env.preview-mfa-test.local`.

### Phase D Follow-Up Fixes (Committed & Deployed in `b482ae0`)

1. **All 4 governance transactional denial-audit rollbacks — FIXED:** `submitGovernanceDecision` (`governance.self_approval_blocked`), `reviseApprovalRequest` (`governance.revise_denied_not_requester`), `cancelApprovalRequest` (`governance.cancel_denied_not_requester`), and `executeApprovedRequest` (`governance.insufficient_approvers_blocked`) in [governance.ts](../../packages/auth/src/governance.ts) now return typed sentinels without modifying governance tables, persist their `outcome='denied'` audit records on the root `db` connection outside the transaction, and throw the identical `403`/`409` `AppError`. Audited all 16 `recordAuditEvent` sites in `governance.ts` plus every `recordAuditEvent(tx` call across `packages/auth/src/` (`lifecycle-admin.ts`, `session.ts`) — zero remaining denial-audit rollback bugs exist. Verified in `governance-audit-notifications.test.ts` with strict linear `previousEventHash` chain verification across the entire table.
2. **Unauthenticated `HTTP 307` redirect semantics restored — FIXED:** Moved protected routes (`/`, `/access`, `/governance`, `/audit`, `/notifications`, `/security`) and `loading.tsx` into `apps/admin/src/app/(protected)/` behind `(protected)/layout.tsx` (using React `cache()`-memoized `getAdminGuardForRequest()`, zero extra unread-count query). All unauthenticated, locked, and pre-MFA requests now return strict **`HTTP 307`** → `/sign-in` (verified in Chromium & WebKit E2E with `maxRedirects: 0`, and subsequently verified live on hosted Preview `b482ae0`), while authenticated route transitions retain branded accessible loading feedback. _(Already-authenticated RBAC redirects such as `viewer` → `/access` run inside `page.tsx` and may stream `200` + `NEXT_REDIRECT` → `/?denied=1` with zero protected data rendered.)_
3. **Redundant `requireApiAuth` in notification email retry — FIXED:** `POST /api/admin/notifications` (`retry_email`) now reuses `assertGuardAccess(db, guard, actor, { permission: 'notifications:manage' })` instead of re-running the full session DB waterfall.
4. **Live Resend sends not repeated:** Bogus invite acceptance was verified (`401`); email deliverability findings below remain a **tracked pre-production concern** (zero DNS, email config, or infrastructure changes made).
5. **Owner-confirmed live acceptance (`AC-14`, `AC-29`, `AC-40`, 2026-12-30):**
   - **`AC-14`:** Owner confirmed prior manual experience of the **15-minute inactivity timeout** (`PASS`, owner-accepted).
   - **`AC-29`:** Owner explicitly confirmed successful **same-identity Google session-lock unlock** clearing into mandatory MFA on hosted Preview (`PASS`, zero personal emails/tokens/screenshots recorded).
   - **`AC-40`:** Owner explicitly confirmed successful **live password reset completion with old-session revocation** (`PASS`, zero reset tokens/personal emails/screenshots recorded).
   - **Positive email delivery observation:** The live **password reset email landed directly in Gmail Inbox** (verified positive delivery observation — **does NOT resolve** the broader open spam-placement concern observed on earlier invitation emails across independent recipients).
6. **Local validation after follow-up fixes (`b482ae0`):** `format:check` **PASS**, `lint` **PASS** (`0` errors/warnings), `typecheck` **PASS** (root + `web` + `admin`), `npm test` **PASS** (`16/16` files, **`42/42` tests** in `7.99s`), `check:kb` **PASS** (`14/14` docs, `0` errors), `check:secrets` **PASS** (`248` files, `0` findings), `git diff --check` **PASS**, isolated `build:e2e` **PASS** (`web` `4` / `admin` `30` routes), client-bundle scan **PASS**, Playwright **Chromium `13/13`** (`27.3s`) and **WebKit `13/13`** (`30.9s`).

## Batch C — Final Delegated Browser-Based 3-Director Governance Acceptance (`b482ae0`, 2026-12-30)

> **Acceptance attribution:** This hosted walkthrough was executed via **owner-authorized delegated Playwright browser automation** across six isolated Chromium contexts against live Preview UI — distinct from **direct owner-performed manual acceptance** (`AC-01`–`AC-06`, `AC-07`–`AC-11`, `AC-14`, `AC-22`–`AC-29`, `AC-33`–`AC-36`, `AC-40`, `AC-41`).

### Hosted Deployment, Isolation & Redirect Verification (`b482ae0`)

- **Git HEAD:** `b482ae0` (`milestone-04`, pushed to `origin/milestone-04`, clean tree before doc updates). Vercel response headers omit a commit SHA (`hasCommitShaHeader: false`); deployment alignment is confirmed by owner confirmation plus live verification of restored strict `HTTP 307` redirects and persisted governance denial-audit rows.
- **Protection & Region:** Requests without bypass header returned `HTTP 302` → `vercel.com/sso-api`. `GET /api/health` with origin-checked bypass returned `HTTP 200`, **`region: "sin1"`**, `robots: "noindex, nofollow, noarchive"`, `env: "preview"`, `db: "ok"`.
- **Strict unauthenticated redirects & API gates:** All **6** protected HTML pages (`/`, `/access`, `/governance`, `/audit`, `/notifications`, `/security`) returned strict **`HTTP 307` → `/sign-in`**; all **6** `/api/admin/*` endpoints returned strict **`401`**.
- **Rate limiter respected:** Run 1 executed `6` sign-ins; Run 2 waited naturally for the durable PostgreSQL `signin:<ip>` (`10/15m`) window expiry (`17:21:16.472Z`) before running (`6` sign-ins + `1` sign-out follow-up = `7/10`). Zero rate-limit resets or bypasses performed.

### Delegated 3-Director Governance UI Walkthrough Results

Executed via [M04_DIRECTOR_GOVERNANCE_WALKTHROUGH.md](./M04_DIRECTOR_GOVERNANCE_WALKTHROUGH.md) across `director-p1` (Dir A), `director-p2` (Dir B), `director-p3` (Dir C), `content-p`, `viewer-p`, and `admin-p`:

| Flow Verified (Live Preview UI + Targeted Negative API Checks)                     | Result     | Observed Evidence                                                                                                                     |
| ---------------------------------------------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| All 6 UI sign-ins (`/sign-in` → `/mfa/verify` → `/`)                               | **PASS**   | Read-only `Verifying account` email confirmed, `User ID:` hidden across all 6 contexts                                                |
| Director policy-control scoping (`initial_delivery`, `3` active directors)         | **PASS**   | `Enable formal mode`, `Disable policy…`, and `Configure quorum…` strictly absent for `director-p1`                                    |
| Routine publication (`quorum=1`, `eligible=2`, `denom=2`) created via UI           | **PASS**   | Status `Pending review`; `Approve`/`Request changes`/`Reject`/`Execute approved request` hidden from requester; self-vote API `403`   |
| Peer notifications in `/notifications` UI; Viewer excluded                         | **PASS**   | Routine alert visible for `director-p2` and `director-p3`; absent for `viewer-p`                                                      |
| Non-requester revise & cancel hidden in UI + server `403`                          | **PASS**   | Hidden from `director-p2`; direct API `revise` → `403` and `cancel_request` → `403`                                                   |
| Rev 1 approval → requester inline **Revise request** → stale-approval invalidation | **PASS**   | `Rev 2 · Quorum 0/1`, `Pending review`, SHA-256 changed (`0855dbcf…` → `a679e164…`), Dir C received `Revision 2 requires re-approval` |
| Rev 2 re-approval, single UI execution & repeat-execution guard                    | **PASS**   | `Completed (executed)` once via UI; repeat API `execute` → **`409`**                                                                  |
| Critical dual approval (`quorum=2`) + branded `I CONFIRM` `<dialog>`               | **PASS**   | 1/2 stayed `Pending review` (no Execute button); 2/2 `Approved`; `Execute request` disabled until reason + `I CONFIRM`; executed      |
| `Request changes` & `Reject` flows via UI                                          | **PASS**   | `director-p2` → `Changes requested`; `director-p3` → `Rejected` (vote buttons removed)                                                |
| Requester cancellation via UI                                                      | **PASS**   | `director-p1` cancelled request → `Cancelled`                                                                                         |
| Authenticated RBAC redirects (`/?denied=1`) & `retry_email` auth (`403`)           | **PASS**   | `viewer-p` `/access`, `content-p` `/access` & `/audit`, `admin-p` `/governance` → `/?denied=1`; `retry_email` `403` (Viewer & Admin)  |
| `/audit` UI visibility (unfiltered + `Category=Governance` / `Outcome=Denied`)     | **PASS**   | Unfiltered showed `165` rows at capture; filtered view rendered all **3** live denial records cleanly                                 |
| Branded `Sign out?` `<dialog>` (`Cancel` + `Sign out`)                             | **PASS**   | `Cancel` preserved `/` session; `Sign out` (`exact: true`) invalidated session → `/sign-in` _(see run note below)_                    |
| Browser console / hydration cleanliness                                            | **PASS**   | **`0`** app/hydration errors (strict CSP blocked Vercel's optional `vercel.live` preview toolbar script)                              |
| Insufficient approvers (`governance.insufficient_approvers_blocked`)               | **PGlite** | Verified in local PGlite integration suite (`governance-audit-notifications.test.ts`); live Preview directors were **not** suspended  |

- **Run execution note:** Run 1 hit a script bug (`page.request` bypassing `context.route` headers, fixed with explicit origin-checked `x-vercel-protection-bypass`). Run 2 passed all governance, RBAC, notification, and `/audit` UI steps plus all 7 screenshots, stopping at step 12 on a Playwright strict-mode locator (`getByRole('button', { name: 'Sign out' })` matched `Close sign out dialog` alongside `Sign out`). Completed via a 1-sign-in follow-up script (`exact: true`, `7/10` rate-limit window budget).

### Final Read-Only DB, Denial-Audit & Isolation Check (`b482ae0`)

- **Persisted denial audits for this run's routine request (`entity_id` matched):** `governance.self_approval_blocked = 1`, `governance.revise_denied_not_requester = 1`, `governance.cancel_denied_not_requester = 1` (all `outcome='denied'`, zero unauthorized mutations).
- **Cumulative Preview audit totals:** **`168` rows**, **`0` orphan hash links**, **`0` non-linear adjacent links** (`approvals_invalidated=2`, `decision_approve=8`, `decision_request_changes=1`, `decision_reject=1`, `request_executed=4`, `request_cancelled=3`).
- **Email side-effect transparency:** **`0` Resend attempts to real/owner accounts** during this run and **`0` retry attempts** (`attempt_number > 1`). Historical controlled-owner attempts remain `3` (latest `2026-12-30 16:53:51+00`, prior to `b482ae0` acceptance). Normal governance request/revision creation automatically recorded `20` `in_app` and `20` `resend` outbox attempts addressed exclusively to synthetic `@test.arovyannt.invalid` accounts because Preview runs `EMAIL_PROVIDER=resend`.
- **Preserved accounts & branches:** `environment.identity={"appEnv":"preview"}`, `governance.operating_mode={"mode":"initial_delivery"}`, `security.session_policy` legacy JSON compatible with `D-35`, `active_directors=3`; interrupted `M04 Final UI Routine 1798650397080` cancelled. Owner-enrolled `owner_controlled_viewer` (`active`, `two_factor_enabled=true`, `1` session) and synthetic `super_administrator` (`active`, `two_factor_enabled=true`, `1` session) untouched. Neon `development` (`updated_at=2026-12-30T13:41:55Z`) and `production` (`updated_at=2026-12-28T14:21:54Z`) untouched.
- **Minor cosmetic observations (deferred, zero code edits):** Governance notification body displays raw `routine_publication` enum string; `format.ts` renders generic title-cased labels (`Governance Revise Denied Not Requester`, `Governance Cancel Denied Not Requester`). Both are cosmetic polish candidates for a later milestone.

### Final Acceptance Screenshots (Visually Inspected, Outside Repository)

Stored under conversation artifact directory `screenshots/m04-final-acceptance/` (all 7 inspected via `read_file`; zero secrets, personal emails, tokens, or User IDs):

- `m04-final-gov-dir-a-pending.png` (requester card, hidden self-vote buttons, `3 active allowlisted director(s)`, policy controls)
- `m04-final-notifications-dir-b.png` (peer notification inbox + Delivery History showing synthetic `@test.arovyannt.invalid` entries)
- `m04-final-gov-dir-a-revised.png` (`Rev 2 · Quorum 0/1`, changed SHA-256)
- `m04-final-gov-critical-dialog.png` (branded `Execute Critical Approved Request` `<dialog>` with `I CONFIRM`)
- `m04-final-gov-executed.png` (both routine Rev 2 and critical Rev 1 `Completed (executed)`)
- `m04-final-audit-governance.png` (unfiltered `/audit` showing `165` records at capture)
- `m04-final-audit-governance-denied.png` (filtered `Governance` + `Denied` displaying all 3 live-persisted denial records)

_Capture note:_ `revised`, `critical-dialog`, and `executed` show the sticky sidebar/topbar mid-frame in Playwright's stitched `fullPage: true` capture after scrolling down — a capture-stitching artifact, not an application defect.

## Formal M04 Closure & Post-Merge Verification (`develop` @ `eb5cb04`, 2026-12-30/31)

- **Branch integration & PR merge:** `milestone-04` (`ef9d116`) merged cleanly into protected **`develop`** via **PR #3 (`eb5cb04`)**. Documentation closure branch `docs/m04-closure` created from `develop` (`eb5cb04`).
- **Owner-confirmed post-merge Preview evidence:**
  - Both public website (`apps/web`) and Admin Console (`apps/admin`) Preview deployments succeeded.
  - Permanent Admin Preview URL: **`https://arovyannt-admin-git-develop-arovyannt.vercel.app`**.
  - `BETTER_AUTH_URL`, `TRUSTED_ORIGINS`, and Google Cloud OAuth authorized origin/callback migrated to the permanent `develop` Preview URL.
  - **Google sign-in, mandatory MFA, and sign-out** verified successfully on the stable `develop` Preview URL.
  - **Deployment-specific origin rejection verified:** Accessing an ephemeral deployment-specific Vercel URL was correctly rejected with **`HTTP 403 INVALID_ORIGIN`** while the stable `develop` branch URL works cleanly (intentional fail-closed CSRF/origin safeguard — no wildcard `*.vercel.app` allowed).
- **Cleanup & revocation completed:**
  - Vercel Protection Bypass for Automation secret **revoked** in Vercel Dashboard; local copy (`apps/admin/.env.preview-automation.local`) verified removed (`BYPASS_LOCAL_REMOVED`).
  - All **`13` residual automated synthetic sessions** revoked inside a guarded `environment.identity === 'preview'` transaction (`director-p1`: 3, `director-p2`: 2, `director-p3`: 2, `admin-p`: 2, `content-p`: 2, `viewer-p`: 2, `mfa-bench-p`/`p2`: 0 → all `0` active sessions). Synthetic accounts retained `active` + `two_factor_enabled=true` for future milestone testing.
  - Owner-enrolled accounts (`owner_controlled_viewer`: `1` session; `superadmin-p`: `1` session), **`8` `approval_requests`**, **`168` `audit_events`**, **`13` `rate_limit_buckets`**, Neon `development` (`updated_at: 2026-12-30T13:41:55Z`), and Neon `production` (`updated_at: 2026-12-28T14:21:54Z`) remain preserved/untouched.
  - _Direct DB cleanup note:_ Because the 13 synthetic sessions were deleted via guarded SQL outside the Admin UI, no extra `session.revoked` audit row was appended (`audit_events` remained intact at `168`).
- **Remaining limitations / deferred items preserved (unchanged):** Gmail Spam placement (open despite positive password-reset Inbox delivery), director MFA-loss & deadlock recovery policies, optional exceptional administrative cancellation policy, optional live `security.session_policy` JSON update, `P-DEPS` `drizzle-kit` moderate dev-only advisories (pending owner review), `D-32`/`D-34` Vercel Hobby commercial-use TOS & Admin Preview protection limits, public GitHub repo `Private` conversion pre-launch, `D-28` WCAG 2.2 SC 2.2.2 exception (M11 — full WCAG 2.2 AA **not** claimed), Playwright Firefox macOS `27.2.1` crash, `E11` real devices, and manual screen-reader pass.

### Gmail Spam Deliverability Investigation (`notify.arovyannt.in` — Read-Only, Zero DNS/Email Changes)

- **Verified facts (live DNS + repository inspection + owner evidence):**
  - `_dmarc.notify.arovyannt.in` is unset; mail inherits organizational root `_dmarc.arovyannt.in`: **`v=DMARC1; p=quarantine; adkim=r; aspf=r; rua=mailto:dmarc_rua@onsecureserver.net;`** (GoDaddy default strict `quarantine` policy; aggregate reports sent to GoDaddy rather than an AROVYANNT mailbox).
  - `send.notify.arovyannt.in` resolves to `send.forge.rmta.net` with SPF `v=spf1 include:_spf.forge.rmta.net ~all` and MX `10 feedback.forge.rmta.net.`. `resend._domainkey.notify.arovyannt.in` publishes a valid `1024-bit` DKIM key.
  - `arovyannt.in` root uses Google Workspace (`MX: 1 smtp.google.com.`) with SPF `include:dc-bdaca08905._spfm.arovyannt.in ~all`.
  - `notify.arovyannt.in` itself has **no `MX` record**, no custom tracking CNAMEs, and [email.ts](../../packages/auth/src/email.ts) omits a `Reply-To` header (replies to `security@notify.arovyannt.in` cannot be delivered).
  - [email-templates.ts](../../packages/auth/src/email-templates.ts) sends both plain-text and clean HTML with the full tokenized acceptance/reset URL rendered twice in HTML (button + pasted fallback).
  - Owner confirmed spam placement across independent Gmail recipients on **both** `localhost` and `*.vercel.app` HTTPS links despite SPF, DKIM, and DMARC passing under TLS 1.3.
- **Contributing hypotheses (unconfirmed until Gmail `"Show original"` / Postmaster Tools data is reviewed):**
  1. **Brand-new cold subdomain reputation** (`notify.arovyannt.in` has minimal volume/engagement history on shared Resend sending IPs).
  2. **Sender-to-link domain mismatch:** `From:` is `security@notify.arovyannt.in` while links target `*.vercel.app` / `localhost` rather than `*.arovyannt.in` — a strong phishing heuristic when paired with `"AROVYANNT Security"` wording and long token query strings.
  3. **No `Reply-To` / unroutable `From` domain** (`notify.arovyannt.in` lacks `MX`) and lack of monitored DMARC aggregate reporting (`rua=` goes to GoDaddy).
  4. **Strict inherited `p=quarantine`** does not block aligned passing mail on its own, though it amplifies any transient alignment edge case.
- **Recommended next steps requiring owner approval (NOT executed):**
  1. Inspect Gmail **"Show original"** headers (exact `Authentication-Results`, `ARC-*`, `Return-Path`, and `d=`/`s=` alignment) on one existing spam-placed email without sending new mail.
  2. Register `notify.arovyannt.in` (and `arovyannt.in`) in **Google Postmaster Tools** to monitor reputation and compliance once real volume grows.
  3. Reassess inbox placement once production/staging uses `*.arovyannt.in` HTTPS links (not `localhost` or `*.vercel.app`) — keep open/click tracking **disabled** per Resend link-integrity guidance unless a custom tracking domain is later approved.
  4. Optionally authorize adding `Reply-To` pointing to a monitored AROVYANNT mailbox (e.g. `contact@arovyannt.in`) and updating DMARC `rua=` to an AROVYANNT-controlled reporting address during the authorized DNS/production phase.

- **Note on Batch C documentation checkpoint checks:** The Automated Checks table at the top records the historical `0eef23c` closure run (`13` KB docs / `235` files). Following `D-33` (`kb-hosting-and-portability`) and `D-35` (`reauth-policy-d35.test.ts`), `npm run check:kb` validates **`14` document(s), `14` unique ID(s), `0` errors** and `npm run check:secrets` inspects **`237` files, `0` findings**.

## Artifacts Captured (Latest Batch B Run)

Stored under conversation artifact directory `screenshots/m04-batch/`:

- `admin-m04-sign-in-desktop.png` (trimmed static `BrandEmblem` `296×256` from updated `Arovyannt_Glowing_Logo.png` + static Alabaster wordmark)
- `admin-m04-overview-desktop.png` (sidebar trimmed static `BrandEmblem` + static Alabaster wordmark)
- `admin-m04-access-desktop.png`, `admin-m04-governance-desktop.png`, `admin-m04-governance-mobile.png`
- `admin-m04-mfa-verify-desktop.png`, `admin-m04-critical-dialog-desktop.png`, `admin-m04-signout-dialog-mobile.png`
- `admin-m04-audit-desktop.png`, `admin-m04-notifications-desktop.png`, `admin-m04-security-desktop.png`
