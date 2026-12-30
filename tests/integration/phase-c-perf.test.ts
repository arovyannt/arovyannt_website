import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  beginTotpEnrollment,
  completeMfaChallenge,
  computeTotpAtStep,
  countUnreadNotificationsForUser,
  createServerSession,
  enqueueNotification,
  evaluateAdminSession,
  finalizeTotpEnrollment,
  getEffectivePermissions,
  listNotificationsForUser,
  regenerateRecoveryCodes,
  type ActorContext,
  type SessionGuardResult,
} from '@arovyannt/auth';
import {
  auditEvents,
  emailAllowlist,
  mfaRecoveryCodes,
  notificationRecipients,
  seedDatabase,
  sessions,
  userPermissions,
  userRoles,
  users,
  type AppDb,
} from '@arovyannt/db';
import * as schema from '@arovyannt/db/schema';

vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({ get: () => undefined })),
}));
vi.mock('next/server', () => ({
  NextResponse: { json: vi.fn() },
}));

import { assertGuardAccess } from '../../apps/admin/src/lib/admin-context';

interface TrackedDb {
  db: AppDb;
  queries: string[];
  resetQueries: () => void;
  close: () => Promise<void>;
}

async function createTrackedDb(): Promise<TrackedDb> {
  const client = new PGlite();
  await client.waitReady;

  const queries: string[] = [];
  const db = drizzlePglite(client, {
    schema,
    logger: {
      logQuery(query) {
        queries.push(query);
      },
    },
  }) as unknown as AppDb;

  const migDir = path.resolve(process.cwd(), 'packages/db/drizzle');
  const files = fs
    .readdirSync(migDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const file of files) {
    const raw = fs.readFileSync(path.join(migDir, file), 'utf8');
    for (const stmt of raw
      .split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter(Boolean)) {
      await db.execute(sql.raw(stmt));
    }
  }
  await seedDatabase(db, { appEnv: 'test', includeSyntheticAllowlist: false });
  queries.length = 0;

  return {
    db,
    queries,
    resetQueries: () => {
      queries.length = 0;
    },
    close: async () => {
      await client.close();
    },
  };
}

async function seedUser(
  db: AppDb,
  opts: {
    id: string;
    email: string;
    roleKey: 'super_administrator' | 'director' | 'administrator' | 'content_manager' | 'viewer';
    twoFactorEnabled?: boolean;
  },
) {
  await db.insert(emailAllowlist).values({
    id: `allow_${opts.id}`,
    email: opts.email,
    status: 'allowed',
    roleKey: opts.roleKey,
    note: 'Phase C test',
  });
  await db.insert(users).values({
    id: opts.id,
    name: `User ${opts.id}`,
    email: opts.email,
    emailVerified: true,
    status: 'active',
    twoFactorEnabled: opts.twoFactorEnabled ?? false,
  });
  await db.insert(userRoles).values({
    userId: opts.id,
    roleKey: opts.roleKey,
    grantedByUserId: opts.id,
  });
}

