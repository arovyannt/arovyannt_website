import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { asc, eq, sql } from 'drizzle-orm';
import {
  cancelApprovalRequest,
  createApprovalRequest,
  enqueueNotification,
  executeApprovedRequest,
  recordAuditEvent,
  reviseApprovalRequest,
  searchAuditEvents,
  setOperatingMode,
  submitGovernanceDecision,
  toggleGovernancePolicy,
  updateGovernancePolicyThreshold,
  type ActorContext,
} from '@arovyannt/auth';
import { computeApprovalThreshold, CRITICAL_CONFIRMATION_PHRASE } from '@arovyannt/contracts';
import {
  approvalDecisions,
  auditEvents,
  auditRevisions,
  createPgliteDatabase,
  notificationAttempts,
  notificationEvents,
  notificationRecipients,
  seedDatabase,
  userRoles,
  users,
  type AppDb,
} from '@arovyannt/db';

async function setupDb(): Promise<{ db: AppDb; close: () => Promise<void> }> {
  const handle = await createPgliteDatabase();
  const dir = path.resolve(process.cwd(), 'packages/db/drizzle');
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const file of files) {
    const content = fs.readFileSync(path.join(dir, file), 'utf8');
    for (const stmt of content
      .split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter(Boolean)) {
      await handle.db.execute(sql.raw(stmt));
    }
  }
  await seedDatabase(handle.db, { includeSyntheticAllowlist: true });
  return { db: handle.db, close: handle.close };
}

async function seedDirectors(db: AppDb): Promise<[ActorContext, ActorContext, ActorContext]> {
  const list: ActorContext[] = [];
  for (let i = 1; i <= 3; i++) {
    const userId = `usr_gov_d${i}`;
    const email = `director-${i}@test.arovyannt.invalid`;
    await db.insert(users).values({
      id: userId,
      name: `Director ${i}`,
      email,
      emailVerified: true,
      status: 'active',
      twoFactorEnabled: true,
    });
    await db.insert(userRoles).values({ userId, roleKey: 'director' });
    list.push({ userId, email, role: 'director' });
  }
  return list as [ActorContext, ActorContext, ActorContext];
}

