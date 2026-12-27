# Milestone 03 — Validation Evidence

Date: 27 December 2026 · Branch: `website-setup-hero-section` (uncommitted, base `e4b1d24`) · Node: `v24.21.0` · npm: `12.1.0`

## Automated Validation Results

| Check                                           | Command                                                               | Result                                                                                                                               |
| ----------------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Format                                          | `npm run format:check`                                                | **PASS** — all matched files Prettier-clean                                                                                          |
| Lint                                            | `npm run lint`                                                        | **PASS** — 0 errors, 0 warnings                                                                                                      |
| Typecheck                                       | `npm run typecheck`                                                   | **PASS** — root, `apps/web`, `apps/admin` clean                                                                                      |
| Unit & Component Tests                          | `npm test`                                                            | **PASS** — 5/5 files, 17/17 tests (628ms)                                                                                            |
| Secret Scan                                     | `npm run check:secrets`                                               | **PASS** — 101+ files inspected, 0 findings                                                                                          |
| Production Builds (`next/font/local`)           | `npm run build`                                                       | **PASS** — `apps/web` (0.90–0.99s), `apps/admin` (0.78–0.79s), zero Google Fonts requests                                            |
| Prod Absence of Dev `Reveal all`                | `grep` on `.next/static/` & `index.html` + Playwright                 | **PASS** — completely absent from prod bundles, HTML, and DOM                                                                        |
| Dev `Reveal all` Toggle                         | Standalone `next dev` on `http://localhost:3010`                      | **PASS** — `"Reveal all"` → click → `data-revealed="true"` → `"Return to resting state"`                                             |
| Playwright E2E + `axe-core` (Chromium + WebKit) | `npx playwright test --project=chromium --project=webkit --workers=2` | **PASS** — 23 passed, 1 skipped (Chromium-only perf test on WebKit), 0 failed                                                        |
| Playwright Firefox (`162.0.1` / `v1589`)        | `npx playwright test --project=firefox`                               | **FAILED (env/binary)** — exits `Could not find profile folder.` on macOS `27.2.1` even standalone with a pre-created `-profile` dir |

## Lab Telemetry (Localhost Loopback — Not Production Field p75)

- `desktop-1440`: `CLS = 0`, `LCP = 108ms`, `totalTransferBytes = 848,163 B` _(target p75: LCP ≤ 2.5s, INP ≤ 200ms, CLS ≤ 0.1)_
- `phone-390`: `CLS = 0`, `LCP = 44ms`, `totalTransferBytes = 558,371 B`
- Note: Measured on an unthrottled local loopback server with cached assets — real-user field p75 data and throttled 4G/CPU testing remain future release checks.

## Untested / Pending Scenarios

- **Firefox:** Blocked by Playwright Firefox `162.0.1` Nightly launch crash (`Could not find profile folder.`) on macOS `27.2.1`. Needs verification on an updated Playwright Firefox build or native Firefox.
- **Physical iOS Safari & Mid-Range Android Chrome:** Not tested (no physical device attached). Desktop WebKit emulation does **not** substitute for real iOS hardware validation of the earlier iPhone animation issue (`E11`).
- **Screen Readers (VoiceOver, NVDA, TalkBack):** Automated `axe-core` passed with 0 WCAG 2.2 AA violations; live screen-reader testing remains manual follow-up.
- **Remaining Watermarks (`E2`):** `Arovyannt_Logo_Symbol_transparent.png` (subtle corner sparkle) and `trio_final.png` (clearly visible sparkle above _"Human-Centred Technology"_ in dark reveal screenshot) remain pending owner replacement.

## M03 Visual Refinements Check (27 Dec 2026)

- **Footer Wordmark Contrast (measured via Chromium Canvas `getImageData` on `arovyannt-wordmark.webp`, `81,910` opaque px):**
  - Average opaque RGB: `rgb(1, 64, 15)` (min `rgb(0, 34, 0)`, max `rgb(25, 88, 41)`).
  - Direct on Pine `#0B2E1E`: **`1.22:1`** avg (`1.16:1` min) — inadequate.
  - Untouched inside Alabaster `#F6F5F0` plaque: **`11.05:1`** avg (`10.01:1` on Tint, `12.06:1` on White).
- **Reveal Variant Frame Timing (`1440×900`, 45 rAF samples each, live dev server):**
  - Variant A (original): `avg 16.36ms`, `p95 16.7ms`, `~61.1 fps`, `glowState: none`.
  - Variant B (refined staggered tiles + radial fade): `avg 16.36ms`, `p95 16.7ms`, `~61.1 fps`, `glowState: none`.
  - Variant C (Variant B + 14s CSS ambient glow): `avg 16.38ms`, `p95 16.7ms`, `~61.1 fps`, `glowState: running`.
  - Reduced-motion check: `glowDisplayReduced: "none"` (completely disabled).
