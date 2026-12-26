# AROVYANNT — Workspace Rules (Always-On Project Guardrails)

These rules apply across the entire `arovyannt_website` repository. Always read
`docs/spec/AROVYANNT_Antigravity_Master_Handoff_v1.2.md`, `docs/decisions/`, and
`docs/traceability/PROGRESS.md` at the start of every new milestone or conversation.

## 1. Brand, Copy & Typography (Locked)

- Company name: **AROVYANNT** (double **N**). Official domain: `https://arovyannt.in/`.
- Tagline: _"Innovating Today. Enriching Tomorrow."_
- Philosophy: _"Limitless by Nature"_ — represents intrinsic human capability, willpower, adaptability, and potential. **Never** introduce environmental, eco, or sustainability positioning.
- Positioning: Premium engineering-first IT services company (AI/automation are enabling capabilities, not the entire identity). Exclude the parent brand's wellness arm (_Arsrija Anandam_).
- Typography (locked):
  - Public website headings (`H1–H6`): **Philosopher** (self-hosted via `next/font/google`).
  - Public body, navigation, buttons, forms, labels, captions: **Manrope** (self-hosted).
  - Admin application (all UI & headings): **Manrope** exclusively.
  - Logo / wordmark: Supplied original artwork only; never redraw the custom V–Y connection.
- Colour palette (locked, do NOT invent unapproved colour derivatives without owner approval):
  - Pine `#0B2E1E`, Pine Hover `#14452F`, Sage `#4E7A5B`, Mint `#8FE388`, Gold `#C9A961`, Alabaster `#F6F5F0`, Tint `#ECEAE2`, White `#FFFFFF`, Secondary Text `#3D5247`, Muted Text `#6B7D73`, Subtle Border `rgba(11, 46, 30, 0.12)`, Gold Border `rgba(201, 169, 97, 0.45)`.
  - Preserve Master Hero V4-specific colour overrides pending Milestone 03 discussion (Decision E4).
  - Decision E5 (WCAG 2.2 AA contrast on light surfaces for Gold/Muted) is pending owner visual review — use WCAG-compliant combinations of the approved palette until approved.
- No fabricated client logos, testimonials, metrics, or credentials. Do not present personal director experience as company client history.

## 2. UI, Accessibility & Hero Standards

- Target **WCAG 2.2 AA** for both public (`apps/web`) and admin (`apps/admin`) applications.
- **Never** use browser-native `alert()`, `confirm()`, or `prompt()` dialogs (enforced by ESLint `no-alert: "error"`). Use branded, accessible components from `@arovyannt/ui` (native `<dialog>` modal pattern).
- Respect `prefers-reduced-motion: reduce`, keyboard navigation, and screen-reader semantics.
- Master Hero V4 is frozen: reimplement as React/TypeScript components in Milestone 03 — **never** embed via `iframe` or standalone HTML. Replace `Spectral` with `Philosopher` in the React implementation (Decision E1). Do not modify the original prototype HTML or supplied brand artwork.

## 3. Architecture, Security & Governance

- Single monorepo (`npm` workspaces) with two independently deployable Next.js + strict TypeScript apps (`apps/web`, `apps/admin`) and shared packages (`packages/*`).
- Maintain hosting independence (no lock-in to Vercel-only runtime features).
- **Never** commit secrets, tokens, keys, or `.env*` files (except `.env.example`). Run `npm run check:secrets` before milestones close.
- Use structured logging with automatic PII/secret redaction (`@arovyannt/utils`). Never send sensitive customer data to Telegram.
- Enforce authorization, allowlist, TOTP, inactivity timeout, quorum rules, and immutable audit logging on the **server** (never client-only).
- During initial delivery (Phase 1), **Shashank Gupta** is the sole development approval authority. Build and test director governance strictly with test accounts and test data; do not involve actual directors or activate live approval cycles without explicit owner consent.

## 4. Git, Milestone & Stop Discipline

- Active development branch: `website-setup-hero-section`. Do **not** create a branch per section.
- Do **not** silently change scope or implement future/deferred (`F`/`N`) requirements without owner approval.
- After every bounded milestone:
  1. Run format, lint, typecheck, unit, secret-scan, build, and relevant E2E/a11y checks.
  2. Report exact results, evidence, limitations, and pending decisions.
  3. **STOP** and wait for Shashank Gupta's explicit approval.
  4. Commit, push, merge, or deploy **only** when explicitly authorized.
