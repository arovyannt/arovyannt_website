import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { asc, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { canonicalJson, recordAuditEvent, sha256Hex } from '@arovyannt/auth';
import {
  auditEvents,
  governancePolicies,
  seedDatabase,
  userPermissions,
  userRoles,
  users,
  type AppDb,
} from '@arovyannt/db';
import * as schema from '@arovyannt/db/schema';

function preparePsqlFileForPglite(filePath: string, vars: Record<string, string>): string {
  let sqlText = fs.readFileSync(filePath, 'utf8');
  sqlText = sqlText.replace(/\\if\s+:\{\?[^}]+\}[\s\S]*?\\endif/gm, '');
  for (const [varName, value] of Object.entries(vars)) {
    sqlText = sqlText.replace(
      new RegExp(
        `SELECT format\\('CREATE ROLE %I NOINHERIT LOGIN', :'${varName}'\\)\\s*WHERE NOT EXISTS \\(SELECT 1 FROM pg_roles WHERE rolname = :'${varName}'\\) \\\\gexec`,
      ),
      () =>
        `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${value}') THEN EXECUTE format('CREATE ROLE %I NOINHERIT LOGIN', '${value}'); END IF; END $$;`,
    );
    sqlText = sqlText.replaceAll(`:'${varName}'`, `'${value}'`);
    sqlText = sqlText.replaceAll(`:"${varName}"`, `"${value}"`);
  }
  return sqlText;
}

async function createMigratedPglite() {
  const client = new PGlite();
  await client.waitReady;
  const dir = path.resolve(process.cwd(), 'packages/db/drizzle');
  for (const file of fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    const raw = fs.readFileSync(path.join(dir, file), 'utf8');
    for (const stmt of raw
      .split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter(Boolean)) {
      await client.exec(stmt);
    }
  }
  const db = drizzlePglite(client, { schema }) as unknown as AppDb;
  await seedDatabase(db, { appEnv: 'test' });
  return { client, db };
}

function assertLinearVerifiedChain(rows: Array<typeof auditEvents.$inferSelect>) {
  expect(rows.length).toBeGreaterThan(0);
  const byHash = new Map<string, typeof auditEvents.$inferSelect>();
  const prevCounts = new Map<string, number>();
  let genesisCount = 0;

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]!;
    expect(byHash.has(r.eventHash)).toBe(false);
    byHash.set(r.eventHash, r);

    if (r.previousEventHash === null) {
      genesisCount += 1;
      expect(i).toBe(0);
    } else {
      prevCounts.set(r.previousEventHash, (prevCounts.get(r.previousEventHash) ?? 0) + 1);
      expect(prevCounts.get(r.previousEventHash)).toBe(1);
      expect(r.previousEventHash).toBe(rows[i - 1]!.eventHash);
    }

    if (i > 0) {
      expect(r.occurredAtUtc.getTime()).toBeGreaterThan(rows[i - 1]!.occurredAtUtc.getTime());
    }

    const recomputed = sha256Hex(
      canonicalJson({
        id: r.id,
        occurredAtUtc: r.occurredAtUtc.toISOString(),
        actorId: r.actorId,
        actorRole: r.actorRole,
        category: r.category,
        action: r.action,
        outcome: r.outcome,
        entityType: r.entityType ?? null,
        entityId: r.entityId ?? null,
        revision: r.revision ?? null,
        correlationId: r.correlationId,
        changedFields: r.changedFieldsJson ?? [],
        referenceHash: r.referenceHash ?? null,
        previousEventHash: r.previousEventHash ?? null,
      }),
    );
    expect(r.eventHash).toBe(recomputed);
  }

  expect(genesisCount).toBe(1);
  const heads = rows.filter((r) => !prevCounts.has(r.eventHash));
  expect(heads).toHaveLength(1);
  expect(heads[0]!.id).toBe(rows[rows.length - 1]!.id);
}

