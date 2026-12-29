# Vercel Admin Console Deployment Guide (Prepared — Not Executed)

Last updated: 29 December 2026 (M04 Batch B — Batch C Handoff Prep)

> [!IMPORTANT]
> **Status:** `apps/admin` is **locally implemented and tested**, with hosted deployment **pending Batch C owner authorization**. Do **not** deploy, configure DNS, or connect production database credentials yet.
>
> **Important terminology distinction:** A Vercel project's technical **"Production" deployment target** (e.g., deploying a stable preview URL) is **not** AROVYANNT's authorized business production release. Never connect Neon `production` until Phase 3 release authorization.

## 1. Project Separation & Monorepo Settings

- **Repository:** `arovyannt/arovyannt_website` (same monorepo as `apps/web`).
- **Separate Vercel Project:** Create a dedicated project (e.g. `arovyannt-admin-preview`), completely independent of the public `apps/web` project.
- **Root Directory:** `apps/admin`.
- **Shared Source Files Outside Root Directory:** **Enabled** (required so `packages/*` workspace packages resolve during Turbopack compilation).
- **Framework Preset:** Next.js.
- **Install Command:** Default (`npm install` at monorepo workspace root; keep `@tailwindcss/postcss` and build tools accessible).
- **Build Command:** Default (`next build`, honoring `transpilePackages` in `apps/admin/next.config.ts`).
- **Stable Hosted Test URL:** Assign a stable Vercel preview domain (`https://<project>.vercel.app`) rather than ephemeral commit URLs so Google OAuth redirect URIs remain valid across deployments.
- **Custom Domain / DNS:** **Do not attach `arovyannt.in` or any custom domain during Preview / Batch C.**

## 2. Environment Isolation & Preview Variables (Batch C)

Bind **only** isolated non-production **`preview`** Neon credentials (`br-icy-snow-bsyk0l91`, endpoint `ep-late-mode-bs4to48p`) **after**:

1. SQL-creating a least-privilege **`NOINHERIT`** runtime role on `preview` via `psql` (never `neon roles create`, which grants `neon_superuser`!).
2. Applying Drizzle migrations `0000` + `0001` and `roles-and-grants.sql` using migration-only owner credentials from a local machine.
3. Seeding reference data (`5` roles, `23` permissions, `10` policies, `environment.identity = 'preview'`).

| Variable                 | Scope       | Preview Value / Notes                                                                                                       |
| ------------------------ | ----------- | --------------------------------------------------------------------------------------------------------------------------- |
| `APP_ENV`                | Server-only | `preview`                                                                                                                   |
| `EXPECTED_DB_ENV_MARKER` | Server-only | `preview` (must match DB `environment.identity` marker)                                                                     |
| `DB_DRIVER`              | Server-only | `pg` (`pglite` is strictly forbidden in `preview`/`staging`/`production`)                                                   |
| `DATABASE_URL`           | Server-only | Pooled `verify-full` URL using least-privilege SQL runtime role on `preview`. **Never** use `neondb_owner` or `production`. |
| `BETTER_AUTH_URL`        | Server-only | Exact stable HTTPS preview URL (`https://<project>.vercel.app`). Drives `Secure` cookies and auth links.                    |
| `TRUSTED_ORIGINS`        | Server-only | Comma-separated exact HTTPS origin(s) for CSRF verification.                                                                |
| `BETTER_AUTH_SECRET`     | Server-only | Independent secret (>= 32 chars; distinct from `development` and `production`).                                             |
| `AUTH_ENCRYPTION_KEY`    | Server-only | Independent 32+ char key for AES-256-GCM TOTP encryption & recovery-code hashing.                                           |
| `EMAIL_PROVIDER`         | Server-only | `resend` once live key & sender approved (`local_test` is blocked in `production`).                                         |
| `RESEND_API_KEY`         | Server-only | Sending-only API key (never committed).                                                                                     |
| `EMAIL_FROM`             | Server-only | Verified sender address, or `onboarding@resend.dev` strictly for restricted owner-inbox testing.                            |
| `GOOGLE_CLIENT_ID`       | Server-only | Company Google Cloud OAuth Web client ID.                                                                                   |
| `GOOGLE_CLIENT_SECRET`   | Server-only | Company Google Cloud OAuth Web client secret.                                                                               |

