# M04 Security Threat Model & Residual Risks

## Key Exposure Context

- **Repository visibility:** `arovyannt/arovyannt_website` is currently **`PUBLIC`** (`isPrivate: false`, verified via `gh repo view`).
- **Implication:** No allowlist emails, real director identities, OAuth client IDs/secrets, database URLs, recovery codes, or DB dumps may ever be committed to Git. Recommend converting the repository to private before live staging/production data or director onboarding.

## Implemented Controls

| Threat                                   | Mitigation                                                                                                                                                                   |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Public registration / unauthorized OAuth | `disableSignUp: true`, `disableImplicitSignUp: true`, `databaseHooks` allowlist enforcement, single-use hashed invitations                                                   |
| Google OAuth bypassing MFA               | `/api/auth/oauth/complete` + `databaseHooks.session.create.before` force `mfaVerifiedAt = null` on every session                                                             |
| Session-lock account switching (OAuth)   | `POST /api/auth/reauth/google` single-use hashed binding (`verifications` + `HttpOnly` cookie) rejects mismatch (`auth.reauth_identity_mismatch`) & preserves locked session |
| TOTP secret theft / replay / brute force | AES-256-GCM encryption (`enc:v1:...`), `lastUsedTotpStep` replay block, 5-fail / 15m lockout                                                                                 |
| Recovery code reuse / exposure           | Salted SHA-256 hashes, atomic `WHERE used_at IS NULL` single-use redemption                                                                                                  |
| Client-bypassed inactivity timeout       | Server-enforced 15m `lastActiveAt` check; background polls pass `touchActivity: false`                                                                                       |
| CSRF & open redirects                    | `assertTrustedOrigin` on mutating endpoints; `SameSite=Lax; HttpOnly` cookies; `SafeRedirectPathSchema`                                                                      |
| Privilege escalation / self-approval     | Default-deny RBAC (`deny` overrides `grant`), self-grant/self-suspend/self-approval hard-blocked                                                                             |
| Unconfirmed destructive toggles          | `CriticalActionDialog` + server-enforced `I CONFIRM` + fresh 5m re-auth + SQL `CHECK` locking `core.*`                                                                       |
| Audit tampering / secret leakage         | Automatic redaction (`@arovyannt/utils`), SHA-256 hash chain, `UPDATE/DELETE/TRUNCATE` revoked for `arovyannt_runtime`                                                       |
| Telegram PII leakage                     | `enqueueNotification` throws on `channel === 'telegram' && containsCustomerPii === true`                                                                                     |
| Secret exposure in validation/health     | `getServerEnv` reports invalid key names only; `/api/health` emits status enums only                                                                                         |

## Residual Risks & Deferred Controls

1. **Database owner / superuser audit tampering:** PostgreSQL role grants block `arovyannt_runtime` from modifying `audit_events`, but the Neon project owner retains DDL/DELETE privileges. Off-database encrypted archival (M12) closes this gap.
2. **Distributed DDoS rate limiting:** Fixed-window PostgreSQL buckets (`rate_limit_buckets`) work reliably across serverless instances without Redis, but high-volume volumetric abuse requires edge/WAF limits at hosting layer (M11/M13).
3. **Dev-only `drizzle-kit` advisory:** `npm audit` reports 4 moderate transitive vulnerabilities in `drizzle-kit@0.31.11` (current `latest` release; `1.0.0-rc.6` is pre-release RC — no uncontrolled RC upgrade performed) → `@esbuild-kit/*` → `esbuild@0.18.20` (CLI dev-server only; zero production runtime impact). Track upstream Drizzle 1.0 GA.
4. **Admin CSP `unsafe-inline` / `unsafe-eval`:** `apps/admin/next.config.ts` now omits `'unsafe-eval'` in hosted production builds (`NODE_ENV === 'production'`), keeping it strictly for local Next.js development. `'unsafe-inline'` remains temporarily required for hydration scripts until nonce-based CSP hardening in M11.
5. **Director MFA-loss, deadlock recovery & exceptional cancellation procedures (Proposed — Owner Decision Pending):**
   - **No unrestricted emergency bypass exists.** Normal quorum is never silently lowered.
   - **No unilateral administrative cancellation exists:** Only the original requester can cancel eligible non-terminal requests (`403` `governance.cancel_denied_not_requester` otherwise). Proposed future exceptional administrative cancellation (e.g., if a requester departs permanently): require a peer-approved dual-director decision + `I CONFIRM` + recorded corporate reason + full append-only audit entry.
   - Single-director MFA loss: Recover via an unused single-use hashed recovery code; then regenerate fresh codes (with fresh re-auth + `I CONFIRM`).
   - Multiple/simultaneous director MFA loss or permanent director departure causing quorum deadlock: Proposed formal out-of-band corporate resolution recorded offline by authorized directors/legal counsel → verified identity attestation → time-bounded, audited CLI maintenance action executed by the designated infrastructure owner against the target environment (requiring dual sign-off before execution, immediate invalidation of compromised TOTP/sessions, mandatory fresh TOTP enrollment, and full post-event audit verification). Requires explicit owner approval before codifying.
6. **Live Google OAuth / Resend & manual quorum validation:** Not yet verified end-to-end against live Google OAuth / Resend credentials (scheduled M04 Batch B); manual director quorum walkthrough explicitly postponed by owner.
7. **Historical credential remediation (verified 29 Dec 2026):**
   - Rotated dev `neondb_owner` password immediately after earlier `psql` `argv` echo (`updated_at: 2026-12-28T16:14:29Z`; previous credential invalidated).
   - Git history verified free of `.env` files, `npg_`, `re_`, `GOCSPX-`, `AKIA`, `sk_live_`, and private-key headers.
   - **Exposed synthetic MFA screenshot accounts (`director-1@test.arovyannt.invalid`, `content@test.arovyannt.invalid`) — REMEDIATED & VERIFIED (29 Dec 2026):** Executed owner-authorized `apps/admin/scripts/remediate-mfa-dev.ts --emails=content@test.arovyannt.invalid,director-1@test.arovyannt.invalid` against Neon `development`. Verified both accounts now have `two_factor_enabled = false`, `tf_rows = 0`, `unused_rc = 0`, `active_sessions = 0`, while preserving `allowlist_status = 'revoked'`. Two `security.mfa_compromise_remediated` (`outcome='success'`) audit records were logged; all 6 unaffected accounts remain unchanged.
