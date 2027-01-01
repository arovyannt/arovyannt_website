import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { describe, expect, it } from 'vitest';
import {
  type AppDb,
  assertDatabaseEnvironmentMatch,
  auditEvents,
  approvalRequests,
  seedDatabase,
  users,
} from '@arovyannt/db';
import * as schema from '@arovyannt/db/schema';

const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);
const HASH_C = 'c'.repeat(64);
const HASH_D = 'd'.repeat(64);

function readMigrationFiles(prefixes?: string[]): string[] {
  const dir = path.resolve(process.cwd(), 'packages/db/drizzle');
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .filter((f) => (prefixes ? prefixes.some((p) => f.startsWith(p)) : true))
    .sort()
    .map((f) => fs.readFileSync(path.join(dir, f), 'utf8'));
}

async function applyMigrations(client: PGlite, prefixes?: string[]): Promise<void> {
  const files = readMigrationFiles(prefixes);
  for (const content of files) {
    const stmts = content
      .split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const stmt of stmts) {
      await client.exec(stmt);
    }
  }
}

/**
 * Adapts psql-only meta-commands (\if/\else/\set/\endif/\gexec) in memory so the exact committed
 * SQL files execute against compiled PostgreSQL WASM (PGlite) without modifying them.
 */
function preparePsqlFileForPglite(filePath: string, vars: Record<string, string>): string {
  let sql = fs.readFileSync(filePath, 'utf8');
  sql = sql.replace(/\\if\s+:\{\?[^}]+\}[\s\S]*?\\endif/gm, '');
  for (const [varName, value] of Object.entries(vars)) {
    sql = sql.replace(
      new RegExp(
        `SELECT format\\('CREATE ROLE %I NOINHERIT LOGIN', :'${varName}'\\)\\s*WHERE NOT EXISTS \\(SELECT 1 FROM pg_roles WHERE rolname = :'${varName}'\\) \\\\gexec`,
      ),
      () =>
        `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${value}') THEN EXECUTE format('CREATE ROLE %I NOINHERIT LOGIN', '${value}'); END IF; END $$;`,
    );
    sql = sql.replaceAll(`:'${varName}'`, `'${value}'`);
    sql = sql.replaceAll(`:"${varName}"`, `"${value}"`);
  }
  return sql;
}

async function createTestPg(): Promise<{ client: PGlite; db: AppDb }> {
  const client = new PGlite();
  await client.waitReady;
  const db = drizzlePglite(client, { schema }) as unknown as AppDb;
  return { client, db };
}

async function seedCoreFixtures(client: PGlite, db: AppDb) {
  await seedDatabase(db, { appEnv: 'test' });
  await db.insert(users).values([
    {
      id: 'usr_dir_1',
      name: 'Director One',
      email: 'director-1@test.arovyannt.invalid',
      status: 'active',
    },
    {
      id: 'usr_cm_1',
      name: 'Content Manager',
      email: 'content-1@test.arovyannt.invalid',
      status: 'active',
    },
  ]);
  await db.insert(approvalRequests).values({
    id: 'gov_req_legal_1',
    requestType: 'critical_policy_change',
    title: 'Publish Privacy Policy v1',
    summary: 'Synthetic governance request fixture for M05 Batch B1 verification.',
    targetResourceType: 'content_item',
    targetResourceId: 'ci_legal',
    payloadJson: { version: 'v1' },
    payloadHash: HASH_A,
    requestedByUserId: 'usr_dir_1',
    quorumRequired: 2,
    thresholdMode: 'all_other_active_directors',
    votingPopulation: 'active_directors_excluding_requester',
    eligibleVoterCount: 2,
    eligibleDenominator: 2,
    status: 'executed',
  });
  await db.insert(auditEvents).values({
    id: 'aud_m04_1',
    actorId: 'usr_dir_1',
    actorRole: 'director',
    category: 'system',
    action: 'm04.baseline',
    entityType: 'system',
    entityId: 'sys',
    outcome: 'success',
    correlationId: 'corr_1',
    previousEventHash: '0'.repeat(64),
    eventHash: HASH_B,
  });
  await client.query('SELECT 1');
}