- **Header Scroll Transition:** Verified `data-scrolled="true"` at `scrollY=260`.
- **Note:** Production `npm run build` + Playwright production run was **not** re-executed during this refinement pass to avoid overwriting `.next/` while the owner's `next dev` server (`PID 99660`) was running on `http://localhost:3000`. Re-run after stopping `next dev` and finalizing Variant A/B/C and footer choice.

## M03 Final Acceptance Corrections Check (27 Dec 2026)

- **Temporary Controls Removed:** Deleted `reveal-all-dev-control.tsx`; `grep` confirmed `0` references to `RevealAllDevControl`, `Reveal all`, `data-dev-only-reveal-control`, or `data-dev-variant-btn` in `apps/web/src/`; Playwright confirmed `0` matching DOM elements.
- **Variant C Permanent Default:** Active with `glowStateRevealed: "running"`, `avgFrameMs: 16.55ms` (`~60.4 fps`), zero regression.
- **Header Threshold Matrix (`1440×900`, `heroHeight=630px`, `footerHeight=627px`, `docHeight=1257px`):**
  - `0%` (`0px`), `25%` (`157px`), `49%` (`308px`), `50%` (`315px`): `data-header-visible="false"`, `inert`, `opacity: 0`, `visibility: hidden`, `pointer-events: none`.
  - `51%` (`321px`, naturally reachable), `75%` (`472px`, test spacer): `data-header-visible="true"`, not `inert`, `opacity: 1`, `visibility: visible`, `pointer-events: auto`.
  - Reverse `50%` (`315px`), `0%` (`0px`): hidden again.
  - Tablet (`768×1024`, hero `717px`): `0%` hidden, `52%` visible, reverse `50%` hidden.
  - Mobile (`390×844`, hero `502px`): `0%` hidden, `52%` visible, reverse `50%` hidden.
- **Footer Wordmark Derivative:** `arovyannt-wordmark-alabaster.webp` (`1440×180`, lossless ARGB `35,482 B`, `164,756` transparent px, `sampleRgb: [246, 245, 239]`).
- **Accessibility (`axe-core` WCAG 2.2 AA):** `0` violations desktop, `0` violations mobile.
- **Static & Unit Checks:** `format:check`, `lint` (`0` errors / `0` warnings), `typecheck`, `test` (`5/5` files, `17/17` tests), `check:secrets` (`103` files, `0` findings): **PASS**.

## M03 Final Implementation, Validation & Closure (27 Dec 2026)

### Root-Cause Findings & Resolutions

1. **`/images/hero/directors-trio.webp` LCP Warning (5A):** Before fix, hidden `1920×1080` trio `<img>` inside `.reveal` was rendered at rest and recorded as the desktop LCP element (`288,548` px² at `116ms`, beating resting tagline `52,419` px²). Fixed without `priority`/`preload` by unmounting `<Image>` from SSR/initial paint, hiding `.reveal` with `visibility: hidden` when closed, and warming `/images/hero/directors-trio.webp` only on desktop/tablet via `requestIdleCallback` (`timeout: 1800`, fallback `setTimeout(..., 1200)`, `fetchPriority="low"`) or immediately on first pointer/focus interaction. Result: desktop LCP is now the genuine resting `arovyannt-wordmark.webp` (`57,800` px² at `1884ms`, after entrance animation settles); mobile requests `0` bytes of `directors-trio.webp`; hover latency is `28ms` after idle warmup and `70ms` on immediate cold hover. Also replaced deprecated Next 16 `priority` prop with `preload` / `loading="eager"` + `fetchPriority="high"`.
2. **`apps/web/.next/dev` Deletion (5B):** Established root cause — earlier shell commands ran `rm -rf apps/web/.next` while the owner's `next dev` server (`PID 99660`, port `3000`) owned `.next/dev`, and `playwright.config.ts` defaulted to ports `3000`/`3001`. Resolution — added optional `NEXT_DIST_DIR` support in `apps/{web,admin}/next.config.ts`, ignored `.next-*/` in `.gitignore`, `eslint.config.mjs`, and `.prettierignore`, added `npm run build:e2e` (`NEXT_DIST_DIR=.next-e2e`), and moved Playwright to dedicated ports `3100`/`3101` with `reuseExistingServer: false`.
3. **Hydration Warning `cz-shortcut-listen="true"` (5C):** Clean extension-free Playwright browser confirmed `document.body.hasAttribute('cz-shortcut-listen') === false`, `0` React hydration warnings, `0` console warnings/errors. Originates from the ColorZilla browser extension in the owner's browser profile, not application code. No `suppressHydrationWarning` added.
4. **Auto-generated `apps/web/AGENTS.md` (5D):** Generated by Next.js `16.5.3` (`node_modules/next/dist/server/lib/generate-agent-files.js`). Contains only `nextjs-agent-rules` and `nextjs-agent-upgrade` reminder blocks; does **not** overwrite, conflict with, or weaken the authoritative root `AGENTS.md`.