describe('Audit hash-chain integrity & RBAC catalogue least privilege', () => {
  it('enforces strictly monotonic linear chains across rapid bursts, nested tx commits, rollbacks & DB unique constraints', async () => {
    const { client, db } = await createMigratedPglite();
    try {
      // 1. Rapid burst of 25 events (guarantees many sub-millisecond wall-clock collisions).
      for (let i = 0; i < 25; i++) {
        await recordAuditEvent(db, {
          actorId: 'u_burst',
          actorRole: 'director',
          category: 'governance',
          action: `burst.${i}`,
          outcome: i % 3 === 0 ? 'denied' : 'success',
        });
      }

      // 2. Sequential events inside one committed transaction.
      await db.transaction(async (rawTx) => {
        const tx = rawTx as unknown as AppDb;
        await recordAuditEvent(tx, {
          actorId: 'u_tx',
          actorRole: 'director',
          category: 'governance',
          action: 'tx.step1',
          outcome: 'success',
        });
        await recordAuditEvent(tx, {
          actorId: 'u_tx',
          actorRole: 'director',
          category: 'governance',
          action: 'tx.step2',
          outcome: 'success',
        });
      });

      const beforeRollback = await db
        .select()
        .from(auditEvents)
        .orderBy(asc(auditEvents.occurredAtUtc), asc(auditEvents.id));
      expect(beforeRollback).toHaveLength(27);
      const headBeforeRollback = beforeRollback[beforeRollback.length - 1]!.eventHash;

      // 3. Rolled-back transaction must NOT leave an audit row or advance the chain head.
      await expect(
        db.transaction(async (rawTx) => {
          const tx = rawTx as unknown as AppDb;
          await recordAuditEvent(tx, {
            actorId: 'u_rb',
            actorRole: 'director',
            category: 'governance',
            action: 'tx.rollback',
            outcome: 'denied',
          });
          throw new Error('INTENTIONAL_ROLLBACK');
        }),
      ).rejects.toThrow('INTENTIONAL_ROLLBACK');

      await recordAuditEvent(db, {
        actorId: 'u_after',
        actorRole: 'director',
        category: 'governance',
        action: 'tx.after_rollback',
        outcome: 'success',
      });

      const rows = await db
        .select()
        .from(auditEvents)
        .orderBy(asc(auditEvents.occurredAtUtc), asc(auditEvents.id));
      expect(rows).toHaveLength(28);
      expect(rows[27]!.previousEventHash).toBe(headBeforeRollback);
      assertLinearVerifiedChain(rows);

      // 4. DB-level unique indexes reject direct second genesis or forked predecessor inserts.
      await expect(
        client.exec(
          `INSERT INTO public.audit_events (id, actor_id, actor_role, category, action, outcome, correlation_id, previous_event_hash, event_hash)
           VALUES ('aud_dup_gen', 'u', 'director', 'system', 'bad.gen', 'success', 'corr1', NULL, 'hash_dup_gen')`,
        ),
      ).rejects.toThrow();
      await expect(
        client.exec(
          `INSERT INTO public.audit_events (id, actor_id, actor_role, category, action, outcome, correlation_id, previous_event_hash, event_hash)
           VALUES ('aud_dup_prev', 'u', 'director', 'system', 'bad.fork', 'success', 'corr2', '${rows[0]!.eventHash}', 'hash_dup_prev')`,
        ),
      ).rejects.toThrow();
    } finally {
      await client.close();
    }
  });

  it('restricts runtime role to SELECT-only on roles/permissions/role_permissions while keeping legitimate writes intact', async () => {
    const { client, db } = await createMigratedPglite();
    try {
      await db.insert(users).values({
        id: 'u_rbac_test',
        name: 'RBAC Test',
        email: 'rbac@test.arovyannt.invalid',
        status: 'active',
      });

      await client.exec(
        preparePsqlFileForPglite(
          path.resolve(process.cwd(), 'packages/db/sql/roles-and-grants.sql'),
          {
            runtime_role: 'arovyannt_runtime_b2sec',
          },
        ),
      );

      // Runtime role can read RBAC catalogues, cannot INSERT/UPDATE/DELETE/TRUNCATE them.
      await client.exec('BEGIN; SET LOCAL ROLE arovyannt_runtime_b2sec;');
      const rCnt = await client.query<{ cnt: string }>(
        'SELECT count(*)::text AS cnt FROM public.permissions',
      );
      expect(Number(rCnt.rows[0]?.cnt)).toBe(44);
      const rpCnt = await client.query<{ cnt: string }>(
        'SELECT count(*)::text AS cnt FROM public.role_permissions',
      );
      expect(Number(rpCnt.rows[0]?.cnt)).toBe(115);
      await client.exec('COMMIT;');

      for (const stmt of [
        `INSERT INTO public.roles (key, label, description, is_system) VALUES ('evil', 'Evil', 'x', false)`,
        `UPDATE public.roles SET label = 'Tampered' WHERE key = 'viewer'`,
        `DELETE FROM public.roles WHERE key = 'viewer'`,
        `TRUNCATE TABLE public.roles`,
        `INSERT INTO public.permissions (key, label, category, description) VALUES ('evil:x', 'x', 'x', 'x')`,
        `UPDATE public.permissions SET label = 'Tampered' WHERE key = 'content:read'`,
        `DELETE FROM public.permissions WHERE key = 'content:read'`,
        `TRUNCATE TABLE public.permissions`,
        `INSERT INTO public.role_permissions (role_key, permission_key) VALUES ('viewer', 'audit:events:read')`,
        `UPDATE public.role_permissions SET permission_key = 'audit:events:read' WHERE role_key = 'viewer'`,
        `DELETE FROM public.role_permissions WHERE role_key = 'viewer'`,
        `TRUNCATE TABLE public.role_permissions`,
      ]) {
        await client.exec('BEGIN; SET LOCAL ROLE arovyannt_runtime_b2sec;');
        await expect(client.exec(stmt)).rejects.toThrow(/permission denied/i);
        await client.exec('ROLLBACK;');
      }

      // Legitimate runtime writes to user_roles, user_permissions, governance_policies still succeed.
      await client.exec('BEGIN; SET LOCAL ROLE arovyannt_runtime_b2sec;');
      await client.exec(
        `INSERT INTO public.user_roles (user_id, role_key) VALUES ('u_rbac_test', 'viewer')`,
      );
      await client.exec(
        `INSERT INTO public.user_permissions (user_id, permission_key, effect, reason) VALUES ('u_rbac_test', 'audit:events:read', 'deny', 'test deny')`,
      );
      await client.exec(
        `UPDATE public.governance_policies SET is_enabled = false WHERE key = 'github.peer_review_policy'`,
      );
      await client.exec('COMMIT;');

      const ur = await db.select().from(userRoles).where(eq(userRoles.userId, 'u_rbac_test'));
      const up = await db
        .select()
        .from(userPermissions)
        .where(eq(userPermissions.userId, 'u_rbac_test'));
      const gp = await db
        .select()
        .from(governancePolicies)
        .where(eq(governancePolicies.key, 'github.peer_review_policy'));
      expect(ur).toHaveLength(1);
      expect(up).toHaveLength(1);
      expect(gp[0]?.isEnabled).toBe(false);
    } finally {
      await client.close();
    }
  });
});