describe('M04 governance quorum, immutable audit trail & notifications', () => {
  it('enforces quorum 1/2, blocks self/duplicate/stale approvals, invalidates on revision, and executes once', async () => {
    const { db, close } = await setupDb();
    try {
      const [d1, d2, d3] = await seedDirectors(db);

      // Routine publication (quorum = 1 peer).
      const routine = await createApprovalRequest(db, d1, {
        requestType: 'routine_publication',
        title: 'Routine publish test',
        summary: 'Synthetic routine publication request for quorum verification.',
        targetResourceType: 'page',
        targetResourceId: 'home-draft',
        payload: { version: 1, title: 'Draft' },
      });
      expect(routine.quorumRequired).toBe(1);

      // Peer directors notified (both d2 and d3, strictly excluding requester d1).
      const recs = await db
        .select()
        .from(notificationRecipients)
        .where(eq(notificationRecipients.channel, 'in_app'));
      expect(recs.map((r) => r.recipientEmail).sort()).toEqual([d2.email, d3.email]);

      // Self-approval strictly blocked AND denial audit event persists without mutating decisions.
      await expect(
        submitGovernanceDecision(db, d1, {
          requestId: routine.id,
          decision: 'approve',
          expectedPayloadHash: routine.payloadHash,
        }),
      ).rejects.toThrow(/self-approval/i);

      const selfDecisions = await db
        .select()
        .from(approvalDecisions)
        .where(eq(approvalDecisions.requestId, routine.id));
      expect(selfDecisions).toHaveLength(0);

      const auditRowsAfterSelf = await db
        .select()
        .from(auditEvents)
        .orderBy(asc(auditEvents.occurredAtUtc), asc(auditEvents.id));
      const selfDenial = auditRowsAfterSelf.find(
        (r) => r.action === 'governance.self_approval_blocked' && r.entityId === routine.id,
      );
      expect(selfDenial).toBeDefined();
      expect(selfDenial?.outcome).toBe('denied');
      const selfIdx = auditRowsAfterSelf.indexOf(selfDenial!);
      if (selfIdx > 0) {
        expect(selfDenial?.previousEventHash).toBe(auditRowsAfterSelf[selfIdx - 1]?.eventHash);
      }

      // Stale payload hash rejected.
      await expect(
        submitGovernanceDecision(db, d2, {
          requestId: routine.id,
          decision: 'approve',
          expectedPayloadHash: '0'.repeat(64),
        }),
      ).rejects.toThrow(/hash mismatch/i);

      // Single peer approves routine -> status becomes approved.
      const rDec = await submitGovernanceDecision(db, d2, {
        requestId: routine.id,
        decision: 'approve',
        comment: 'Looks good.',
        expectedPayloadHash: routine.payloadHash,
      });
      expect(rDec.status).toBe('approved');

      // Already-approved routine request blocks further review.
      await expect(
        submitGovernanceDecision(db, d2, {
          requestId: routine.id,
          decision: 'approve',
          expectedPayloadHash: routine.payloadHash,
        }),
      ).rejects.toThrow(/cannot be reviewed in status "approved"/i);

      // Non-requester cannot revise someone else's request; denial audit persists without mutating request.
      await expect(
        reviseApprovalRequest(db, d2, {
          requestId: routine.id,
          summary: 'Unauthorized peer revision attempt.',
          payload: { version: 99, title: 'Hijack' },
          comment: 'Should be blocked.',
        }),
      ).rejects.toThrow(/only the original requester may revise/i);

      const reviseDenialRows = await db
        .select()
        .from(auditEvents)
        .orderBy(asc(auditEvents.occurredAtUtc), asc(auditEvents.id));
      const reviseDenial = reviseDenialRows.find(
        (r) => r.action === 'governance.revise_denied_not_requester' && r.entityId === routine.id,
      );
      expect(reviseDenial).toBeDefined();
      expect(reviseDenial?.outcome).toBe('denied');
      const revIdx = reviseDenialRows.indexOf(reviseDenial!);
      if (revIdx > 0) {
        expect(reviseDenial?.previousEventHash).toBe(reviseDenialRows[revIdx - 1]?.eventHash);
      }

      // Revision changes hash, invalidates prior approvals, and notifies peer directors!
      const rev = await reviseApprovalRequest(db, d1, {
        requestId: routine.id,
        summary: 'Updated synthetic routine payload after review.',
        payload: { version: 2, title: 'Draft Updated' },
        comment: 'Adjusted headline copy.',
      });
      expect(rev.invalidated).toBe(true);
      expect(rev.payloadHash).not.toBe(routine.payloadHash);
      const revAlerts = await db
        .select()
        .from(notificationEvents)
        .where(eq(notificationEvents.templateKey, 'governance.request_revised'));
      expect(revAlerts.length).toBe(1);
      expect(revAlerts[0]?.title).toContain('Revision 2');

      // Execute must fail because prior approval is invalidated.
      await expect(executeApprovedRequest(db, d1, routine.id)).rejects.toThrow(/must be approved/i);

      // Re-approve on new hash -> execute succeeds once, second execution blocked, revision blocked on executed.
      await submitGovernanceDecision(db, d3, {
        requestId: routine.id,
        decision: 'approve',
        expectedPayloadHash: rev.payloadHash,
      });
      const exec1 = await executeApprovedRequest(db, d1, routine.id);
      expect(exec1.executed).toBe(true);
      await expect(executeApprovedRequest(db, d1, routine.id)).rejects.toThrow(
        /already been executed/i,
      );
      await expect(
        reviseApprovalRequest(db, d1, {
          requestId: routine.id,
          summary: 'Attempted post-execution revision.',
          payload: { version: 3 },
          comment: 'Terminal check.',
        }),
      ).rejects.toThrow(/cannot revise request in status "executed"/i);

      // Critical action requires quorum = 2 peers + typed I CONFIRM on execution.
      const crit = await createApprovalRequest(db, d1, {
        requestType: 'critical_deletion',
        title: 'Critical deletion test',
        summary: 'Synthetic critical deletion verifying dual peer quorum.',
        targetResourceType: 'record',
        targetResourceId: 'rec_01',
        payload: { deleteId: 'rec_01' },
      });
      expect(crit.quorumRequired).toBe(2);

      const c1 = await submitGovernanceDecision(db, d2, {
        requestId: crit.id,
        decision: 'approve',
        expectedPayloadHash: crit.payloadHash,
      });
      expect(c1.status).toBe('pending');
      // Duplicate approval by the same reviewer while still pending MUST be rejected.
      await expect(
        submitGovernanceDecision(db, d2, {
          requestId: crit.id,
          decision: 'approve',
          expectedPayloadHash: crit.payloadHash,
        }),
      ).rejects.toThrow(/already recorded/i);
      const c2 = await submitGovernanceDecision(db, d3, {
        requestId: crit.id,
        decision: 'approve',
        expectedPayloadHash: crit.payloadHash,
      });
      expect(c2.status).toBe('approved');
      await expect(executeApprovedRequest(db, d1, crit.id, 'WRONG')).rejects.toThrow(/I CONFIRM/);
      const execCrit = await executeApprovedRequest(db, d1, crit.id, CRITICAL_CONFIRMATION_PHRASE);
      expect(execCrit.executed).toBe(true);

      // Reject & request_changes workflow checks.
      const req2 = await createApprovalRequest(db, d1, {
        requestType: 'routine_publication',
        title: 'Changes requested flow',
        summary: 'Synthetic request exercising change request and rejection.',
        targetResourceType: 'page',
        targetResourceId: 'about',
        payload: { step: 1 },
      });
      const chg = await submitGovernanceDecision(db, d2, {
        requestId: req2.id,
        decision: 'request_changes',
        comment: 'Clarify scope.',
        expectedPayloadHash: req2.payloadHash,
      });
      expect(chg.status).toBe('changes_requested');
      const rej = await submitGovernanceDecision(db, d3, {
        requestId: req2.id,
        decision: 'reject',
        comment: 'Not aligned.',
        expectedPayloadHash: req2.payloadHash,
      });
      expect(rej.status).toBe('rejected');

      // Mandatory core security policy can NEVER be disabled.
      const { emailAllowlist, userPermissions } = await import('@arovyannt/db');
      await db.insert(userPermissions).values([
        {
          userId: d1.userId,
          permissionKey: 'governance:policies:manage',
          effect: 'grant',
          reason: 'Synthetic ops assignment for policy test',
        },
        {
          userId: d1.userId,
          permissionKey: 'governance:mode:manage',
          effect: 'grant',
          reason: 'Synthetic ops assignment for mode test',
        },
      ]);

      await expect(
        toggleGovernancePolicy(db, d1, {
          policyKey: 'core.mandatory_mfa',
          isEnabled: false,
          confirmationPhrase: CRITICAL_CONFIRMATION_PHRASE,
          reason: 'Attempting prohibited disable',
        }),
      ).rejects.toThrow(/cannot be disabled/i);

      // Switching to formal mode turns configurable policy disable into a peer approval request.
      await setOperatingMode(
        db,
        d1,
        'formal_director_governance',
        CRITICAL_CONFIRMATION_PHRASE,
        'Testing formal mode transition',
      );
      // Unilateral weakening back from formal mode to initial_delivery is strictly blocked.
      await expect(
        setOperatingMode(
          db,
          d1,
          'initial_delivery',
          CRITICAL_CONFIRMATION_PHRASE,
          'Attempting unilateral downgrade',
        ),
      ).rejects.toThrow(/cannot be done unilaterally/i);

      const formalToggle = await toggleGovernancePolicy(db, d1, {
        policyKey: 'workflow.routine_peer_approval',
        isEnabled: false,
        confirmationPhrase: CRITICAL_CONFIRMATION_PHRASE,
        reason: 'Testing formal mode approval gate',
      });
      expect(formalToggle.status).toBe('approval_requested');
      expect(formalToggle.requestId).toBeTruthy();

      // Super Administrator cannot cast a director quorum vote even if granted review permission.
      const saId = 'usr_sa_test';
      const saEmail = 'superadmin@test.arovyannt.invalid';
      await db.insert(emailAllowlist).values({
        id: 'allow_sa_test',
        email: saEmail,
        status: 'allowed',
        roleKey: 'super_administrator',
        note: 'Synthetic super admin',
      });
      await db.insert(users).values({
        id: saId,
        name: 'Synthetic Super Admin',
        email: saEmail,
        emailVerified: true,
        status: 'active',
        twoFactorEnabled: true,
      });
      await db.insert(userRoles).values({ userId: saId, roleKey: 'super_administrator' });
      await db.insert(userPermissions).values({
        userId: saId,
        permissionKey: 'governance:requests:review',
        effect: 'grant',
        reason: 'Negative test verifying role check in quorum vote',
      });
      await expect(
        submitGovernanceDecision(
          db,
          { userId: saId, email: saEmail, role: 'super_administrator' },
          {
            requestId: formalToggle.requestId!,
            decision: 'approve',
            expectedPayloadHash: '0'.repeat(64),
          },
        ),
      ).rejects.toThrow(/Only active allowlisted Directors/i);

      // Super Administrator cannot unilaterally cancel another user's governance request (even in formal mode).
      const d1OpenReq = await createApprovalRequest(db, d1, {
        requestType: 'routine_publication',
        title: 'Director-owned open request',
        summary: 'Verifies Super Administrator cannot unilaterally cancel.',
        targetResourceType: 'page',
        targetResourceId: 'pricing',
        payload: { item: 'pricing' },
      });
      await expect(
        cancelApprovalRequest(
          db,
          { userId: saId, email: saEmail, role: 'super_administrator' },
          d1OpenReq.id,
          'Attempted unilateral SA cancel',
        ),
      ).rejects.toThrow(/only the original requester may cancel/i);

      const cancelDenialRows = await db
        .select()
        .from(auditEvents)
        .orderBy(asc(auditEvents.occurredAtUtc), asc(auditEvents.id));
      const cancelDenial = cancelDenialRows.find(
        (r) => r.action === 'governance.cancel_denied_not_requester' && r.entityId === d1OpenReq.id,
      );
      expect(cancelDenial).toBeDefined();
      expect(cancelDenial?.outcome).toBe('denied');
      const cancelIdx = cancelDenialRows.indexOf(cancelDenial!);
      if (cancelIdx > 0) {
        expect(cancelDenial?.previousEventHash).toBe(cancelDenialRows[cancelIdx - 1]?.eventHash);
      }

      // Weakening a threshold in formal mode routes through critical_policy_change peer approval.
      const weakenThreshold = await updateGovernancePolicyThreshold(db, d1, {
        policyKey: 'workflow.critical_dual_approval',
        thresholdMode: 'fixed_count',
        thresholdFixedCount: 1,
        votingPopulation: 'active_directors_excluding_requester',
        confirmationPhrase: CRITICAL_CONFIRMATION_PHRASE,
        reason: 'Testing formal weakening approval gate',
      });
      expect(weakenThreshold.status).toBe('approval_requested');

      // Explicit majority/supermajority formula verification (explicit population + denominator).
      expect(
        computeApprovalThreshold({
          thresholdMode: 'simple_majority',
          votingPopulation: 'all_active_directors',
          activeDirectorCount: 5,
          requesterIsActiveDirector: true,
        }),
      ).toMatchObject({
        eligibleVoterCount: 4,
        eligibleDenominator: 5,
        requiredApprovalCount: 3,
        insufficientApprovers: false,
      });
      expect(
        computeApprovalThreshold({
          thresholdMode: 'supermajority_two_thirds',
          votingPopulation: 'all_active_directors',
          activeDirectorCount: 5,
          requesterIsActiveDirector: true,
        }),
      ).toMatchObject({
        eligibleVoterCount: 4,
        eligibleDenominator: 5,
        requiredApprovalCount: 4,
        insufficientApprovers: false,
      });

      // Deadlock handling: suspend 1 of 3 directors -> only 1 peer exists for critical quorum 2.
      // Quorum MUST NOT be silently reduced!
      await db.update(users).set({ status: 'suspended' }).where(eq(users.id, d3.userId));
      const deadlockReq = await createApprovalRequest(db, d1, {
        requestType: 'critical_deletion',
        title: 'Deadlock check request',
        summary: 'Verifies insufficient approvers fails closed without lowering quorum.',
        targetResourceType: 'record',
        targetResourceId: 'rec_dl',
        payload: { id: 'rec_dl' },
      });
      expect(deadlockReq.quorumRequired).toBe(2);
      expect(deadlockReq.eligibleVoterCount).toBe(1);
      expect(deadlockReq.deadlockState).toBe(true);
      await db.update(users).set({ status: 'active' }).where(eq(users.id, d3.userId));

      // Execute deadlock path: approve critical request with 2 peers, then suspend d3 before execution.
      // Execution must fail closed (409) AND persist `governance.insufficient_approvers_blocked` without executing.
      const execDlReq = await createApprovalRequest(db, d1, {
        requestType: 'critical_deletion',
        title: 'Execute deadlock audit check',
        summary: 'Verifies insufficient_approvers_blocked persists on execute deadlock.',
        targetResourceType: 'record',
        targetResourceId: 'rec_exec_dl',
        payload: { id: 'rec_exec_dl' },
      });
      await submitGovernanceDecision(db, d2, {
        requestId: execDlReq.id,
        decision: 'approve',
        expectedPayloadHash: execDlReq.payloadHash,
      });
      await submitGovernanceDecision(db, d3, {
        requestId: execDlReq.id,
        decision: 'approve',
        expectedPayloadHash: execDlReq.payloadHash,
      });
      await db.update(users).set({ status: 'suspended' }).where(eq(users.id, d3.userId));
      await expect(
        executeApprovedRequest(db, d1, execDlReq.id, CRITICAL_CONFIRMATION_PHRASE),
      ).rejects.toThrow(/Deadlock: only 1 eligible director/i);
      await db.update(users).set({ status: 'active' }).where(eq(users.id, d3.userId));

      const execDlAuditRows = await db
        .select()
        .from(auditEvents)
        .orderBy(asc(auditEvents.occurredAtUtc), asc(auditEvents.id));
      const execDlDenial = execDlAuditRows.find(
        (r) =>
          r.action === 'governance.insufficient_approvers_blocked' && r.entityId === execDlReq.id,
      );
      expect(execDlDenial).toBeDefined();
      expect(execDlDenial?.outcome).toBe('denied');
      const execDlIdx = execDlAuditRows.indexOf(execDlDenial!);
      if (execDlIdx > 0) {
        expect(execDlDenial?.previousEventHash).toBe(execDlAuditRows[execDlIdx - 1]?.eventHash);
      }
      // Verify the entire audit chain remains strictly linear after all denial writes.
      for (let i = 1; i < execDlAuditRows.length; i++) {
        expect(execDlAuditRows[i]?.previousEventHash).toBe(execDlAuditRows[i - 1]?.eventHash);
      }

      // Audit hash chaining, secret redaction, and >4KB snapshot offload into audit_revisions.
      const evSmall = await recordAuditEvent(db, {
        actorId: d1.userId,
        actorRole: 'director',
        category: 'security',
        action: 'test.redaction_check',
        outcome: 'success',
        entityType: 'config',
        entityId: 'cfg_1',
        before: { password: 'should-be-redacted-value', label: 'old' },
        after: { password: 'new-secret-value', label: 'new' },
      });
      expect(evSmall.eventHash).toMatch(/^[a-f0-9]{64}$/);

      const largeText = 'x'.repeat(5000);
      const evLarge = await recordAuditEvent(db, {
        actorId: d1.userId,
        actorRole: 'director',
        category: 'content',
        action: 'test.large_diff',
        outcome: 'success',
        entityType: 'page',
        entityId: 'pg_large',
        after: { body: largeText },
      });
      expect(evLarge.referenceRevisionId).toBeTruthy();
      const [revSnap] = await db
        .select()
        .from(auditRevisions)
        .where(eq(auditRevisions.id, evLarge.referenceRevisionId!));
      expect(revSnap?.contentHash).toMatch(/^[a-f0-9]{64}$/);

      const found = await searchAuditEvents(db, { action: 'test.redaction_check' });
      expect(found.total).toBe(1);
      expect(JSON.stringify(found.items[0])).not.toContain('should-be-redacted-value');
      expect(JSON.stringify(found.items[0])).not.toContain('new-secret-value');

      // Notification deduplication + Telegram PII strict rejection + stub attempt tracking.
      const n1 = await enqueueNotification(db, {
        dedupKey: 'dedup-test-1',
        templateKey: 'test.notice',
        title: 'Dedup Check',
        body: 'First send.',
        channels: ['in_app', 'telegram'],
        recipients: [{ userId: d2.userId, email: d2.email }],
      });
      const n2 = await enqueueNotification(db, {
        dedupKey: 'dedup-test-1',
        templateKey: 'test.notice',
        title: 'Dedup Check',
        body: 'Duplicate send.',
        channels: ['in_app'],
        recipients: [{ userId: d2.userId, email: d2.email }],
      });
      expect(n1.deduplicated).toBe(false);
      expect(n2.deduplicated).toBe(true);

      const tgAttempts = await db
        .select()
        .from(notificationAttempts)
        .where(eq(notificationAttempts.provider, 'telegram_stub'));
      expect(tgAttempts.length).toBeGreaterThanOrEqual(1);
      expect(tgAttempts[0]?.status).toBe('suppressed');

      await expect(
        enqueueNotification(db, {
          dedupKey: 'tg-pii-reject',
          templateKey: 'test.pii',
          title: 'Customer data',
          body: 'Should throw',
          containsCustomerPii: true,
          channels: ['telegram'],
          recipients: [{ email: d2.email }],
        }),
      ).rejects.toThrow(/Telegram/);
    } finally {
      await close();
    }
  });
});
