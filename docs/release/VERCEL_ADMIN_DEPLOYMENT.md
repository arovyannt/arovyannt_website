# Vercel Admin Console Deployment Guide (Preview Deployed on `develop`)

Last updated: 31 December 2026 (M04 Closed on `develop` @ `eb5cb04`, PR #3)

> [!IMPORTANT]
> **Status:** M04 is **formally completed and owner-accepted** on protected **`develop`** (`eb5cb04`, PR #3). Both `apps/web` and `apps/admin` Preview deployments succeeded; the permanent Admin Preview URL is **`https://arovyannt-admin-git-develop-arovyannt.vercel.app`** (`BETTER_AUTH_URL`, `TRUSTED_ORIGINS`, and Google OAuth migrated to `develop`; Google sign-in/MFA/sign-out verified; deployment-specific URL rejected `HTTP 403 INVALID_ORIGIN`; Vercel Protection Bypass for Automation secret revoked and local copy removed; `13` residual synthetic sessions revoked while owner accounts and historical records remain preserved). Under **`D-34`**, **Vercel** remains the immediate development hosting candidate (subject to **unresolved** Hobby commercial-use eligibility and Admin Preview Password Protection limits — **not** risk-accepted) while **Render** and **Hostinger** remain deferred future candidates. Under **`D-32`**, Vercel is scheduled for decommissioning before final business release. Do **not** incur spend, configure DNS, onboard real directors, or connect production database credentials without explicit owner authorization.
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
- **Stable Hosted Test URL:** Permanent `develop` branch Preview URL: **`https://arovyannt-admin-git-develop-arovyannt.vercel.app`** (`BETTER_AUTH_URL`, `TRUSTED_ORIGINS`, and Google OAuth redirect URIs are pinned strictly to this stable origin so deployment-specific URLs return `HTTP 403 INVALID_ORIGIN`).
- **Custom Domain / DNS:** **Do not attach `arovyannt.in` or any custom domain during Preview / Batch C.**

## 2. Environment Isolation & Preview Variables (Batch C)

Bind **only** isolated non-production **`preview`** Neon credentials (`br-icy-snow-bsyk0l91`, endpoint `ep-late-mode-bs4to48p`) — **DB provisioning completed & verified 29 December 2026**:

1. ~~SQL-create least-privilege **`NOINHERIT`** runtime role `arovyannt_runtime_preview`~~ (**Done 29 Dec 2026** — 0 inherited memberships, `TLSv1.3` `verify-full`).
2. ~~Apply Drizzle migrations `0000` + `0001` and `roles-and-grants.sql` using migration-only owner credentials locally~~ (**Done 29 Dec 2026** — 24 tables, DDL/audit/marker denials verified).
3. ~~Seed reference data (`5` roles, `23` permissions, `61` mappings, `10` policies, `environment.identity = 'preview'`, **0 users/allowlist**)~~ (**Done 29 Dec 2026**).
4. ~~Provision **7 fresh synthetic accounts** (`director-p1..3`, `superadmin-p`, `admin-p`, `content-p`, `viewer-p`) via `apps/admin/scripts/provision-synthetic-preview.ts`~~ (**Done 29 Dec 2026** — `3` registered/eligible directors, **`0` MFA-ready**, `initial_delivery` mode preserved, `0` emails sent; unique passwords stored strictly in gitignored `0600` `apps/admin/.env.preview-accounts.local`).

| Variable                 | Scope       | Preview Value / Notes                                                                                                        |
| ------------------------ | ----------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `APP_ENV`                | Server-only | `preview`                                                                                                                    |
| `EXPECTED_DB_ENV_MARKER` | Server-only | `preview` (must match DB `environment.identity` marker)                                                                      |
| `DB_DRIVER`              | Server-only | `pg` (`pglite` is strictly forbidden in `preview`/`staging`/`production`)                                                    |
| `DATABASE_URL`           | Server-only | Pooled `verify-full` URL using least-privilege SQL runtime role on `preview`. **Never** use `neondb_owner` or `production`.  |
| `BETTER_AUTH_URL`        | Server-only | Exact stable HTTPS preview URL (`https://<project>.vercel.app`). Drives `Secure` cookies and auth links.                     |
| `TRUSTED_ORIGINS`        | Server-only | Comma-separated exact HTTPS origin(s) for CSRF verification.                                                                 |
| `BETTER_AUTH_SECRET`     | Server-only | Independent secret (>= 32 chars; distinct from `development` and `production`).                                              |
| `AUTH_ENCRYPTION_KEY`    | Server-only | Independent 32+ char key for AES-256-GCM TOTP encryption & recovery-code hashing.                                            |
| `EMAIL_PROVIDER`         | Server-only | `resend` once live key & sender approved (`local_test` is blocked in `production`).                                          |
| `RESEND_API_KEY`         | Server-only | Sending-only API key (never committed).                                                                                      |
| `EMAIL_FROM`             | Server-only | `AROVYANNT Security <security@notify.arovyannt.in>` (verified Resend subdomain `notify.arovyannt.in`, Tokyo region; `D-35`). |
| `GOOGLE_CLIENT_ID`       | Server-only | Company Google Cloud OAuth Web client ID.                                                                                    |
| `GOOGLE_CLIENT_SECRET`   | Server-only | Company Google Cloud OAuth Web client secret.                                                                                |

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

1. **Commercial-use eligibility (`D-32` caveat):** Owner confirmed zero additional hosting spend during development and decommissioning Vercel before final business release. This does **not** resolve Vercel Hobby's personal/non-commercial Terms of Service restriction — upgrade to Pro or use an alternative host before operational/commercial preview use.
2. **Deployment Protection (`D-32` caveat):** Password Protection is unavailable on Vercel Hobby (Pro add-on `$20/mo/project`; Enterprise included). Standard Vercel Authentication protects team previews on Pro. Do not expose an unprotected Admin URL.
3. **Public repository visibility (`D-32`):** `arovyannt/arovyannt_website` remains temporarily `PUBLIC` (`isPrivate: false`) during development; must be converted to **`Private`** before final business release or real director onboarding.
4. **Independent hosting portability (`D-33`, `D-34`, `16-S02`–`16-S07`):** Zero reliance on Vercel-only runtime APIs or proprietary hosting SDKs. Both `apps/web` and `apps/admin` must remain independently packageable as standard OCI-compatible Docker images (M12), with two-host portability proven before final production release (M13). Under **`D-34`**, Vercel is retained as the immediate dev candidate (with Hobby TOS & Admin protection limits still explicitly **unresolved**), and **Render** / **Hostinger** remain deferred future candidates (see `docs/knowledge-base/hosting-and-portability.md`).

## 5. Ordered Batch C Deployment Runbook (Prepared — Do NOT Execute Without Owner Approval)

> [!WARNING]
> **Vercel Preview vs. Production Target Safety:** A merge to `main` in a Vercel project linked to `main` triggers that project's **technical Production build**. **Do NOT bind Neon `production` credentials, real director accounts, or `arovyannt.in` to Vercel's technical Production target during M04.** Either configure the Admin Vercel project with **only** Preview/isolated `preview` credentials (leaving `main` disconnected or bound strictly to `preview` until Phase 3 authorization), OR pause automatic production deployments in Vercel Project Settings (`Ignored Build Step` / branch control) until Phase 3.

1. **Final development acceptance & diff review:** Owner reviews local closure report, `M04_82_ACCEPTANCE_CRITERIA_RECONCILIATION.md`, and `git diff --stat`.
2. ~~**Reviewed staging, commit & push (`milestone-04`):**~~ Merged into protected `develop` via PR #3 (`eb5cb04`). Future milestone/feature branches originate from `develop` and open PRs targeting `develop` (`D-13`).
3. ~~**Provision Neon `preview` (`br-icy-snow-bsyk0l91`):**~~ (**Done 29 Dec 2026**) — Drizzle migrations `0000` + `0001`, `roles-and-grants.sql`, and SQL-created `NOINHERIT` `arovyannt_runtime_preview` verified (`TLSv1.3` `verify-full`).
4. ~~**Environment marker & isolation verification:**~~ (**Done 29 Dec 2026**) — `environment.identity = 'preview'`, reference data (`5`/`23`/`61`/`10`), DDL/`audit_events`/marker denials verified.
5. ~~**Provision 3 fresh eligible synthetic directors + 4 role accounts on `preview`:**~~ (**Done 29 Dec 2026**) — `director-p1..3@test.arovyannt.invalid`, `superadmin-p`, `admin-p`, `content-p`, and `viewer-p` provisioned (`3` registered/eligible directors, `0` MFA-ready — mandatory TOTP enrollment enforced on first sign-in; `initial_delivery` preserved; `0` emails sent; unique passwords in gitignored `0600` `apps/admin/.env.preview-accounts.local`).
6. **Create separate Vercel Admin project (`arovyannt-admin-preview`):** Root directory `apps/admin`, shared source files enabled, independent of `apps/web`.
7. **Configure Preview-only environment variables & unique secrets:** Set all variables in Section 2 with fresh 32+ char `BETTER_AUTH_SECRET` and `AUTH_ENCRYPTION_KEY`, `APP_ENV=preview`, `EXPECTED_DB_ENV_MARKER=preview`, and `preview` runtime `DATABASE_URL` (no `DATABASE_MIGRATION_URL`, no `production` URL).
8. **Configure Google OAuth hosted callback:** Register `https://<project>.vercel.app` (JS origin) and `https://<project>.vercel.app/api/auth/callback/google` (redirect URI) in the company Google Cloud OAuth client.
9. **Configure Resend hosted URL:** Keep `EMAIL_PROVIDER=resend`, separate Preview domain-restricted sending-only API key, `EMAIL_FROM="AROVYANNT Security <security@notify.arovyannt.in>"`, and `BETTER_AUTH_URL=https://<project>.vercel.app`. Old Resend API key is revoked; hosted Preview email verification and spam/inbox-placement reassessment (post-HTTPS) remain pending (`D-35`). Website domain (`arovyannt.in`) integration remains prohibited during development.
10. **Verify Deployment Access Protection & plan eligibility:** Confirm Vercel commercial-use eligibility and enable Vercel Authentication / Password Protection **before** sharing the preview URL — **never expose an unprotected Admin deployment**. (If Hobby cannot provide required protection or commercial eligibility, upgrade to Pro or select an alternative host such as Railway/Render/Fly/Cloudflare-compatible Docker host before deploying.)
11. **Automated hosted regression:** Run smoke checks (`/api/health`, `noindex` headers, unauth redirects, branded OAuth error redirect, CSP header omitting `'unsafe-eval'`).
12. **Consolidated owner acceptance (Batch C):** Complete the concise business-journey checklist below with synthetic accounts (incl. correct-identity Google session unlock, live password reset completion/session revocation, and 3-director routine + critical quorum + inline revision + Super Admin cancel denial).
13. **Create PR against `main`:** Confirm zero `apps/web/` regressions, clean diff, green checks, and explicit confirmation that merging `main` will **not** connect to Neon `production`.
14. **Owner review, approval & merge:** Merge PR only after Shashank Gupta's explicit sign-off.
15. **Post-merge verification & M04 closure:** Verify post-merge deployment health, confirm `apps/web` remains unaffected and `production` DB remains untouched, then formally mark M04 closed.

## 6. Batch C — Consolidated Owner Acceptance Checklist

Execute with **synthetic accounts only** on the hosted preview URL (keep actual directors excluded):

- [x] Provision 3 active synthetic Director accounts + 1 Super Administrator + 1 Administrator + 1 Content Manager + 1 Viewer on Neon `preview` (`initial_delivery` mode initially). _(Completed 29 Dec 2026 on `br-icy-snow-bsyk0l91`; `3` registered/eligible directors, `0` MFA-ready, `0` emails sent.)_
- [ ] Complete password + mandatory TOTP enrollment for all 3 synthetic directors (confirm `Verifying account` read-only email shown without internal user ID).
- [ ] Confirm Viewer cannot see/call request creation, audit, or access mutation endpoints; confirm Administrator cannot open `/governance`; confirm Content Manager cannot open `/audit` or `/access`.
- [ ] Confirm Super Administrator cannot vote on director quorum requests **or** unilaterally cancel another user's request.
- [ ] Submit a **routine publication** request (quorum 1 peer) → verify self-approval blocked → approve with 1 peer → execute once → confirm second execute rejected.
- [ ] Submit a **critical deletion** request (quorum 2 peers) → confirm 1 approval stays `pending` → exercise inline **Revise request** and verify `Rev 2` invalidates prior approval & notifies peers → re-approve with both peer directors → execute with `I CONFIRM`.
- [ ] Confirm peer approval notifications reflect live request status (`pending` → `approved` → `executed`) and delivery log respects least-privilege scoping.
- [ ] Verify Google OAuth sign-in & correct-identity session-lock unlock against hosted preview callback URI and confirm mandatory TOTP gates protected routes.
- [ ] Verify live password-reset completion consumes token once, revokes previous sessions, and preserves mandatory MFA.
- [ ] Verify branded `Sign out?` dialog (`Cancel` keeps session; `Sign out` invalidates server session).