**Preview Google OAuth Callback URI (register in Google Cloud Console before Batch C live test):**

- `https://<project>.vercel.app/api/auth/callback/google`
- Authorized JavaScript origin: `https://<project>.vercel.app`

**Explicitly excluded from Vercel runtime:**

- `DATABASE_MIGRATION_URL` (migration-only; never load in Vercel runtime).
- Any `production` database URL or secret.
- Any `NEXT_PUBLIC_*` secret variable.

## 3. Security & Exposure Safeguards

- **No public registration:** `disableSignUp: true`, `disableImplicitSignUp: true`, allowlist enforced server-side, `restriction.strict_invite_only` locked.
- **No dev-only routes:** `bootstrap-initial-admin.ts`, `provision-synthetic-dev.ts`, and `remediate-mfa-dev.ts` are CLI-only scripts with zero HTTP routes.
- **No search indexing:** `X-Robots-Tag: noindex, nofollow, noarchive`, `robots.ts`, `metadata.robots`.
- **Content Security Policy:** Hosted production builds omit `'unsafe-eval'` from `script-src`; `'unsafe-inline'` remains temporarily required for Next.js hydration scripts until nonce-based CSP in M11.
- **Email tracking & webhooks:** Disable Resend open/click tracking at the domain level before sending real auth links. Confirmed inbox `delivered` / `bounced` webhooks require a hosted verified endpoint and are deferred beyond Batch B (no unauthorized public tunnels).

## 4. Vercel Hosting-Plan & Governance Limitations Requiring Owner Resolution

1. **Commercial-use eligibility:** Confirm whether Vercel Hobby permits AROVYANNT Pvt. Ltd. internal/commercial usage, or upgrade to Pro / select an alternative host before operational use.
2. **Deployment Protection:** Verify Vercel plan entitlements for password protection / Vercel Authentication on preview deployments.
3. **Public repository visibility:** `arovyannt/arovyannt_website` is currently `PUBLIC` (`isPrivate: false`). Recommend converting to private before live preview OAuth, email, or real director onboarding.
4. **Independent hosting portability:** Zero reliance on Vercel-only runtime APIs.

## 5. Ordered Batch C Deployment Runbook (Prepared — Do NOT Execute Without Owner Approval)

> [!WARNING]
> **Vercel Preview vs. Production Target Safety:** A merge to `main` in a Vercel project linked to `main` triggers that project's **technical Production build**. **Do NOT bind Neon `production` credentials, real director accounts, or `arovyannt.in` to Vercel's technical Production target during M04.** Either configure the Admin Vercel project with **only** Preview/isolated `preview` credentials (leaving `main` disconnected or bound strictly to `preview` until Phase 3 authorization), OR pause automatic production deployments in Vercel Project Settings (`Ignored Build Step` / branch control) until Phase 3.

