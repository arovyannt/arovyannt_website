# AROVYANNT — Workspace Rules (Always-On Project Guardrails)

These rules apply across the entire `arovyannt_website` repository. Always read
`docs/spec/AROVYANNT_Antigravity_Master_Handoff_v1.2.md`, `docs/decisions/`, and
`docs/traceability/PROGRESS.md` at the start of every new milestone or conversation.

## 1. Brand, Copy & Typography (Locked)

- Company name: **AROVYANNT** (double **N**); legal name provided by owner: **AROVYANNT Pvt. Ltd.** Official domain: `https://arovyannt.in/`.
- Tagline: _"Innovating Today. Enriching Tomorrow."_
- Philosophy: _"Limitless by Nature"_ — represents intrinsic human capability, willpower, adaptability, and potential. **Never** introduce environmental, eco, or sustainability positioning.
- Positioning: Premium engineering-first IT services company (AI/automation are enabling capabilities, not the entire identity). Exclude the parent brand's wellness arm (_Arsrija Anandam_).
- Typography (locked — local TTFs via `next/font/local`, zero external font calls):
  - Public website headings (`H1–H6`): **Philosopher** (`packages/ui/fonts/philosopher/`, 4 genuine static TTFs: 400/700 normal & italic).
  - Public body, navigation, buttons, forms, labels, captions: **Manrope** (`packages/ui/fonts/manrope/Manrope-VariableFont_wght.ttf`, axis `200–800`, normal only — **no** synthetic italic).
  - Admin application (all UI & headings): **Manrope** exclusively.
  - Logo / wordmark: Supplied original artwork only (including prominent footer branding via `Arovyannt_NameOnly_transparent.png` or its optimized derivative); never recreate the wordmark in Philosopher, Manrope, SVG text, or any other typeface; never redraw the custom V–Y connection or independently recolour the artwork.
- Colour palette (locked, **existing brand colours only — NO unapproved colour derivatives**; controlled semantic-status-only exception **`D-43` / `P-M05-08`** approved exclusively for Green/Amber/Red/Blue/Grey status badges with explicit icons, text labels, and verified WCAG 2.2 AA contrast in both themes — no unrelated brand palette changes):
  - Pine `#0B2E1E`, Pine Hover `#14452F`, Sage `#4E7A5B`, Mint `#8FE388`, Gold `#C9A961`, Alabaster `#F6F5F0`, Tint `#ECEAE2`, White `#FFFFFF`, Secondary Text `#3D5247`, Muted Text `#6B7D73`, Subtle Border `rgba(11, 46, 30, 0.12)`, Gold Border `rgba(201, 169, 97, 0.45)`.
  - Preserve Master Hero V4-specific colour overrides (`#F6F7EF`, `#C9A649`, `#88E788`, `#3B7A57`) strictly scoped to Hero V4 (Decision E4).
  - Use WCAG 2.2 AA-compliant combinations of the approved palette (do not place `#C9A961` text on light surfaces or `#6B7D73` for normal text).
- No fabricated client logos, testimonials, metrics, or credentials. Do not present personal director experience as company client history.

## 2. UI, Accessibility & Hero Standards

- Target **WCAG 2.2 AA** for both public (`apps/web`) and admin (`apps/admin`) applications.
- **Never** use browser-native `alert()`, `confirm()`, or `prompt()` dialogs (enforced by ESLint `no-alert: "error"`). Use branded, accessible components from `@arovyannt/ui` (native `<dialog>` modal pattern).
- Respect `prefers-reduced-motion: reduce`, keyboard navigation, and screen-reader semantics.
- Master Hero V4 is frozen: recreated as React/TypeScript components in Milestone 03 — **never** embed via `iframe` or standalone HTML. `Spectral` replaced with `Philosopher` (Decision E1). Do not modify the original prototype HTML or supplied brand artwork.
- Temporary `Reveal all` dev-only control and A/B/C variant selectors were permanently removed in Milestone 03 (must never be reintroduced in dev or production builds).
- Temporary testing controls, debugging utilities, demonstration buttons, variant selectors, and evidence-capture mechanisms must never remain in production-facing UI.
- Any additional user-facing control or visual element requires explicit owner approval before implementation.
- Where accessibility requirements conflict with approved visual design, report the conflict and obtain owner approval before modifying the UI.
- Preserve essential accessibility safeguards and document any explicitly approved exceptions (do not claim full WCAG 2.2 AA compliance while an exception remains unresolved).

## 3. Architecture, Security & Governance

