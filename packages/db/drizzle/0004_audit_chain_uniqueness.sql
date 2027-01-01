-- M05 Batch B2 Security Hardening: Structural DB-level audit hash-chain fork & multi-genesis prevention.
-- Additive index-only migration; does NOT modify, rewrite, backdate, or regenerate any existing audit row.
-- Existing audit histories on Neon development (146 rows) and preview (174 rows) verified clean
-- (1 genesis, 0 duplicate predecessors, 1 head, 0 invalid hashes, 0 cycles) prior to creation.
-- Paired with transaction-scoped `pg_advisory_xact_lock` + strictly monotonic `occurred_at_utc` in `packages/auth/src/audit.ts`.

CREATE UNIQUE INDEX IF NOT EXISTS "audit_events_previous_event_hash_unique"
  ON "public"."audit_events" ("previous_event_hash")
  WHERE "previous_event_hash" IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "audit_events_single_genesis_unique"
  ON "public"."audit_events" ((1))
  WHERE "previous_event_hash" IS NULL;