1. **Final development acceptance & diff review:** Owner reviews local closure report, `M04_82_ACCEPTANCE_CRITERIA_RECONCILIATION.md`, and `git diff --stat`.
2. **Reviewed staging, commit & push (`milestone-04`):** Execute the approved commit and push `milestone-04` to `origin`.
3. **Provision Neon `preview` (`br-icy-snow-bsyk0l91`):** Using migration-only owner credentials locally, run Drizzle migrations `0000` + `0001`, apply `roles-and-grants.sql`, and SQL-create a least-privilege **`NOINHERIT`** runtime role (`arovyannt_runtime_preview` — never `neon roles create`).
4. **Environment marker & isolation verification:** Stamp `environment.identity = 'preview'`, seed reference data (`5`/`23`/`10`), verify runtime DDL/`audit_events` mutation denials and mismatched-marker rejection.
5. **Provision 3 fresh eligible synthetic directors on `preview`:** Create `director-p1..3@test.arovyannt.invalid`, 1 `super_administrator`, 1 `administrator`, 1 `content_manager`, and 1 `viewer` (never reactivate revoked `director-1` or use real directors).
6. **Create separate Vercel Admin project (`arovyannt-admin-preview`):** Root directory `apps/admin`, shared source files enabled, independent of `apps/web`.
7. **Configure Preview-only environment variables & unique secrets:** Set all variables in Section 2 with fresh 32+ char `BETTER_AUTH_SECRET` and `AUTH_ENCRYPTION_KEY`, `APP_ENV=preview`, `EXPECTED_DB_ENV_MARKER=preview`, and `preview` runtime `DATABASE_URL` (no `DATABASE_MIGRATION_URL`, no `production` URL).
8. **Configure Google OAuth hosted callback:** Register `https://<project>.vercel.app` (JS origin) and `https://<project>.vercel.app/api/auth/callback/google` (redirect URI) in the company Google Cloud OAuth client.
9. **Configure Resend hosted URL:** Keep `EMAIL_PROVIDER=resend` and `BETTER_AUTH_URL=https://<project>.vercel.app` so generated invite/reset links target the hosted preview; acknowledge `onboarding@resend.dev` restriction until DNS domain verification is authorized.
10. **Verify Deployment Access Protection & plan eligibility:** Confirm Vercel commercial-use eligibility and enable Vercel Authentication / Password Protection **before** sharing the preview URL — **never expose an unprotected Admin deployment**. (If Hobby cannot provide required protection or commercial eligibility, upgrade to Pro or select an alternative host such as Railway/Render/Fly/Cloudflare-compatible Docker host before deploying.)
11. **Automated hosted regression:** Run smoke checks (`/api/health`, `noindex` headers, unauth redirects, branded OAuth error redirect, CSP header omitting `'unsafe-eval'`).
12. **Consolidated owner acceptance (Batch C):** Complete the concise business-journey checklist below with synthetic accounts (incl. correct-identity Google session unlock, live password reset completion/session revocation, and 3-director routine + critical quorum + inline revision + Super Admin cancel denial).
13. **Create PR against `main`:** Confirm zero `apps/web/` regressions, clean diff, green checks, and explicit confirmation that merging `main` will **not** connect to Neon `production`.
14. **Owner review, approval & merge:** Merge PR only after Shashank Gupta's explicit sign-off.
15. **Post-merge verification & M04 closure:** Verify post-merge deployment health, confirm `apps/web` remains unaffected and `production` DB remains untouched, then formally mark M04 closed.

## 6. Batch C — Consolidated Owner Acceptance Checklist

Execute with **synthetic accounts only** on the hosted preview URL (keep actual directors excluded):

- [ ] Provision 3 active synthetic Director accounts + 1 Super Administrator + 1 Administrator + 1 Content Manager + 1 Viewer on Neon `preview` (`initial_delivery` mode initially).
- [ ] Complete password + mandatory TOTP enrollment for all 3 synthetic directors (confirm `Verifying account` read-only email shown without internal user ID).
- [ ] Confirm Viewer cannot see/call request creation, audit, or access mutation endpoints; confirm Administrator cannot open `/governance`; confirm Content Manager cannot open `/audit` or `/access`.
- [ ] Confirm Super Administrator cannot vote on director quorum requests **or** unilaterally cancel another user's request.
- [ ] Submit a **routine publication** request (quorum 1 peer) → verify self-approval blocked → approve with 1 peer → execute once → confirm second execute rejected.
- [ ] Submit a **critical deletion** request (quorum 2 peers) → confirm 1 approval stays `pending` → exercise inline **Revise request** and verify `Rev 2` invalidates prior approval & notifies peers → re-approve with both peer directors → execute with `I CONFIRM`.
- [ ] Confirm peer approval notifications reflect live request status (`pending` → `approved` → `executed`) and delivery log respects least-privilege scoping.
- [ ] Verify Google OAuth sign-in & correct-identity session-lock unlock against hosted preview callback URI and confirm mandatory TOTP gates protected routes.
- [ ] Verify live password-reset completion consumes token once, revokes previous sessions, and preserves mandatory MFA.
- [ ] Verify branded `Sign out?` dialog (`Cancel` keeps session; `Sign out` invalidates server session).