describe('M05 Batch B1 — Hardened Schema, Views, Immutability & Effective PG Privileges (PGlite)', () => {
  it('supports clean init (0000→0003), verify-target-env guard, and M04→M05 upgrade path', async () => {
    // 1. Clean init
    const clean = await createTestPg();
    try {
      await applyMigrations(clean.client);
      const tablesRes = await clean.client.query<{ cnt: string }>(
        `SELECT count(*)::text AS cnt FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`,
      );
      const viewsRes = await clean.client.query<{
        table_name: string;
        reloptions: string[] | null;
      }>(
        `SELECT c.relname AS table_name, c.reloptions
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relkind = 'v'
         ORDER BY c.relname`,
      );
      expect(Number(tablesRes.rows[0]?.cnt)).toBe(44);
      expect(viewsRes.rows).toEqual([
        { table_name: 'public_published_content_v', reloptions: ['security_barrier=true'] },
        { table_name: 'public_published_media_v', reloptions: ['security_barrier=true'] },
      ]);

      const fnRes = await clean.client.query<{ prosecdef: boolean; marker: string | null }>(
        `SELECT p.prosecdef, public.get_db_env_marker() AS marker
         FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public' AND p.proname = 'get_db_env_marker'`,
      );
      expect(fnRes.rows[0]?.prosecdef).toBe(true);
      expect(fnRes.rows[0]?.marker).toBeNull();

      // verify-target-env.sql must abort before seeding
      const verifyPath = path.resolve(process.cwd(), 'packages/db/sql/verify-target-env.sql');
      await expect(
        clean.client.exec(preparePsqlFileForPglite(verifyPath, { expected_env: 'test' })),
      ).rejects.toThrow(/marker missing/i);
    } finally {
      await clean.client.close();
    }

    // 2. M04 baseline → M05 upgrade path
    const upgrade = await createTestPg();
    try {
      await applyMigrations(upgrade.client, ['0000_', '0001_']);
      const m04Tables = await upgrade.client.query<{ cnt: string }>(
        `SELECT count(*)::text AS cnt FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`,
      );
      expect(Number(m04Tables.rows[0]?.cnt)).toBe(24);
      await seedCoreFixtures(upgrade.client, upgrade.db);

      const m05Sql =
        readMigrationFiles()
          .slice(2)
          .flatMap((c) => c.split('--> statement-breakpoint'))
          .map((s) => s.trim())
          .filter(Boolean)
          .join(';\n') + ';';
      await upgrade.client.exec(m05Sql);

      const postTables = await upgrade.client.query<{ cnt: string }>(
        `SELECT count(*)::text AS cnt FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`,
      );
      expect(Number(postTables.rows[0]?.cnt)).toBe(44);

      const preservedUsers = await upgrade.client.query<{ cnt: string }>(
        `SELECT count(*)::text AS cnt FROM users`,
      );
      const preservedAudit = await upgrade.client.query<{ cnt: string }>(
        `SELECT count(*)::text AS cnt FROM audit_events WHERE id = 'aud_m04_1'`,
      );
      expect(Number(preservedUsers.rows[0]?.cnt)).toBe(2);
      expect(Number(preservedAudit.rows[0]?.cnt)).toBe(1);

      // verify-target-env.sql succeeds on matching marker and aborts on mismatch
      const verifyPath = path.resolve(process.cwd(), 'packages/db/sql/verify-target-env.sql');
      await expect(
        upgrade.client.exec(preparePsqlFileForPglite(verifyPath, { expected_env: 'test' })),
      ).resolves.toBeDefined();
      await expect(
        upgrade.client.exec(preparePsqlFileForPglite(verifyPath, { expected_env: 'production' })),
      ).rejects.toThrow(/ENVIRONMENT_MISMATCH/i);

      await expect(assertDatabaseEnvironmentMatch(upgrade.db, 'test')).resolves.toBeUndefined();
      await expect(assertDatabaseEnvironmentMatch(upgrade.db, 'production')).rejects.toThrow(
        /ENVIRONMENT_MISMATCH/,
      );
      await expect(seedDatabase(upgrade.db, { appEnv: 'test' })).resolves.toBeDefined();
    } finally {
      await upgrade.client.close();
    }
  });

  it('enforces CHECK (incl. NULL-safe urgent ack), UNIQUE, RESTRICT, and composite FK relational integrity', async () => {
    const { client, db } = await createTestPg();
    try {
      await applyMigrations(client);
      await seedCoreFixtures(client, db);

      // CMS: legal_policy cannot be ordinary; slug lowercase; published requires revision
      await expect(
        client.query(
          `INSERT INTO content_items (id, content_type, slug, classification)
           VALUES ('ci_bad_legal', 'legal_policy', 'privacy', 'ordinary')`,
        ),
      ).rejects.toThrow();
      await expect(
        client.query(
          `INSERT INTO content_items (id, content_type, slug, classification)
           VALUES ('ci_bad_slug', 'service', 'Cloud-Native', 'ordinary')`,
        ),
      ).rejects.toThrow();
      await expect(
        client.query(
          `INSERT INTO content_items (id, content_type, slug, classification, status)
           VALUES ('ci_bad_pub', 'service', 'bad-pub', 'ordinary', 'published')`,
        ),
      ).rejects.toThrow();

      // Valid CMS items & revisions
      await client.query(
        `INSERT INTO content_items (id, content_type, slug, classification, status)
         VALUES ('ci_ord', 'service', 'cloud-engineering', 'ordinary', 'draft'),
                ('ci_legal', 'legal_policy', 'privacy-policy', 'legal', 'draft'),
                ('ci_legal_2', 'legal_policy', 'terms', 'legal', 'draft')`,
      );
      await client.query(
        `INSERT INTO content_revisions (id, content_item_id, revision_number, is_published_snapshot, body_ast_json, payload_hash, author_id, published_at_utc)
         VALUES ('rev_ord_1', 'ci_ord', 1, true, '{"type":"doc","content":[]}'::jsonb, $1, 'usr_cm_1', now()),
                ('rev_legal_1', 'ci_legal', 1, true, '{"type":"doc","content":[]}'::jsonb, $2, 'usr_dir_1', now())`,
        [HASH_A, HASH_B],
      );

      // Composite FK: content_items.current_published_revision_id cannot point to another item's revision
      await expect(
        client.query(
          `UPDATE content_items SET status = 'published', current_published_revision_id = 'rev_legal_1' WHERE id = 'ci_ord'`,
        ),
      ).rejects.toThrow();
      await client.query(
        `UPDATE content_items SET status = 'published', current_published_revision_id = 'rev_ord_1' WHERE id = 'ci_ord'`,
      );

      // Duplicate (content_item_id, revision_number) rejected
      await expect(
        client.query(
          `INSERT INTO content_revisions (id, content_item_id, revision_number, body_ast_json, payload_hash)
           VALUES ('rev_dup', 'ci_ord', 1, '{}'::jsonb, $1)`,
          [HASH_C],
        ),
      ).rejects.toThrow();

      // Composite FK: mismatched classification rejected (legal item claiming ordinary)
      await expect(
        client.query(
          `INSERT INTO content_approval_requests (
             id, content_item_id, revision_id, bound_payload_hash, classification,
             requested_by_user_id, urgent_bypass_used, urgent_bypass_reason, urgent_ack_phrase
           ) VALUES ('car_class_spoof', 'ci_legal', 'rev_legal_1', $1, 'ordinary', 'usr_dir_1', true, 'Attempted legal bypass', 'I AM RESPONSIBLE')`,
          [HASH_B],
        ),
      ).rejects.toThrow();

      // Composite FK: cross-item revision rejected
      await expect(
        client.query(
          `INSERT INTO content_approval_requests (
             id, content_item_id, revision_id, bound_payload_hash, classification, requested_by_user_id
           ) VALUES ('car_cross_item', 'ci_ord', 'rev_legal_1', $1, 'ordinary', 'usr_cm_1')`,
          [HASH_B],
        ),
      ).rejects.toThrow();

      // Composite FK: mismatched bound_payload_hash rejected
      await expect(
        client.query(
          `INSERT INTO content_approval_requests (
             id, content_item_id, revision_id, bound_payload_hash, classification, requested_by_user_id
           ) VALUES ('car_bad_hash', 'ci_ord', 'rev_ord_1', $1, 'ordinary', 'usr_cm_1')`,
          [HASH_C],
        ),
      ).rejects.toThrow();

      // Urgent bypass blocked on legal & missing gov link
      await expect(
        client.query(
          `INSERT INTO content_approval_requests (
             id, content_item_id, revision_id, bound_payload_hash, classification,
             linked_governance_request_id, requested_by_user_id, urgent_bypass_used,
             urgent_bypass_reason, urgent_ack_phrase
           ) VALUES ('car_bad_legal_bypass', 'ci_legal', 'rev_legal_1', $1, 'legal', 'gov_req_legal_1', 'usr_dir_1', true, 'Emergency legal typo fix', 'I AM RESPONSIBLE')`,
          [HASH_B],
        ),
      ).rejects.toThrow();
      await expect(
        client.query(
          `INSERT INTO content_approval_requests (
             id, content_item_id, revision_id, bound_payload_hash, classification, requested_by_user_id
           ) VALUES ('car_no_gov', 'ci_legal', 'rev_legal_1', $1, 'legal', 'usr_dir_1')`,
          [HASH_B],
        ),
      ).rejects.toThrow();

      // Urgent bypass PG 3-valued NULL semantics negative tests:
      // 1) NULL acknowledgement phrase MUST be rejected
      await expect(
        client.query(
          `INSERT INTO content_approval_requests (
             id, content_item_id, revision_id, bound_payload_hash, classification,
             requested_by_user_id, urgent_bypass_used, urgent_bypass_reason, urgent_ack_phrase
           ) VALUES ('car_null_ack', 'ci_ord', 'rev_ord_1', $1, 'ordinary', 'usr_cm_1', true, 'Valid urgent reason here', NULL)`,
          [HASH_A],
        ),
      ).rejects.toThrow();
      // 2) Incorrect acknowledgement phrase MUST be rejected
      await expect(
        client.query(
          `INSERT INTO content_approval_requests (
             id, content_item_id, revision_id, bound_payload_hash, classification,
             requested_by_user_id, urgent_bypass_used, urgent_bypass_reason, urgent_ack_phrase
           ) VALUES ('car_bad_phrase', 'ci_ord', 'rev_ord_1', $1, 'ordinary', 'usr_cm_1', true, 'Valid urgent reason here', 'I CONFIRM')`,
          [HASH_A],
        ),
      ).rejects.toThrow();
      // 3) NULL justification MUST be rejected
      await expect(
        client.query(
          `INSERT INTO content_approval_requests (
             id, content_item_id, revision_id, bound_payload_hash, classification,
             requested_by_user_id, urgent_bypass_used, urgent_bypass_reason, urgent_ack_phrase
           ) VALUES ('car_null_reason', 'ci_ord', 'rev_ord_1', $1, 'ordinary', 'usr_cm_1', true, NULL, 'I AM RESPONSIBLE')`,
          [HASH_A],
        ),
      ).rejects.toThrow();
      // 4) Trimmed short justification MUST be rejected
      await expect(
        client.query(
          `INSERT INTO content_approval_requests (
             id, content_item_id, revision_id, bound_payload_hash, classification,
             requested_by_user_id, urgent_bypass_used, urgent_bypass_reason, urgent_ack_phrase
           ) VALUES ('car_short_reason', 'ci_ord', 'rev_ord_1', $1, 'ordinary', 'usr_cm_1', true, '   short   ', 'I AM RESPONSIBLE')`,
          [HASH_A],
        ),
      ).rejects.toThrow();

      // Valid ordinary urgent bypass succeeds
      await client.query(
        `INSERT INTO content_approval_requests (
           id, content_item_id, revision_id, bound_payload_hash, classification,
           requested_by_user_id, urgent_bypass_used, urgent_bypass_reason, urgent_ack_phrase
         ) VALUES ('car_ok_bypass', 'ci_ord', 'rev_ord_1', $1, 'ordinary', 'usr_cm_1', true, 'Critical pricing typo fix', 'I AM RESPONSIBLE')`,
        [HASH_A],
      );

      // Reclassifying an item that already has approval requests is blocked by composite FK
      await expect(
        client.query(`UPDATE content_items SET classification = 'critical' WHERE id = 'ci_ord'`),
      ).rejects.toThrow();

      // Composite FK: approval decision bound_payload_hash must match parent request
      await expect(
        client.query(
          `INSERT INTO content_approval_decisions (id, request_id, reviewer_user_id, bound_payload_hash, decision)
           VALUES ('cad_bad_hash', 'car_ok_bypass', 'usr_dir_1', $1, 'approve')`,
          [HASH_D],
        ),
      ).rejects.toThrow();
      await client.query(
        `INSERT INTO content_approval_decisions (id, request_id, reviewer_user_id, bound_payload_hash, decision)
         VALUES ('cad_1', 'car_ok_bypass', 'usr_dir_1', $1, 'approve')`,
        [HASH_A],
      );
      await expect(
        client.query(
          `INSERT INTO content_approval_decisions (id, request_id, reviewer_user_id, bound_payload_hash, decision)
           VALUES ('cad_2', 'car_ok_bypass', 'usr_dir_1', $1, 'approve')`,
          [HASH_A],
        ),
      ).rejects.toThrow();

      // Composite FK: schedules reject cross-item revisions and mismatched payload hashes
      await expect(
        client.query(
          `INSERT INTO content_schedules (id, content_item_id, revision_id, bound_payload_hash, scheduled_for_utc, created_by_user_id)
           VALUES ('sch_cross', 'ci_ord', 'rev_legal_1', $1, now() + interval '1 day', 'usr_cm_1')`,
          [HASH_B],
        ),
      ).rejects.toThrow();
      await expect(
        client.query(
          `INSERT INTO content_schedules (id, content_item_id, revision_id, bound_payload_hash, scheduled_for_utc, created_by_user_id)
           VALUES ('sch_bad_hash', 'ci_ord', 'rev_ord_1', $1, now() + interval '1 day', 'usr_cm_1')`,
          [HASH_D],
        ),
      ).rejects.toThrow();

      // Legal archive: required FK + composite self-FK blocks cross-item previous_version_id
      await expect(
        client.query(
          `INSERT INTO legal_content_versions (
             id, content_item_id, version_label, effective_at_utc, body_ast_json,
             content_hash, approval_request_id, published_by_user_id
           ) VALUES ('lcv_bad', 'ci_legal', 'v1.0', now(), '{}'::jsonb, $1, NULL, 'usr_dir_1')`,
          [HASH_B],
        ),
      ).rejects.toThrow();
      await client.query(
        `INSERT INTO legal_content_versions (
           id, content_item_id, version_label, effective_at_utc, body_ast_json,
           content_hash, approval_request_id, published_by_user_id
         ) VALUES ('lcv_1', 'ci_legal', 'v1.0', now(), '{"type":"doc"}'::jsonb, $1, 'gov_req_legal_1', 'usr_dir_1')`,
        [HASH_B],
      );
      await expect(
        client.query(
          `INSERT INTO legal_content_versions (
             id, content_item_id, previous_version_id, version_label, effective_at_utc, body_ast_json,
             content_hash, approval_request_id, published_by_user_id
           ) VALUES ('lcv_cross_prev', 'ci_legal_2', 'lcv_1', 'v1.0', now(), '{"type":"doc"}'::jsonb, $1, 'gov_req_legal_1', 'usr_dir_1')`,
          [HASH_B],
        ),
      ).rejects.toThrow();

      // Media invariants + cross-item content_media_refs rejection
      await expect(
        client.query(
          `INSERT INTO media_assets (id, object_key, env_prefix, media_kind, mime_type, byte_size, sha256_hash)
           VALUES ('m_svg', 'test/a.svg', 'test', 'image', 'image/svg+xml', 1024, $1)`,
          [HASH_A],
        ),
      ).rejects.toThrow();
      await expect(
        client.query(
          `INSERT INTO media_assets (id, object_key, env_prefix, media_kind, mime_type, byte_size, sha256_hash)
           VALUES ('m_vid', 'test/a.mp4', 'test', 'image', 'video/mp4', 1024, $1)`,
          [HASH_A],
        ),
      ).rejects.toThrow();
      await expect(
        client.query(
          `INSERT INTO media_assets (id, object_key, env_prefix, media_kind, mime_type, byte_size, sha256_hash)
           VALUES ('m_big_img', 'test/big.png', 'test', 'image', 'image/png', 10485761, $1)`,
          [HASH_A],
        ),
      ).rejects.toThrow();
      await expect(
        client.query(
          `INSERT INTO media_assets (id, object_key, env_prefix, media_kind, mime_type, byte_size, sha256_hash)
           VALUES ('m_big_pdf', 'test/big.pdf', 'test', 'pdf', 'application/pdf', 15728641, $1)`,
          [HASH_A],
        ),
      ).rejects.toThrow();
      await expect(
        client.query(
          `INSERT INTO media_assets (id, object_key, env_prefix, media_kind, mime_type, byte_size, sha256_hash)
           VALUES ('m_mismatch', 'test/x.pdf', 'test', 'image', 'application/pdf', 1024, $1)`,
          [HASH_A],
        ),
      ).rejects.toThrow();

      await client.query(
        `INSERT INTO media_assets (id, object_key, env_prefix, bucket_scope, media_kind, mime_type, byte_size, sha256_hash, visibility, status)
         VALUES ('m_ok_img', 'test/ok.webp', 'test', 'public_cdn', 'image', 'image/webp', 10485760, $1, 'public', 'ready'),
                ('m_ok_pdf', 'test/ok.pdf', 'test', 'private', 'pdf', 'application/pdf', 15728640, $2, 'private', 'ready')`,
        [HASH_C, HASH_D],
      );
      // Cross-item media ref rejected
      await expect(
        client.query(
          `INSERT INTO content_media_refs (id, media_asset_id, content_item_id, revision_id, ref_role)
           VALUES ('ref_cross', 'm_ok_img', 'ci_ord', 'rev_legal_1', 'cover')`,
        ),
      ).rejects.toThrow();
      await client.query(
        `INSERT INTO content_media_refs (id, media_asset_id, content_item_id, revision_id, ref_role)
         VALUES ('ref_1', 'm_ok_img', 'ci_ord', 'rev_ord_1', 'cover')`,
      );
      await expect(
        client.query(`DELETE FROM media_assets WHERE id = 'm_ok_img'`),
      ).rejects.toThrow();

      // Jobs, cache invalidation, outbox, subscriptions, newsletter & health invariants
      await client.query(
        `INSERT INTO background_jobs (id, idempotency_key, job_type, env_marker, payload_json)
         VALUES ('job_1', 'idem_1', 'cache.invalidate_public', 'test', '{}'::jsonb)`,
      );
      await expect(
        client.query(
          `INSERT INTO background_jobs (id, idempotency_key, job_type, env_marker, payload_json)
           VALUES ('job_2', 'idem_1', 'cache.invalidate_public', 'test', '{}'::jsonb)`,
        ),
      ).rejects.toThrow();
      await expect(
        client.query(
          `INSERT INTO background_jobs (id, idempotency_key, job_type, env_marker, payload_json, max_attempts)
           VALUES ('job_3', 'idem_3', 'cache.invalidate_public', 'test', '{}'::jsonb, 21)`,
        ),
      ).rejects.toThrow();
      await client.query(
        `INSERT INTO cache_invalidation_events (id, event_id) VALUES ('cie_1', 'evt_cie_1')`,
      );
      await expect(
        client.query(
          `INSERT INTO cache_invalidation_events (id, event_id) VALUES ('cie_2', 'evt_cie_1')`,
        ),
      ).rejects.toThrow();
      await client.query(
        `INSERT INTO outbox_events (id, event_id, aggregate_type, aggregate_id, event_type, env_marker, payload_json)
         VALUES ('ob_1', 'evt_ob_1', 'content', 'ci_ord', 'content.published', 'test', '{}'::jsonb)`,
      );
      await expect(
        client.query(
          `INSERT INTO outbox_events (id, event_id, aggregate_type, aggregate_id, event_type, env_marker, payload_json)
           VALUES ('ob_2', 'evt_ob_1', 'content', 'ci_ord', 'content.published', 'test', '{}'::jsonb)`,
        ),
      ).rejects.toThrow();

      const subRes = await client.query<{ reminder_offsets_json: string[] }>(
        `INSERT INTO vendor_subscriptions (
           id, vendor_name, service_name, category, billing_cycle, amount_minor,
           start_date_utc, next_renewal_at_utc
         ) VALUES ('sub_1', 'Test Vendor', 'Test Plan', 'hosting', 'annual', 10000, now(), now() + interval '365 days')
         RETURNING reminder_offsets_json`,
      );
      expect(subRes.rows[0]?.reminder_offsets_json).toEqual([
        '1m',
        '15d',
        '7d',
        '3d',
        '2d',
        '1d',
        '0d',
        'overdue_1d',
        'overdue_2d',
        'overdue_3d',
        'overdue_weekly',
      ]);
      await expect(
        client.query(
          `INSERT INTO vendor_subscriptions (
             id, vendor_name, service_name, category, billing_cycle, amount_minor, currency,
             start_date_utc, next_renewal_at_utc
           ) VALUES ('sub_bad', 'V', 'S', 'hosting', 'monthly', 100, 'inr', now(), now() + interval '30 days')`,
        ),
      ).rejects.toThrow();
      await expect(
        client.query(
          `INSERT INTO vendor_renewal_history (
             id, subscription_id, renewed_at_utc, period_start_utc, period_end_utc, amount_minor
           ) VALUES ('rh_bad', 'sub_1', now(), '2027-01-01T00:00:00Z', '2027-01-01T00:00:00Z', 100)`,
        ),
      ).rejects.toThrow();
      await client.query(
        `INSERT INTO vendor_renewal_history (
           id, subscription_id, renewed_at_utc, period_start_utc, period_end_utc, amount_minor
         ) VALUES ('rh_ok', 'sub_1', now(), '2026-01-01T00:00:00Z', '2027-01-01T00:00:00Z', 10000)`,
      );
      await expect(
        client.query(`DELETE FROM vendor_subscriptions WHERE id = 'sub_1'`),
      ).rejects.toThrow();
      await client.query(
        `INSERT INTO subscription_reminders (
           id, subscription_id, renewal_cycle_anchor_utc, offset_code, channel, due_at_utc, dedup_key
         ) VALUES ('rem_1', 'sub_1', '2027-01-01T00:00:00Z', '7d', 'in_app', '2026-12-25T00:00:00Z', 'sub_1:2027:7d:in_app')`,
      );
      await expect(
        client.query(
          `INSERT INTO subscription_reminders (
             id, subscription_id, renewal_cycle_anchor_utc, offset_code, channel, due_at_utc, dedup_key
           ) VALUES ('rem_2', 'sub_1', '2027-01-01T00:00:00Z', '3d', 'in_app', '2026-12-29T00:00:00Z', 'sub_1:2027:7d:in_app')`,
        ),
      ).rejects.toThrow();
      await expect(
        client.query(
          `INSERT INTO subscription_reminders (
             id, subscription_id, renewal_cycle_anchor_utc, offset_code, channel, due_at_utc, dedup_key
           ) VALUES ('rem_3', 'sub_1', '2027-01-01T00:00:00Z', '7d', 'in_app', '2026-12-25T00:00:00Z', 'different_key')`,
        ),
      ).rejects.toThrow();

      await expect(
        client.query(
          `INSERT INTO newsletter_subscribers (id, email_normalized) VALUES ('nl_bad', 'Upper@example.invalid')`,
        ),
      ).rejects.toThrow();
      await client.query(
        `INSERT INTO newsletter_subscribers (id, email_normalized) VALUES ('nl_1', 'one@example.invalid'), ('nl_2', 'two@example.invalid')`,
      );
      await client.query(
        `INSERT INTO newsletter_deliveries (id, subscriber_id, campaign_ref, provider, status)
         VALUES ('nld_1', 'nl_1', 'camp_2027_01', 'resend', 'sent')`,
      );
      await expect(
        client.query(
          `INSERT INTO newsletter_deliveries (id, subscriber_id, campaign_ref, provider, status)
           VALUES ('nld_2', 'nl_1', 'camp_2027_01', 'resend', 'sent')`,
        ),
      ).rejects.toThrow();

      await expect(
        client.query(
          `INSERT INTO health_check_runs (id, run_type, env_marker, overall_status, duration_ms)
           VALUES ('hc_bad', 'nightly', 'test', 'healthy', -1)`,
        ),
      ).rejects.toThrow();
      await client.query(
        `INSERT INTO health_check_runs (id, run_type, env_marker, overall_status, duration_ms)
         VALUES ('hc_ok', 'nightly', 'test', 'unavailable', 120)`,
      );
      await client.query(
        `INSERT INTO health_check_findings (id, run_id, component, status, finding_summary)
         VALUES ('hcf_ok', 'hc_ok', 'cache_internals', 'unavailable', 'Provider does not expose hit ratio')`,
      );
    } finally {
      await client.close();
    }
  });

  it('enforces effective PG privileges (PUBLIC, defaults, routines, ALL tables), hardened views, draft isolation & key-rename protection', async () => {
    const { client, db } = await createTestPg();
    try {
      await applyMigrations(client);
      await seedCoreFixtures(client, db);

      // Add a dummy pre-existing app-owned routine, sequence & table (simulates accidental PUBLIC grants)
      await client.exec(`
        CREATE TABLE public.dummy_preexisting_tbl (id text PRIMARY KEY);
        CREATE SEQUENCE public.dummy_preexisting_seq;
        CREATE FUNCTION public.dummy_leak_fn() RETURNS text LANGUAGE sql AS $$ SELECT 'leak'::text $$;
        GRANT EXECUTE ON FUNCTION public.dummy_leak_fn() TO PUBLIC;
      `);

      // Seed adversarial published, draft, future-dated, NULL-timestamp, scheduled, unpublished, pruned & media fixtures
      await client.query(
        `INSERT INTO content_items (id, content_type, slug, classification, section_visibility_json, seo_meta_json, status, current_published_revision_id, published_version_number)
         VALUES
           ('ci_pub', 'service', 'pub-service', 'ordinary', '{"pricing":false}'::jsonb, '{"title":"Live v2"}'::jsonb, 'draft', NULL, 2),
           ('ci_draft', 'service', 'draft-service', 'ordinary', '{}'::jsonb, '{}'::jsonb, 'draft', NULL, 0),
           ('ci_future', 'insight', 'future-insight', 'ordinary', '{}'::jsonb, '{}'::jsonb, 'draft', NULL, 1),
           ('ci_null_ts', 'insight', 'null-ts-insight', 'ordinary', '{}'::jsonb, '{}'::jsonb, 'draft', NULL, 1),
           ('ci_sched', 'insight', 'sched-insight', 'ordinary', '{}'::jsonb, '{}'::jsonb, 'draft', NULL, 1),
           ('ci_unpub', 'insight', 'unpub-insight', 'ordinary', '{}'::jsonb, '{}'::jsonb, 'draft', NULL, 1),
           ('ci_pruned', 'insight', 'pruned-insight', 'ordinary', '{}'::jsonb, '{}'::jsonb, 'draft', NULL, 1)`,
      );
      await client.query(
        `INSERT INTO content_revisions (id, content_item_id, revision_number, is_published_snapshot, body_ast_json, section_visibility_snapshot_json, seo_snapshot_json, payload_hash, author_id, published_at_utc, pruned_at_utc)
         VALUES
           ('rev_pub_cur', 'ci_pub', 2, true, '{"type":"doc","text":"live-v2"}'::jsonb, '{"pricing":false}'::jsonb, '{"title":"Frozen Live v2"}'::jsonb, $1, 'usr_cm_1', now() - interval '5 minutes', NULL),
           ('rev_pub_draft_v3', 'ci_pub', 3, false, '{"type":"doc","text":"UNAPPROVED-V3"}'::jsonb, '{"pricing":true}'::jsonb, '{"title":"UNAPPROVED V3"}'::jsonb, $2, 'usr_cm_1', NULL, NULL),
           ('rev_draft', 'ci_draft', 1, false, '{"type":"doc","text":"secret-draft"}'::jsonb, '{}'::jsonb, '{}'::jsonb, $2, 'usr_cm_1', NULL, NULL),
           ('rev_future', 'ci_future', 1, true, '{"type":"doc","text":"future-embargo"}'::jsonb, '{}'::jsonb, '{}'::jsonb, $3, 'usr_cm_1', now() + interval '1 hour', NULL),
           ('rev_null_ts', 'ci_null_ts', 1, true, '{"type":"doc","text":"missing-ts"}'::jsonb, '{}'::jsonb, '{}'::jsonb, $3, 'usr_cm_1', NULL, NULL),
           ('rev_sched', 'ci_sched', 1, true, '{"type":"doc","text":"scheduled"}'::jsonb, '{}'::jsonb, '{}'::jsonb, $3, 'usr_cm_1', now() + interval '1 day', NULL),
           ('rev_unpub', 'ci_unpub', 1, true, '{"type":"doc","text":"withdrawn"}'::jsonb, '{}'::jsonb, '{}'::jsonb, $3, 'usr_cm_1', now() - interval '2 days', NULL),
           ('rev_pruned', 'ci_pruned', 1, true, '{}'::jsonb, '{}'::jsonb, '{}'::jsonb, $4, 'usr_cm_1', now() - interval '3 days', now())`,
        [HASH_A, HASH_B, HASH_C, HASH_D],
      );
      await client.query(
        `UPDATE content_items SET status = 'published', current_published_revision_id = 'rev_pub_cur' WHERE id = 'ci_pub';`,
      );
      await client.query(
        `UPDATE content_items SET status = 'published', current_published_revision_id = 'rev_future' WHERE id = 'ci_future';`,
      );
      await client.query(
        `UPDATE content_items SET status = 'published', current_published_revision_id = 'rev_null_ts' WHERE id = 'ci_null_ts';`,
      );
      await client.query(
        `UPDATE content_items SET status = 'scheduled', current_published_revision_id = 'rev_sched' WHERE id = 'ci_sched';`,
      );
      await client.query(
        `UPDATE content_items SET status = 'unpublished', current_published_revision_id = 'rev_unpub' WHERE id = 'ci_unpub';`,
      );
      await client.query(
        `UPDATE content_items SET status = 'published', current_published_revision_id = 'rev_pruned' WHERE id = 'ci_pruned';`,
      );

      // Simulate unapproved mutable draft edits on ci_pub while v2 remains live
      await client.query(
        `UPDATE content_items
         SET section_visibility_json = '{"pricing":true,"draft_only":true}'::jsonb,
             seo_meta_json = '{"title":"UNAPPROVED DRAFT SEO LEAK"}'::jsonb
         WHERE id = 'ci_pub'`,
      );

      await client.query(
        `INSERT INTO media_assets (id, object_key, env_prefix, bucket_scope, media_kind, mime_type, byte_size, sha256_hash, visibility, status, uploaded_by_user_id)
         VALUES
           ('m_pub_live', 'test/live.webp', 'test', 'public_cdn', 'image', 'image/webp', 2048, $1, 'public', 'ready', 'usr_cm_1'),
           ('m_pub_draft_v3', 'test/draft-v3.webp', 'test', 'public_cdn', 'image', 'image/webp', 2048, $2, 'public', 'ready', 'usr_cm_1'),
           ('m_pub_future', 'test/future.webp', 'test', 'public_cdn', 'image', 'image/webp', 2048, $2, 'public', 'ready', 'usr_cm_1'),
           ('m_pub_null_ts', 'test/nullts.webp', 'test', 'public_cdn', 'image', 'image/webp', 2048, $2, 'public', 'ready', 'usr_cm_1'),
           ('m_pub_pruned', 'test/pruned.webp', 'test', 'public_cdn', 'image', 'image/webp', 2048, $2, 'public', 'ready', 'usr_cm_1'),
           ('m_pub_priv_bucket', 'test/privbucket.webp', 'test', 'private', 'image', 'image/webp', 2048, $3, 'public', 'ready', 'usr_cm_1'),
           ('m_priv_live', 'test/priv.pdf', 'test', 'public_cdn', 'pdf', 'application/pdf', 2048, $4, 'private', 'ready', 'usr_cm_1'),
           ('m_quarantined', 'test/quar.png', 'test', 'public_cdn', 'image', 'image/png', 2048, $4, 'public', 'quarantined', 'usr_cm_1')`,
        [HASH_A, HASH_B, HASH_C, HASH_D],
      );
      await client.query(
        `INSERT INTO content_media_refs (id, media_asset_id, content_item_id, revision_id, ref_role)
         VALUES
           ('cmr_live', 'm_pub_live', 'ci_pub', 'rev_pub_cur', 'cover'),
           ('cmr_draft_v3', 'm_pub_draft_v3', 'ci_pub', 'rev_pub_draft_v3', 'cover'),
           ('cmr_future', 'm_pub_future', 'ci_future', 'rev_future', 'cover'),
           ('cmr_null_ts', 'm_pub_null_ts', 'ci_null_ts', 'rev_null_ts', 'cover'),
           ('cmr_pruned', 'm_pub_pruned', 'ci_pruned', 'rev_pruned', 'cover'),
           ('cmr_privb', 'm_pub_priv_bucket', 'ci_pub', 'rev_pub_cur', 'body'),
           ('cmr_priv', 'm_priv_live', 'ci_pub', 'rev_pub_cur', 'document'),
           ('cmr_quar', 'm_quarantined', 'ci_pub', 'rev_pub_cur', 'og')`,
      );
      await client.query(
        `INSERT INTO legal_content_versions (
           id, content_item_id, version_label, effective_at_utc, body_ast_json,
           content_hash, approval_request_id, published_by_user_id
         ) VALUES ('lcv_priv', 'ci_pub', 'v1', now(), '{"type":"doc"}'::jsonb, $1, 'gov_req_legal_1', 'usr_dir_1')`,
        [HASH_A],
      );

      // Seed benign app setting for key-renaming attack tests
      await client.query(
        `INSERT INTO app_settings (key, value_json, description, is_protected)
         VALUES ('test.benign', '{"ok":true}'::jsonb, 'Benign test setting', false)`,
      );

      // Attach dummy inherited parent role before executing both scripts twice
      await client.exec(`CREATE ROLE dummy_elevated_parent NOLOGIN`);
      await client.exec(`CREATE ROLE arovyannt_runtime_test LOGIN`);
      await client.exec(`CREATE ROLE arovyannt_public_reader_test LOGIN`);
      await client.exec(`GRANT dummy_elevated_parent TO arovyannt_runtime_test`);
      await client.exec(`GRANT dummy_elevated_parent TO arovyannt_public_reader_test`);

      const runtimeGrantsSql = preparePsqlFileForPglite(
        path.resolve(process.cwd(), 'packages/db/sql/roles-and-grants.sql'),
        { runtime_role: 'arovyannt_runtime_test' },
      );
      const readerGrantsSql = preparePsqlFileForPglite(
        path.resolve(process.cwd(), 'packages/db/sql/public-reader-grants.sql'),
        { public_reader_role: 'arovyannt_public_reader_test' },
      );

      await client.exec(runtimeGrantsSql);
      await client.exec(readerGrantsSql);
      // Reverse-order second run verifies order independence & idempotency
      await client.exec(readerGrantsSql);
      await client.exec(runtimeGrantsSql);

      // Verify future default ACLs (new table, sequence & routine created AFTER grants)
      await client.exec(`
        CREATE TABLE public.future_app_tbl (id text PRIMARY KEY);
        CREATE SEQUENCE public.future_app_seq;
        CREATE FUNCTION public.future_app_fn() RETURNS text LANGUAGE sql AS $$ SELECT 'future'::text $$;
      `);

      // Verify zero elevated flags & zero memberships
      for (const roleName of ['arovyannt_runtime_test', 'arovyannt_public_reader_test']) {
        const flags = await client.query<{
          rolsuper: boolean;
          rolinherit: boolean;
          rolcreatedb: boolean;
          rolcreaterole: boolean;
          rolbypassrls: boolean;
          rolreplication: boolean;
        }>(
          `SELECT rolsuper, rolinherit, rolcreatedb, rolcreaterole, rolbypassrls, rolreplication
           FROM pg_roles WHERE rolname = $1`,
          [roleName],
        );
        expect(flags.rows[0]).toEqual({
          rolsuper: false,
          rolinherit: false,
          rolcreatedb: false,
          rolcreaterole: false,
          rolbypassrls: false,
          rolreplication: false,
        });
        const memberships = await client.query<{ cnt: string }>(
          `SELECT count(*)::text AS cnt FROM pg_auth_members m JOIN pg_roles u ON u.oid = m.member WHERE u.rolname = $1`,
          [roleName],
        );
        expect(Number(memberships.rows[0]?.cnt)).toBe(0);
      }

      // Dynamic exhaustive effective-privilege audit over ALL public base tables (incl. dummy + future)
      const allBaseTables = await client.query<{ relname: string }>(
        `SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') ORDER BY c.relname`,
      );
      expect(allBaseTables.rows.length).toBeGreaterThanOrEqual(46); // 44 + dummy + future

      for (const row of allBaseTables.rows) {
        const priv = await client.query<{ any_priv: boolean }>(
          `SELECT (
             has_table_privilege('arovyannt_public_reader_test', format('public.%I', $1::text), 'SELECT') OR
             has_table_privilege('arovyannt_public_reader_test', format('public.%I', $1::text), 'INSERT') OR
             has_table_privilege('arovyannt_public_reader_test', format('public.%I', $1::text), 'UPDATE') OR
             has_table_privilege('arovyannt_public_reader_test', format('public.%I', $1::text), 'DELETE') OR
             has_table_privilege('arovyannt_public_reader_test', format('public.%I', $1::text), 'TRUNCATE') OR
             has_table_privilege('arovyannt_public_reader_test', format('public.%I', $1::text), 'REFERENCES') OR
             has_table_privilege('arovyannt_public_reader_test', format('public.%I', $1::text), 'TRIGGER')
           ) AS any_priv`,
          [row.relname],
        );
        expect(priv.rows[0]?.any_priv, `reader priv on ${row.relname}`).toBe(false);
      }

      // Dynamic routine audit across ALL app-owned routines in public (incl. dummy + future)
      const readerRoutines = await client.query<{ proname: string; can_exec: boolean }>(
        `SELECT p.proname, has_function_privilege('arovyannt_public_reader_test', p.oid, 'EXECUTE') AS can_exec
         FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public'
           AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
         ORDER BY p.proname`,
      );
      expect(readerRoutines.rows.filter((r) => r.can_exec).map((r) => r.proname)).toEqual([
        'get_db_env_marker',
      ]);

      const runtimeRoutines = await client.query<{ proname: string; can_exec: boolean }>(
        `SELECT p.proname, has_function_privilege('arovyannt_runtime_test', p.oid, 'EXECUTE') AS can_exec
         FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public'
           AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')`,
      );
      expect(runtimeRoutines.rows.filter((r) => r.can_exec)).toEqual([]);

      // Sequences audit (dummy + future)
      for (const seq of ['dummy_preexisting_seq', 'future_app_seq']) {
        const sp = await client.query<{ r: boolean; rt: boolean }>(
          `SELECT has_sequence_privilege('arovyannt_public_reader_test', format('public.%I', $1::text), 'USAGE,SELECT,UPDATE') AS r,
                  has_sequence_privilege('arovyannt_runtime_test', format('public.%I', $1::text), 'USAGE,SELECT,UPDATE') AS rt`,
          [seq],
        );
        expect(sp.rows[0]).toEqual({ r: false, rt: false });
      }

      // --- Public Reader Role Checks (`apps/web`) ---
      await client.exec(`SET ROLE arovyannt_public_reader_test`);
      expect((await client.query<{ u: string }>(`SELECT current_user AS u`)).rows[0]?.u).toBe(
        'arovyannt_public_reader_test',
      );

      // Exact column allowlist & draft metadata isolation
      const pubContent = await client.query<Record<string, unknown>>(
        `SELECT * FROM public.public_published_content_v`,
      );
      expect(pubContent.rows).toHaveLength(1);
      expect(Object.keys(pubContent.rows[0] ?? {}).sort()).toEqual([
        'body_ast_json',
        'classification',
        'content_item_id',
        'content_type',
        'payload_hash',
        'published_at_utc',
        'published_version_number',
        'revision_id',
        'revision_number',
        'section_visibility_json',
        'seo_meta_json',
        'slug',
      ]);
      expect(pubContent.rows[0]?.content_item_id).toBe('ci_pub');
      expect(pubContent.rows[0]?.revision_id).toBe('rev_pub_cur');
      expect(pubContent.rows[0]?.seo_meta_json).toEqual({ title: 'Frozen Live v2' });
      expect(pubContent.rows[0]?.section_visibility_json).toEqual({ pricing: false });

      const pubMedia = await client.query<Record<string, unknown>>(
        `SELECT * FROM public.public_published_media_v`,
      );
      expect(pubMedia.rows).toHaveLength(1);
      expect(Object.keys(pubMedia.rows[0] ?? {}).sort()).toEqual([
        'alt_text',
        'bucket_scope',
        'byte_size',
        'caption',
        'height',
        'media_asset_id',
        'media_kind',
        'mime_type',
        'object_key',
        'sha256_hash',
        'width',
      ]);
      expect(pubMedia.rows[0]?.media_asset_id).toBe('m_pub_live');

      expect(
        (await client.query<{ marker: string }>(`SELECT public.get_db_env_marker() AS marker`))
          .rows[0]?.marker,
      ).toBe('test');

      // Attempt SELECT on EVERY single base table in public as public reader
      for (const row of allBaseTables.rows) {
        await expect(client.query(`SELECT 1 FROM public.${row.relname} LIMIT 1`)).rejects.toThrow(
          /permission denied/i,
        );
      }

      // Denied routines (dummy + future + triggers), DDL, and view writes
      await expect(client.query(`SELECT public.dummy_leak_fn()`)).rejects.toThrow(
        /permission denied/i,
      );
      await expect(client.query(`SELECT public.future_app_fn()`)).rejects.toThrow(
        /permission denied/i,
      );
      await expect(client.exec(`CREATE TABLE public.bad_reader_tbl (id text)`)).rejects.toThrow();
      await expect(client.exec(`DELETE FROM public.public_published_content_v`)).rejects.toThrow();
      await client.exec(`RESET ROLE`);

      // --- Runtime Role Checks (`apps/admin`) ---
      await client.exec(`SET ROLE arovyannt_runtime_test`);
      expect((await client.query<{ u: string }>(`SELECT current_user AS u`)).rows[0]?.u).toBe(
        'arovyannt_runtime_test',
      );

      // Ordinary M05 CRUD + legal archive SELECT/INSERT still work cleanly
      await client.query(
        `INSERT INTO content_items (id, content_type, slug, classification, status)
         VALUES ('ci_rt', 'service', 'rt-test', 'ordinary', 'draft')`,
      );
      await client.query(`UPDATE content_items SET status = 'archived' WHERE id = 'ci_rt'`);
      await client.query(`DELETE FROM content_items WHERE id = 'ci_rt'`);
      await client.query(
        `INSERT INTO legal_content_versions (
           id, content_item_id, version_label, effective_at_utc, body_ast_json,
           content_hash, approval_request_id, published_by_user_id
         ) VALUES ('lcv_rt', 'ci_pub', 'v2', now(), '{"type":"doc"}'::jsonb, $1, 'gov_req_legal_1', 'usr_dir_1')`,
        [HASH_B],
      );

      // Benign app setting rename still works (triggers fire cleanly without caller EXECUTE)
      await client.query(`UPDATE app_settings SET key = 'test.benign2' WHERE key = 'test.benign'`);

      // Key-renaming attacks & direct mutations on protected settings MUST fail
      for (const stmt of [
        `UPDATE app_settings SET key = 'environment.identity' WHERE key = 'test.benign2'`,
        `UPDATE app_settings SET key = 'security.session_policy' WHERE key = 'test.benign2'`,
        `UPDATE app_settings SET key = 'renamed.env' WHERE key = 'environment.identity'`,
        `UPDATE app_settings SET key = 'renamed.policy' WHERE key = 'security.session_policy'`,
        `UPDATE app_settings SET value_json = '{"appEnv":"production"}'::jsonb WHERE key = 'environment.identity'`,
        `UPDATE app_settings SET value_json = '{}'::jsonb WHERE key = 'security.session_policy'`,
        `DELETE FROM app_settings WHERE key = 'environment.identity'`,
        `DELETE FROM app_settings WHERE key = 'security.session_policy'`,
        `UPDATE legal_content_versions SET version_label = 'tampered' WHERE id = 'lcv_rt'`,
        `DELETE FROM legal_content_versions WHERE id = 'lcv_rt'`,
        `TRUNCATE TABLE legal_content_versions`,
        `UPDATE audit_events SET outcome = 'failure' WHERE id = 'aud_m04_1'`,
        `DELETE FROM audit_events WHERE id = 'aud_m04_1'`,
        `TRUNCATE TABLE audit_events`,
        `TRUNCATE TABLE audit_revisions`,
        `CREATE TABLE public.bad_rt_tbl (id text)`,
        `SELECT public.get_db_env_marker()`,
        `SELECT public.dummy_leak_fn()`,
        `SELECT public.future_app_fn()`,
        `SELECT 1 FROM public.future_app_tbl LIMIT 1`,
      ]) {
        await expect(client.exec(stmt)).rejects.toThrow();
      }
      await client.exec(`RESET ROLE`);

      // Owner cannot rename or delete environment.identity either
      await expect(
        client.exec(
          `UPDATE app_settings SET key = 'renamed.env' WHERE key = 'environment.identity'`,
        ),
      ).rejects.toThrow(/cannot be renamed/i);
      await expect(
        client.exec(`DELETE FROM app_settings WHERE key = 'environment.identity'`),
      ).rejects.toThrow(/cannot be deleted/i);

      // Defense-in-depth trigger test on legal_content_versions even if mis-granted
      await client.exec(
        `GRANT UPDATE, DELETE, TRUNCATE ON TABLE public.legal_content_versions TO arovyannt_runtime_test`,
      );
      await client.exec(`SET ROLE arovyannt_runtime_test`);
      await expect(
        client.exec(
          `UPDATE legal_content_versions SET version_label = 'hacked' WHERE id = 'lcv_rt'`,
        ),
      ).rejects.toThrow(/Runtime-immutable archive/i);
      await expect(
        client.exec(`DELETE FROM legal_content_versions WHERE id = 'lcv_rt'`),
      ).rejects.toThrow(/Runtime-immutable archive/i);
      await expect(client.exec(`TRUNCATE TABLE legal_content_versions`)).rejects.toThrow(
        /Runtime-immutable archive/i,
      );
      await client.exec(`RESET ROLE`);
      await client.exec(
        `REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.legal_content_versions FROM arovyannt_runtime_test`,
      );

      // Terminal session-authorization escalation check (single-user PGlite)
      await client.exec(`SET SESSION AUTHORIZATION arovyannt_public_reader_test`);
      await expect(client.exec(`SET ROLE arovyannt_runtime_test`)).rejects.toThrow(
        /permission denied/i,
      );
    } finally {
      await client.close();
    }
  });
});