describe('Phase C targeted performance & security regression coverage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('batches recovery-code inserts atomically across enrollment and regeneration while preserving single-use hashing', async () => {
    const t = await createTrackedDb();
    try {
      await seedUser(t.db, {
        id: 'usr_rc',
        email: 'rc@test.arovyannt.invalid',
        roleKey: 'administrator',
      });
      const ses = await createServerSession(t.db, 'usr_rc', {
        mfaVerified: false,
        userAgent: 'vitest',
      });

      const enroll = await beginTotpEnrollment(t.db, 'usr_rc', 'rc@test.arovyannt.invalid');
      const nowMs = Date.now();
      const validCode = computeTotpAtStep(enroll.secretBase32, Math.floor(nowMs / 30_000));

      t.resetQueries();
      const { recoveryCodes: initialCodes } = await finalizeTotpEnrollment(
        t.db,
        'usr_rc',
        ses.sessionId,
        validCode,
      );
      const enrollRcInserts = t.queries.filter((q) =>
        /insert into\s+"?mfa_recovery_codes"?/i.test(q),
      );
      expect(enrollRcInserts).toHaveLength(1);
      expect(initialCodes).toHaveLength(10);
      expect(new Set(initialCodes).size).toBe(10);

      const initialRows = await t.db
        .select()
        .from(mfaRecoveryCodes)
        .where(eq(mfaRecoveryCodes.userId, 'usr_rc'));
      expect(initialRows).toHaveLength(10);
      expect(new Set(initialRows.map((r) => r.codeHash)).size).toBe(10);

      // Regenerate replaces old codes atomically in 1 batched INSERT.
      t.resetQueries();
      const { recoveryCodes: nextCodes } = await regenerateRecoveryCodes(t.db, 'usr_rc');
      const regenRcInserts = t.queries.filter((q) =>
        /insert into\s+"?mfa_recovery_codes"?/i.test(q),
      );
      expect(regenRcInserts).toHaveLength(1);
      expect(nextCodes).toHaveLength(10);
      expect(nextCodes.some((c) => initialCodes.includes(c))).toBe(false);

      // Old recovery code is rejected.
      await expect(
        completeMfaChallenge(t.db, 'usr_rc', ses.sessionId, initialCodes[0]!, 'recovery'),
      ).rejects.toThrow();

      // New recovery code succeeds once and replay is rejected.
      await completeMfaChallenge(t.db, 'usr_rc', ses.sessionId, nextCodes[0]!, 'recovery');
      await expect(
        completeMfaChallenge(t.db, 'usr_rc', ses.sessionId, nextCodes[0]!, 'recovery'),
      ).rejects.toThrow();
    } finally {
      await t.close();
    }
  });

  it('computes unread notification count in 1 read-only query with orphan exclusion matching listNotificationsForUser', async () => {
    const t = await createTrackedDb();
    try {
      await seedUser(t.db, {
        id: 'usr_notif',
        email: 'notif@test.arovyannt.invalid',
        roleKey: 'director',
        twoFactorEnabled: true,
      });

      // 1) Valid unread notification with null recipientUserId (verifies zero write-backfill in count query).
      await enqueueNotification(t.db, {
        dedupKey: 'c-notif-valid-unread',
        templateKey: 'system.info',
        title: 'Valid unread alert',
        body: 'Safe body',
        channels: ['in_app'],
        recipients: [{ userId: null, email: 'notif@test.arovyannt.invalid' }],
      });
      // 2) Orphaned approval_request notification pointing to missing request ID (must be excluded).
      await enqueueNotification(t.db, {
        dedupKey: 'c-notif-orphan',
        templateKey: 'governance.requested',
        title: 'Orphan alert',
        body: 'Missing approval row',
        resourceType: 'approval_request',
        resourceId: 'gov_does_not_exist',
        channels: ['in_app'],
        recipients: [{ userId: 'usr_notif', email: 'notif@test.arovyannt.invalid' }],
      });
      // 3) Read notification (must not count).
      const readEvt = await enqueueNotification(t.db, {
        dedupKey: 'c-notif-read',
        templateKey: 'system.info',
        title: 'Already read alert',
        body: 'Read body',
        channels: ['in_app'],
        recipients: [{ userId: 'usr_notif', email: 'notif@test.arovyannt.invalid' }],
      });
      const [readRec] = await t.db
        .select({ id: notificationRecipients.id })
        .from(notificationRecipients)
        .innerJoin(
          schema.notificationEvents,
          eq(notificationRecipients.notificationEventId, schema.notificationEvents.id),
        )
        .where(eq(schema.notificationEvents.eventId, readEvt.eventId))
        .limit(1);
      expect(readRec).toBeDefined();
      await t.db
        .update(notificationRecipients)
        .set({ readAtUtc: new Date() })
        .where(eq(notificationRecipients.id, readRec!.id));

      // 4) Other user's unread alert (must not count).
      await enqueueNotification(t.db, {
        dedupKey: 'c-notif-other',
        templateKey: 'system.info',
        title: 'Other user alert',
        body: 'Not for notif user',
        channels: ['in_app'],
        recipients: [{ userId: null, email: 'other@test.arovyannt.invalid' }],
      });

      t.resetQueries();
      const count = await countUnreadNotificationsForUser(t.db, 'NOTIF@test.arovyannt.invalid');
      const countQueries = [...t.queries];
      expect(count).toBe(1);
      expect(countQueries).toHaveLength(1);
      expect(countQueries.some((q) => /^(insert|update|delete)/i.test(q.trim()))).toBe(false);

      // Confirm zero lazy write-backfill happened during count query (the valid unread row still has null recipientUserId).
      const [afterCountRow] = await t.db
        .select({ recipientUserId: notificationRecipients.recipientUserId })
        .from(notificationRecipients)
        .innerJoin(
          schema.notificationEvents,
          eq(notificationRecipients.notificationEventId, schema.notificationEvents.id),
        )
        .where(eq(schema.notificationEvents.dedupKey, 'c-notif-valid-unread'));
      expect(afterCountRow?.recipientUserId).toBeNull();

      // Exact parity with full inbox listing (which only excludes orphan).
      const inbox = await listNotificationsForUser(
        t.db,
        'usr_notif',
        'notif@test.arovyannt.invalid',
      );
      expect(inbox.unreadCount).toBe(count);
    } finally {
      await t.close();
    }
  });

  it('evaluates session via single JOIN, honors deny precedence, revocation, lock, D-35 tiers, and lowers query count', async () => {
    const t = await createTrackedDb();
    try {
      await seedUser(t.db, {
        id: 'usr_eval',
        email: 'eval@test.arovyannt.invalid',
        roleKey: 'administrator',
        twoFactorEnabled: true,
      });

      // Explicit grant + explicit deny (deny must ALWAYS win).
      await t.db.insert(userPermissions).values([
        {
          userId: 'usr_eval',
          permissionKey: 'audit:events:export',
          effect: 'grant',
          grantedByUserId: 'usr_eval',
          reason: 'test grant',
        },
        {
          userId: 'usr_eval',
          permissionKey: 'access:invitations:manage',
          effect: 'deny',
          grantedByUserId: 'usr_eval',
          reason: 'test deny',
        },
      ]);

      const perms = await getEffectivePermissions(t.db, 'usr_eval', ['administrator']);
      expect(perms.has('audit:events:export')).toBe(true);
      expect(perms.has('access:invitations:manage')).toBe(false);

      const nowMs = Date.now();
      const ses = await createServerSession(t.db, 'usr_eval', {
        mfaVerified: true,
        userAgent: 'vitest',
      });

      // Place session at 10m post-MFA: routine (40m) fresh, critical (5m) stale.
      await t.db
        .update(sessions)
        .set({
          mfaVerifiedAt: new Date(nowMs - 10 * 60_000),
          freshUntil: new Date(nowMs + 30 * 60_000),
          lastActiveAt: new Date(nowMs - 60_000),
        })
        .where(eq(sessions.id, ses.sessionId));

      t.resetQueries();
      const guardTouch = await evaluateAdminSession(t.db, ses.rawToken, {
        touchActivity: true,
        nowMs,
      });
      const touchQueryCount = t.queries.length;

      t.resetQueries();
      const guardNoTouch = await evaluateAdminSession(t.db, ses.rawToken, {
        touchActivity: false,
        nowMs,
      });
      const noTouchQueryCount = t.queries.length;

      expect(guardTouch.status).toBe('ok');
      expect(guardTouch.isRoutineFresh).toBe(true);
      expect(guardTouch.isCriticalFresh).toBe(false);
      expect(guardTouch.isFresh).toBe(false);
      expect(guardTouch.permissions?.has('access:invitations:manage')).toBe(false);
      expect(guardTouch.permissions?.has('audit:events:export')).toBe(true);
      expect(guardNoTouch.status).toBe('ok');

      // Exact measured counts: 1 JOIN + 1 policy + 1 roles + 1 role_permissions + 1 user_permissions
      // (+ 2 parallel activity updates when touchActivity=true).
      expect(noTouchQueryCount).toBe(5);
      expect(touchQueryCount).toBe(7);

      // assertGuardAccess: routine op succeeds; critical/unclassified/missing-permission fail closed with 403.
      const actor: ActorContext = {
        userId: 'usr_eval',
        email: 'eval@test.arovyannt.invalid',
        role: 'administrator',
        correlationId: 'corr-phase-c-test',
      };
      await expect(
        assertGuardAccess(t.db, guardTouch, actor, {
          permission: 'access:users:read',
          operationKey: 'access.invitation.create',
        }),
      ).resolves.toBeUndefined();

      await expect(
        assertGuardAccess(t.db, guardTouch, actor, {
          permission: 'access:users:read',
          operationKey: 'access.allowlist.director',
        }),
      ).rejects.toMatchObject({ statusCode: 403 });

      await expect(
        assertGuardAccess(t.db, guardTouch, actor, {
          permission: 'access:users:read',
          operationKey: 'unclassified.future.op',
        }),
      ).rejects.toMatchObject({ statusCode: 403 });

      await expect(
        assertGuardAccess(t.db, guardTouch, actor, {
          permission: 'access:users:read',
          requireFresh: true,
        }),
      ).rejects.toMatchObject({ statusCode: 403 });

      // Missing permission (explicitly denied) triggers 403 AND audit record.
      await expect(
        assertGuardAccess(t.db, guardTouch, actor, {
          permission: 'access:invitations:manage',
          operationKey: 'access.invitation.create',
        }),
      ).rejects.toMatchObject({ statusCode: 403 });

      const deniedAudits = await t.db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.action, 'rbac.permission_denied'));
      expect(deniedAudits.length).toBeGreaterThanOrEqual(1);

      // Missing `guard.permissions` fails closed via DB check.
      const strippedGuard: SessionGuardResult = { ...guardTouch, permissions: undefined };
      await expect(
        assertGuardAccess(t.db, strippedGuard, actor, {
          permission: 'access:invitations:manage',
        }),
      ).rejects.toMatchObject({ statusCode: 403 });

      // Allowlist revocation immediately blocks access on next evaluation.
      await t.db
        .update(emailAllowlist)
        .set({ status: 'revoked' })
        .where(eq(emailAllowlist.email, 'eval@test.arovyannt.invalid'));
      expect((await evaluateAdminSession(t.db, ses.rawToken, { nowMs })).status).toBe(
        'not_allowlisted',
      );

      // Restoring allowlist + suspending user immediately deletes sessions & rejects.
      await t.db
        .update(emailAllowlist)
        .set({ status: 'allowed' })
        .where(eq(emailAllowlist.email, 'eval@test.arovyannt.invalid'));
      await t.db.update(users).set({ status: 'suspended' }).where(eq(users.id, 'usr_eval'));
      expect((await evaluateAdminSession(t.db, ses.rawToken, { nowMs })).status).toBe('suspended');
      const remaining = await t.db.select().from(sessions).where(eq(sessions.userId, 'usr_eval'));
      expect(remaining).toHaveLength(0);
    } finally {
      await t.close();
    }
  });
});