- Single monorepo (`npm` workspaces) with two independently deployable Next.js + strict TypeScript apps (`apps/web`, `apps/admin`) and shared packages (`packages/*`).
- Maintain permanent hosting independence, deployment portability, and **regional alignment** (**`D-33`**, `16-S02`–`16-S07`): preserve standard Node.js, Next.js, PostgreSQL, Drizzle, and Better Auth; prioritize geographic/network proximity between latency-sensitive backend services and primary databases while balancing data residency, availability, cost, and measured performance; keep both `apps/web` and `apps/admin` independently packageable as standard OCI-compatible Docker images with isolated provider config, standard env vars, portable health checks, configurable ports, graceful shutdown, externally managed secrets, and provider-independent integration adapters. Never introduce proprietary hosting SDKs without explicit owner approval, never weaken security/governance/isolation for hosting-plan restrictions, and do not claim universal compatibility with nonstandard runtimes (e.g. Cloudflare Workers) without separate validation. Demonstrate two-host portability with identical images before final production release (M13). Per **`D-34`**, Vercel is retained as the immediate dev hosting candidate (plan eligibility and Admin Preview protection remain unresolved, not risk-accepted), while Render evaluation is deferred (Render and Hostinger remain future candidates); zero spend, DNS changes, real director onboarding, or production creds without owner authorization.
- Use isolated `NEXT_DIST_DIR=.next-e2e` builds and dedicated Playwright ports (`3100`/`3101`) for E2E verification. Never run `rm -rf apps/*/.next` while an owner-managed `next dev` server is running.
- Never commit secrets, tokens, keys, or `.env*` files (except `.env.example`). Run `npm run check:secrets` before milestones close.
- Use structured logging with automatic PII/secret redaction (`@arovyannt/utils`). Never send sensitive customer data to Telegram.
- Enforce authorization, allowlist, TOTP, inactivity timeout, quorum rules, and protected, append-only hash-chained audit logging on the **server** (never client-only).
- Never claim database-owner tamper resistance for application-level audit logs unless independently established.
- Never allow public registration; `restriction.strict_invite_only` stays enforced until explicitly superseded by the owner.
- Configurable governance toggles (M04+) require branded confirmation with a typed phrase (e.g. `I CONFIRM`), re-authentication, and audit logging; they must never bypass core auth/authz/audit integrity.
- During initial delivery (Phase 1), **Shashank Gupta** is the sole development approval authority. Build and test director governance strictly with test accounts and test data; do not involve actual directors or activate live approval cycles without explicit owner consent.
- **Continuous caching & performance optimization (Permanent):** Every applicable milestone must evaluate caching, query efficiency, resource utilization, cache invalidation, security boundaries, and measurable performance regressions during implementation. **M11** is reserved for consolidated hardening and benchmarking — never the first implementation of performance optimization.

## 4. Dual Knowledge Management Contract (Permanent)

Every subsequent milestone must maintain **two distinct, continuously evolving knowledge streams** (review existing files before creating new ones to avoid duplication):

1. **Admin Assistant RAG Knowledge Base (`docs/knowledge-base/`):**
   - Incrementally update role-aware operational docs covering procedures, permissions, workflows, troubleshooting, security policies, configuration changes, operational limitations, feature availability, and FAQs within the same milestone.
   - Keep structured YAML front matter (`id`, `audience`, `visibility`, `requiredPermissions`, `sources`, `lastVerified`, `keywords`), clear headings, and strict alignment with implemented functionality.
   - Keep all committed docs safe for public repository exposure (zero credentials, TOTP secrets, recovery codes, real tokens, DB connection strings, PII, sensitive infrastructure details, or unapproved procedures).
   - Front-matter metadata (`visibility`, `requiredPermissions`) is **not** an access-control mechanism. Any future AI assistant must enforce server-side authorization **before** retrieval and generation, remain strictly read-only, and never mutate data, approve requests, change permissions, or execute administrative operations.
   - Run `npm run check:kb` (included in `npm run verify`) to validate metadata completeness, unique IDs, valid internal links, existing source references, and zero secret patterns.
2. **Engineering Learnings & Technical Blog Register (`docs/engineering-blogs/`):**
   - Incrementally update `docs/engineering-blogs/REGISTER.md` whenever a milestone introduces notable architectural, security, performance, reliability, or UX decisions — capturing challenges, root causes, solutions, alternatives considered, trade-offs, verified measurable outcomes, practical takeaways, and suggested diagrams/charts/infographics.
   - Strictly separate publishable engineering knowledge from confidential implementation details (zero fabricated claims, real emails, credentials, or sensitive infrastructure IDs).
   - Actual blog writing, graphic creation, and RAG assistant implementation remain deferred to their authorized milestones.

## 5. Git & Permanent Milestone Completion Protocol

- **Permanent branching strategy (`D-13`):**
  - `main` remains the owner-approved release baseline.
  - `develop` is the permanent integration and Preview branch.
  - Every subsequent milestone or feature branch must originate from the latest `develop`.
  - Before starting any new milestone or feature, explicitly confirm branch creation with the owner and provide:
    ```bash
    git switch develop
    git pull --ff-only origin develop
    git switch -c <new-branch-name>
    ```
  - All implementation PRs target `develop`. Merging into `main` requires explicit release approval.
  - Do **not** create unapproved branches per task or subsection or push directly to protected `develop`/`main`.
- Do **not** silently change scope or implement future/deferred (`F`/`N`) requirements without owner approval.
- Every code-generating milestone must conclude with:
  1. Concise implementation summary.
  2. Acceptance criteria verification.
  3. Actual test results, including failures and untested scenarios.
  4. Guardrail compliance and deviations.
  5. Outstanding blockers and decisions.
  6. Exact commands to run and test locally.
  7. Suggested conventional commit message.
  8. Exact Git staging, commit and push commands.
- Maintain persistent docs and traceability regardless of report length. **STOP** and wait for Shashank Gupta's explicit approval before committing, pushing, merging, deploying, or advancing to the next milestone.

## 6. AI-Assisted Elapsed-Time Estimation Standard

When estimating milestone, batch, or task duration, report **elapsed wall-clock ranges** broken down into four distinct components rather than legacy human-hour totals:

1. **Execution time** — direct agent implementation, refactoring, schema/migration authoring, and documentation edits.
2. **Automated verification** — format, lint, typecheck, unit/integration/E2E suites, isolated builds, and secret/KB scans.
3. **External dependencies** — third-party APIs, live database migrations/cold starts, CI/preview deployments, DNS/email propagation, or provider console steps.
4. **Owner-review buffers** — explicit human inspection, decision checkpoints, manual acceptance walkthroughs, and commit/push/merge approvals.

Always compare actual measured elapsed time against the target in milestone/batch completion reports, citing genuine technical blockers when exceeded.