### Final Automated Suite Results

- `npm run format:check`: **PASS**
- `npm run lint`: **PASS** (`0` errors, `0` warnings)
- `npm run typecheck`: **PASS** (root, `apps/web`, `apps/admin`)
- `npm test`: **PASS** (`5/5` files, `17/17` tests, `662ms`)
- `npm run check:secrets`: **PASS** (`105` files, `0` findings)
- `npm audit --json`: **PASS** (`0` vulnerabilities across `555` dependencies)
- `npm run build:e2e`: **PASS** (`apps/web` `1.04s`, `apps/admin` `0.82s`, isolated `.next-e2e`)
- `npm run test:e2e`: **26 passed / 10 failed (Firefox launch crash only)**
  - Chromium: `12/12` **PASS** (incl. WCAG 2.2 AA `axe-core` resting, revealed & footer, mobile V9, admin resting & dialog)
  - WebKit: `12/12` **PASS** (incl. `-webkit-mask-image` organic wordmark clipping verified visually)
  - Firefox HTTP API tests: `2/2` **PASS**
  - Firefox browser launch (`162.0.1` / `v1589` on macOS `27.2.1`): `10/10` **FAILED at launch** (`Could not find profile folder.`)

### Lab Performance Measurements (Localhost Loopback — Not Production Field p75)

- **Desktop (`1440×900`):** `CLS = 0`, `LCP = 1884ms` (`arovyannt-wordmark.webp`, `57,800` px² — after CSS entrance animation settles), `trioDomPresentBeforeInteract = false`, `overflowX = false`, `0` console warnings/errors.
- **Mobile (`390×844`):** `CLS = 0`, `LCP = 44ms` (`Innovating Today. Enriching Tomorrow.`), `trioRequested = false` (`0` bytes downloaded), `overflowX = false`, `0` console warnings/errors.
- **First-Reveal Responsiveness:** `28ms` after idle warmup; `70ms` on immediate post-load cold hover.
- **Frame Timing (`requestAnimationFrame`):**
  - Hero desktop rest: `16.60ms` avg (`60.3 fps`), `p95 16.7ms`, `0` frames > 50ms
  - Hero desktop hover reveal: `16.57ms` avg (`60.3 fps`), `p95 16.8ms`, `0` frames > 50ms
  - Phone V9 Living Contours: `16.54ms` avg (`60.5 fps`), `p95 16.8ms`, `0` frames > 50ms
  - Footer **animated** organic wordmark ripple: `16.60ms` avg (`60.2 fps`), `p95 16.7ms`, `0` frames > 50ms
  - Footer **static** (reduced motion): `16.53ms` avg (`60.5 fps`), `p95 16.7ms`, `0` frames > 50ms (`+0.07ms` delta)
- **Wordmark Asset Caching:** `arovyannt-wordmark-alabaster.webp` fetched once (`35,482 B`); CSS `mask-image` reused cache (`0 B` duplicate transfer).
- **Fonts Loaded (zero external calls):** `philosopher` (400 normal, 400 italic, 700 normal), `manrope` (`200 800` normal). Computed styles confirmed `philosopher` on reveal phrases & footer tagline, `manrope` on body & footer copyright/legal.

## M03 Exact Living Contours Footer Replication (27 Dec 2026)

- **Component Reused:** `apps/web/src/components/hero/living-contours-canvas.tsx` (`LivingContoursCanvas`, `variant="desktop"`, `alwaysActive`, no `protectSelector`, optional `externalPaused` & `onStateChange` refs). Zero changes to Hero drawing math, contour sites, line widths, colours, opacity, speed, or easing. Custom CSS ripple keyframes completely replaced.
- **Unavoidable Surface/Aspect Note:** On desktop `896×112` (`8:1`), the unmodified hero scale formula (`Math.max(1, Math.min(width/390, height/260, 3.2))`) clamps `scale` to `1.0` (`radius 18..132px` vs hero `1440×630` `scale = 2.42`, `radius` up to `319px`). Contours render delicately across `A`, `V–Y–A`, and `T` with quieter Alabaster spacing on `R–O` and `N–N`; mobile (`342×42.75`) fills nearly across all letters. Preserved unmodified pending owner approval before any scale adjustment.
- **WCAG 2.2 SC 2.2.2 Pause Mechanism:** Subtle `Pause motion` / `Resume motion` toggle below the wordmark (`aria-pressed`, `min-h-7`, `9.11:1` AAA contrast on Pine `#0B2E1E`, pauses seamlessly preserving `elapsed`, hidden under `prefers-reduced-motion: reduce`).
- **Dynamic Sage `#4E7A5B` Contrast on Phone V9 (`clamp(23px, 6.5vw, 32px)` bold = Large Text `3.0:1`):**
  - Static `#F6F7EF`: `4.57:1` (**PASS** normal & large).
  - Peak Gold contour (`0.62` alpha) **no halo**: `2.26:1` (double overlap `1.66:1`).
  - Peak Pine contour (`0.29` alpha) **no halo**: `2.54:1`.
  - With `.phoneHalo` (`#F6F7EFF5`) alone: **`4.46:1`** (Gold) / **`4.48:1`** (Pine) (**PASS** AA Large Text `3.0:1`; combined with `destination-out` `0.99` feather mask behind text, effectively pure `#F6F7EF` `4.57:1`).
