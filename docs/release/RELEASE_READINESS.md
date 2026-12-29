# Release Readiness Checklist (Phase 2 / Phase 3)

Not yet ready for production — currently at **Phase 1 / Milestone 04 (Database, Auth, Governance & Admin Foundation — local verification complete; live provider setup pending)**.

## Production Release Gates

- [ ] All Phase 1 milestones (M02–M11) completed and owner-approved.
- [ ] Live Neon company org (`org-fragrant-credit-69694188` / `flat-silence-47928446`) authenticated, `development`/`preview`/`test` branches isolated, `roles-and-grants.sql` applied, and migration verified against real Neon PostgreSQL.
- [ ] Repository visibility (`arovyannt/arovyannt_website` currently `PUBLIC`) reviewed and switched to private before live director/customer data.
- [ ] Live Google OAuth SSO credentials, Resend verified domain, `BETTER_AUTH_SECRET`, and `AUTH_ENCRYPTION_KEY` configured in hosting secret store (zero secrets in Git).
- [ ] Track dev-only `drizzle-kit@0.31.11` transitive moderate advisories (`esbuild@0.18.20`, zero prod runtime impact) and confirm MFA deadlock recovery policy.
- [ ] E5 visual review confirmed (existing brand palette Sage `#4E7A5B` on Phone V9 _"Engineering trust."_).
- [ ] Remaining watermarked assets replaced by owner and SHA-256 checksums revalidated (`Arovyannt_Logo_Symbol_transparent.png`, faint speck on `trio_final.png`; `02_Shashank_Gupta.png` already resolved 27 Dec 2026).
- [ ] Verify corporate legal entity name (`AROVYANNT Pvt. Ltd.`) and final registered vs proposed office address (`Grandthum, Tech Zone IV, Greater Noida, UP 201318`).
- [ ] Confirm LinkedIn Company Page & social handles when created.
- [ ] Real iOS Safari & mid-range Android Chrome physical-device verification completed (including Hero animation issue E11).
- [x] Temporary dev-only `Reveal all` control and A/B/C variant selectors removed completely from dev and production builds (verified in M03 final closure).
- [ ] Final owner visual approval of the shared Hero `LivingContoursCanvas` masked inside the footer Alabaster wordmark (`footer-wordmark-living-contours.webm` & `hero-vs-footer-living-contours-side-by-side.webm`).
- [ ] Legal entity name, biographies, Privacy Policy, Cookie Policy, Terms, Accessibility Statement, and privacy alias legally reviewed.
- [ ] Independent encrypted backup automation, recovery manifest, checksums, and restore drill verified (RPO 24h / RTO 4h).
- [ ] Cost/hosting validation completed against verified provider quotas (no unverified assumptions).
- [ ] Critical vulnerabilities = 0; internal penetration test checklist completed.
- [ ] Director governance tested end-to-end with test accounts; live approval activation explicitly approved post-initial delivery.
- [ ] Explicit owner production release & DNS cutover authorization for `https://arovyannt.in/`.
