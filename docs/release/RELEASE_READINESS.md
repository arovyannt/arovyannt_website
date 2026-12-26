# Release Readiness Checklist (Phase 2 / Phase 3)

Not yet ready for production — currently at **Phase 1 / Milestone 02 (Architecture Foundation)**.

## Production Release Gates

- [ ] All Phase 1 milestones (M02–M11) completed and owner-approved.
- [ ] Decision E5 (WCAG 2.2 AA contrast for Gold/Muted on light surfaces) approved and verified.
- [ ] Watermarked assets replaced by owner and SHA-256 checksums revalidated (E2).
- [ ] Real iOS Safari & mid-range Android Chrome verification completed (including Hero animation issue E11).
- [ ] Legal entity name, biographies, Privacy Policy, Cookie Policy, Terms, Accessibility Statement, and privacy alias legally reviewed.
- [ ] Independent encrypted backup automation, recovery manifest, checksums, and restore drill verified (RPO 24h / RTO 4h).
- [ ] Cost/hosting validation completed against verified provider quotas (no unverified assumptions).
- [ ] Critical vulnerabilities = 0; internal penetration test checklist completed.
- [ ] Director governance tested end-to-end with test accounts; live approval activation explicitly approved post-initial delivery.
- [ ] Explicit owner production release & DNS cutover authorization for `https://arovyannt.in/`.