- **Automated Checks (post-replication):** `format:check`, `lint` (`0`/`0`), `typecheck`, `test` (`5/5`, `17/17`), `check:secrets` (`105` files, `0` findings), `build:e2e` (`web 1.03s`, `admin 0.97s`), Playwright (`26` passed: Chromium `12/12`, WebKit `12/12`, Firefox HTTP `2/2`; Firefox `162.0.1` launch `0/10` — no native `/Applications/Firefox.app` installed).
- **Footer Frame Timing (`rAF`, 60Hz, isolated `.next-e2e`):**
  - Hero rest: `16.54ms` avg (`60.5 fps`), `p95 16.7ms`, `0` jank
  - Footer **animated** (`LivingContoursCanvas`): `16.57ms` avg (`60.4 fps`), `p95 16.8ms`, `0` jank
  - Footer **user-paused**: `16.53ms` avg (`60.5 fps`), `p95 16.8ms`, `0` jank
  - Footer **static** (`prefers-reduced-motion`): `16.46ms` avg (`60.8 fps`), `p95 16.7ms`, `0` jank (`+0.11ms`/frame delta)
- **Videos Recorded:** `footer-wordmark-living-contours.webm` (`24s`, `2.8 MB`) and `hero-vs-footer-living-contours-side-by-side.webm` (`18s`, `8.3 MB`).

## M03 Final Full-Scale Contour Parity Verification (27 Dec 2026)

- **Decoupled Full-Scale Architecture:** `FooterWordmark` measures `[data-hero-section="true"]` dynamically via `ResizeObserver` + `matchMedia(HERO_PHONE_MEDIA_QUERY)` and mounts `LivingContoursCanvas` on a bottom-anchored, horizontally centered `.virtualSurface` matching the Hero's exact dimensions and active variant (`desktop` / `phone`). The `8:1` wordmark acts exclusively as an alpha clipping window (`mask-image` / `-webkit-mask-image`, `overflow: hidden`). Zero rescaling to wordmark height.
- **Exact Hero vs Footer Parity Table (`exactMatch: true` on all 3 viewports):**
  - **Desktop (`1440×900`, clip window `896×112`):** `variant: desktop`, surface `1440×630`, `scale = 2.4231`, `maxRadius = 319.85px`, `avgRingSpacing = 34.53px`, `goldStroke = 1.323px`, `pineStroke = 1.090px`.
  - **Tablet (`768×1024`, clip window `704×88`):** `variant: desktop`, surface `768×717`, `scale = 1.9692`, `maxRadius = 259.94px`, `avgRingSpacing = 28.06px`, `goldStroke = 1.193px`, `pineStroke = 0.982px`.
  - **Mobile (`390×844`, clip window `342×43`):** `variant: phone`, surface `390×502`, `scale = 1.0000`, `maxRadius = 132.00px`, `avgRingSpacing = 14.25px`, `goldStroke = 0.850px`, `pineStroke = 0.700px`.
- **Automated Checks (post-parity fix):** `format:check`, `lint` (`0`/`0`), `typecheck`, `test` (`5/5`, `17/17`), `check:secrets` (`105` files, `0` findings), `build:e2e` (`web 1.25s`, `admin 0.85s`), Playwright (`26` passed: Chromium `12/12` + WebKit `12/12` incl. strict `parity.footer === parity.hero` & `scale > 2.3` + Firefox HTTP `2/2`; Firefox `162.0.1` launch `0/10`).
- **Frame Timing (`rAF`, 60Hz, isolated `.next-e2e`):** Hero rest `16.63ms` (`60.1 fps`), Footer animated `16.56ms` (`60.4 fps`), Footer user-paused `16.63ms` (`60.1 fps`), Footer static `16.46ms` (`60.7 fps`), `0` frames > 50ms (`+0.10ms`/frame delta vs static). `0` console warnings/errors.
