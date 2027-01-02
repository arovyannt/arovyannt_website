import 'server-only';
import { and, desc, eq } from 'drizzle-orm';
import {
  ALLOWED_GOVERNANCE_TRANSITIONS,
  computeApprovalThreshold,
  getRequiredQuorum,
  GOVERNANCE_VOTER_ROLE,
  isPolicyThresholdWeakening,
  LOCKED_ONBOARDING_POLICY_KEYS,
  MANDATORY_CORE_POLICY_KEYS,
  UNAVAILABLE_INTEGRATION_POLICY_KEYS,
  type GovernanceDecisionType,
  type GovernanceOperatingMode,
  type GovernanceRequestStatus,
  type GovernanceRequestType,
  type GovernanceThresholdMode,
  type VotingPopulation,
} from '@arovyannt/contracts';
import {
  appSettings,
  approvalComments,
  approvalDecisions,
  approvalRequests,
  emailAllowlist,
  governancePolicies,
  invitations,
  sessions,
  userPermissions,
  userRoles,
  users,
  type AppDb,
} from '@arovyannt/db';
import { AppError } from '@arovyannt/utils';
import { recordAuditEvent } from './audit';
import { hashPayload } from './crypto';
import { enqueueNotification, resolvePeerDirectors } from './notifications';
import {
  assertCriticalConfirmation,
  getUserRoles,
  requirePermission,
  type ActorContext,
} from './rbac';

/**
 * Returns IDs of all active, allowlisted users holding the equal `director` role.
 * Non-director roles (including `super_administrator`, `content_manager`, `viewer`)
 * are strictly excluded from governance voting population and quorum denominators.
 */
export async function getActiveDirectorIds(db: AppDb): Promise<string[]> {
  const dirRoles = await db
    .select({ userId: userRoles.userId })
    .from(userRoles)
    .where(eq(userRoles.roleKey, GOVERNANCE_VOTER_ROLE));
  if (dirRoles.length === 0) return [];
  const roleSet = new Set(dirRoles.map((r) => r.userId));

  const allowRows = await db
    .select({ email: emailAllowlist.email })
    .from(emailAllowlist)
    .where(eq(emailAllowlist.status, 'allowed'));
  const allowSet = new Set(allowRows.map((a) => a.email.toLowerCase()));

  const activeUsers = await db
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(eq(users.status, 'active'));

  return activeUsers
    .filter((u) => roleSet.has(u.id) && allowSet.has(u.email.toLowerCase()))
    .map((u) => u.id);
}

function getPolicyKeyForRequestType(requestType: GovernanceRequestType): string {
  if (requestType === 'routine_publication') return 'workflow.routine_peer_approval';
  return 'workflow.critical_dual_approval';
}

async function resolveThresholdForRequest(
  db: AppDb,
  requestType: GovernanceRequestType,
  requesterUserId: string,
) {
  const policyKey = getPolicyKeyForRequestType(requestType);
  const [policy] = await db
    .select()
    .from(governancePolicies)
    .where(eq(governancePolicies.key, policyKey))
    .limit(1);

  const activeDirectors = await getActiveDirectorIds(db);
  const requesterIsActiveDirector = activeDirectors.includes(requesterUserId);
  const defaultQuorum = getRequiredQuorum(requestType);

  const thresholdMode: GovernanceThresholdMode =
    (policy?.thresholdMode as GovernanceThresholdMode | undefined) ??
    (requestType === 'routine_publication' ? 'fixed_count' : 'all_other_active_directors');
  const votingPopulation: VotingPopulation =
    (policy?.votingPopulation as VotingPopulation | undefined) ??
    'active_directors_excluding_requester';
  const thresholdFixedCount =
    policy?.thresholdFixedCount ?? (requestType === 'routine_publication' ? 1 : 2);
  const minimumFloor = Math.max(defaultQuorum, policy?.requiredQuorum ?? defaultQuorum);

  const computed = computeApprovalThreshold({
    thresholdMode,
    thresholdFixedCount,
    votingPopulation,
    minimumFloor,
    activeDirectorCount: activeDirectors.length,
    requesterIsActiveDirector,
  });

  return {
    thresholdMode,
    votingPopulation,
    activeDirectorCount: activeDirectors.length,
    ...computed,
  };
}

export async function getOperatingMode(db: AppDb): Promise<GovernanceOperatingMode> {
  const [row] = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, 'governance.operating_mode'))
    .limit(1);
  const mode = row?.valueJson?.mode;
  return mode === 'formal_director_governance' ? 'formal_director_governance' : 'initial_delivery';
}

export async function setOperatingMode(
  db: AppDb,
  actor: ActorContext,
  nextMode: GovernanceOperatingMode,
  confirmationPhrase: string,
  reason: string,
): Promise<{ mode: GovernanceOperatingMode; revision: number }> {
  await requirePermission(db, actor, 'governance:mode:manage');
  assertCriticalConfirmation(confirmationPhrase);

  const [existing] = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, 'governance.operating_mode'))
    .limit(1);
  const prevMode = (existing?.valueJson?.mode as string | undefined) ?? 'initial_delivery';
  const nextRevision = (existing?.revision ?? 0) + 1;

  // Prevent unilateral weakening from formal mode back to initial delivery.
  if (prevMode === 'formal_director_governance' && nextMode === 'initial_delivery') {
    throw new AppError({
      code: 'FORBIDDEN',
      message:
        'Weakening from formal director governance back to initial delivery cannot be done unilaterally.',
      statusCode: 403,
    });
  }

  await db
    .insert(appSettings)
    .values({
      key: 'governance.operating_mode',
      valueJson: { mode: nextMode },
      description: 'Active governance mode: initial_delivery or formal_director_governance.',
      isProtected: true,
      revision: nextRevision,
      updatedByUserId: actor.userId,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: {
        valueJson: { mode: nextMode },
        revision: nextRevision,
        updatedByUserId: actor.userId,
        updatedAt: new Date(),
      },
    });

  await recordAuditEvent(db, {
    actorId: actor.userId,
    actorRole: actor.role,
    category: 'governance',
    action: 'governance.mode_changed',
    outcome: 'success',
    entityType: 'app_settings',
    entityId: 'governance.operating_mode',
    revision: nextRevision,
    correlationId: actor.correlationId,
    before: { mode: prevMode },
    after: { mode: nextMode, reason },
  });

  return { mode: nextMode, revision: nextRevision };
}

export interface CreateApprovalInput {
  requestType: GovernanceRequestType;
  title: string;
  summary: string;
  targetResourceType: string;
  targetResourceId: string;
  targetRevision?: number;
  payload: Record<string, unknown>;
}

export async function createApprovalRequest(
  db: AppDb,
  actor: ActorContext,
  input: CreateApprovalInput,
) {
  await requirePermission(db, actor, 'governance:requests:create');

  // Content Managers may only initiate routine publications or governed urgent-publish access requests.
  const actorRoles = await getUserRoles(db, actor.userId);
  const isContentManagerOnly =
    actorRoles.includes('content_manager') &&
    !actorRoles.includes('director') &&
    !actorRoles.includes('super_administrator');
  if (isContentManagerOnly) {
    const isUrgentPublishAccessReq =
      input.requestType === 'critical_access_change' &&
      input.payload.permissionKey === 'content:publish_urgent' &&
      (input.payload.action === 'grant_permission' ||
        input.payload.action === 'revoke_permission') &&
      typeof input.payload.targetUserId === 'string' &&
      input.payload.targetUserId.trim().length > 0;
    const allowed = input.requestType === 'routine_publication' || isUrgentPublishAccessReq;
    if (!allowed) {
      await recordAuditEvent(db, {
        actorId: actor.userId,
        actorRole: actor.role,
        category: 'governance',
        action: 'governance.request_type_denied',
        outcome: 'denied',
        entityType: 'approval_request',
        entityId: input.requestType,
        correlationId: actor.correlationId,
        metadata: { requestType: input.requestType },
      });
      throw new AppError({
        code: 'FORBIDDEN',
        message:
          'Content Managers may only create routine publication requests or urgent-publish access change requests.',
        statusCode: 403,
      });
    }
  }

  const id = `gov_${crypto.randomUUID().replace(/-/g, '')}`;
  const operatingMode = await getOperatingMode(db);
  const threshold = await resolveThresholdForRequest(db, input.requestType, actor.userId);
  const payloadHash = hashPayload(input.payload);
  const targetRevision = input.targetRevision ?? 1;

  await db.insert(approvalRequests).values({
    id,
    requestType: input.requestType,
    title: input.title,
    summary: input.summary,
    targetResourceType: input.targetResourceType,
    targetResourceId: input.targetResourceId,
    targetRevision,
    payloadHash,
    payloadJson: input.payload,
    quorumRequired: threshold.requiredApprovalCount,
    thresholdMode: threshold.thresholdMode,
    votingPopulation: threshold.votingPopulation,
    eligibleVoterCount: threshold.eligibleVoterCount,
    eligibleDenominator: threshold.eligibleDenominator,
    deadlockState: threshold.insufficientApprovers,
    status: 'pending',
    operatingMode,
    requestedByUserId: actor.userId,
    version: 1,
  });

  if (threshold.insufficientApprovers) {
    await recordAuditEvent(db, {
      actorId: actor.userId,
      actorRole: actor.role,
      category: 'governance',
      action: 'governance.insufficient_approvers_blocked',
      outcome: 'denied',
      entityType: 'approval_request',
      entityId: id,
      correlationId: actor.correlationId,
      metadata: {
        eligibleVoterCount: threshold.eligibleVoterCount,
        eligibleDenominator: threshold.eligibleDenominator,
        quorumRequired: threshold.requiredApprovalCount,
        thresholdMode: threshold.thresholdMode,
        votingPopulation: threshold.votingPopulation,
      },
    });
  }

  await recordAuditEvent(db, {
    actorId: actor.userId,
    actorRole: actor.role,
    category: 'governance',
    action: 'governance.request_created',
    outcome: 'success',
    entityType: 'approval_request',
    entityId: id,
    revision: targetRevision,
    correlationId: actor.correlationId,
    after: {
      requestType: input.requestType,
      title: input.title,
      quorumRequired: threshold.requiredApprovalCount,
      thresholdMode: threshold.thresholdMode,
      votingPopulation: threshold.votingPopulation,
      eligibleVoterCount: threshold.eligibleVoterCount,
      eligibleDenominator: threshold.eligibleDenominator,
      deadlockState: threshold.insufficientApprovers,
      operatingMode,
      payloadHash,
    },
  });

  // Notify peer directors (strictly excluding requester and non-director roles).
  const peers = await resolvePeerDirectors(db, actor.userId);
  if (peers.length > 0) {
    await enqueueNotification(db, {
      dedupKey: `gov-created:${id}:v1`,
      templateKey: 'governance.approval_requested',
      severity: threshold.requiredApprovalCount >= 2 ? 'warning' : 'info',
      title: `Approval requested: ${input.title}`,
      body: `${actor.email} submitted a ${input.requestType} request requiring ${threshold.requiredApprovalCount} eligible director approval(s) (${threshold.ruleSummary}).`,
      actorId: actor.userId,
      resourceType: 'approval_request',
      resourceId: id,
      correlationId: actor.correlationId,
      payload: {
        requestId: id,
        requestType: input.requestType,
        quorumRequired: threshold.requiredApprovalCount,
        eligibleVoterCount: threshold.eligibleVoterCount,
        eligibleDenominator: threshold.eligibleDenominator,
        payloadHash,
      },
      recipients: peers,
    });
  }

  return {
    id,
    payloadHash,
    quorumRequired: threshold.requiredApprovalCount,
    eligibleVoterCount: threshold.eligibleVoterCount,
    eligibleDenominator: threshold.eligibleDenominator,
    thresholdMode: threshold.thresholdMode,
    votingPopulation: threshold.votingPopulation,
    deadlockState: threshold.insufficientApprovers,
    operatingMode,
    status: 'pending' as const,
  };
}

export async function submitGovernanceDecision(
  db: AppDb,
  reviewer: ActorContext,
  input: {
    requestId: string;
    decision: GovernanceDecisionType;
    comment?: string;
    expectedPayloadHash: string;
  },
): Promise<{ status: GovernanceRequestStatus; approvalsCount: number; quorumRequired: number }> {
  await requirePermission(db, reviewer, 'governance:requests:review');

  // Strictly enforce that only active allowlisted Directors may cast governance quorum votes.
  const activeDirectorIds = await getActiveDirectorIds(db);
  if (!activeDirectorIds.includes(reviewer.userId)) {
    await recordAuditEvent(db, {
      actorId: reviewer.userId,
      actorRole: reviewer.role,
      category: 'governance',
      action: 'governance.non_director_vote_blocked',
      outcome: 'denied',
      entityType: 'approval_request',
      entityId: input.requestId,
      correlationId: reviewer.correlationId,
    });
    throw new AppError({
      code: 'FORBIDDEN',
      message: 'Only active allowlisted Directors can cast governance quorum votes.',
      statusCode: 403,
    });
  }

  const result = await db.transaction(async (tx) => {
    const [req] = await tx
      .select()
      .from(approvalRequests)
      .where(eq(approvalRequests.id, input.requestId))
      .limit(1);

    if (!req) {
      throw new AppError({
        code: 'NOT_FOUND',
        message: 'Governance request not found.',
        statusCode: 404,
      });
    }

    // Strict self-approval prohibition.
    // Return a sentinel instead of throwing after `recordAuditEvent(tx, ...)` so the denial
    // audit event persists outside the transaction with zero mutation to governance tables.
    if (req.requestedByUserId === reviewer.userId) {
      return { kind: 'self_approval_blocked' as const, requestId: req.id };
    }

    if (req.status !== 'pending' && req.status !== 'changes_requested') {
      throw new AppError({
        code: 'CONFLICT',
        message: `Request cannot be reviewed in status "${req.status}".`,
        statusCode: 409,
      });
    }

    // Bind approval strictly to immutable payload hash.
    if (input.expectedPayloadHash !== req.payloadHash) {
      throw new AppError({
        code: 'CONFLICT',
        message: 'Payload hash mismatch — request was modified since you opened it.',
        statusCode: 409,
      });
    }

    const [dup] = await tx
      .select({ id: approvalDecisions.id })
      .from(approvalDecisions)
      .where(
        and(
          eq(approvalDecisions.requestId, req.id),
          eq(approvalDecisions.reviewerUserId, reviewer.userId),
          eq(approvalDecisions.boundPayloadHash, req.payloadHash),
        ),
      )
      .limit(1);

    if (dup) {
      throw new AppError({
        code: 'CONFLICT',
        message: 'You have already recorded a decision on this revision.',
        statusCode: 409,
      });
    }

    const decId = `dec_${crypto.randomUUID().replace(/-/g, '')}`;
    await tx.insert(approvalDecisions).values({
      id: decId,
      requestId: req.id,
      reviewerUserId: reviewer.userId,
      boundPayloadHash: req.payloadHash,
      decision: input.decision,
      comment: input.comment ?? '',
    });

    if (input.comment && input.comment.trim().length > 0) {
      await tx.insert(approvalComments).values({
        id: `cmt_${crypto.randomUUID().replace(/-/g, '')}`,
        requestId: req.id,
        authorUserId: reviewer.userId,
        kind: input.decision === 'request_changes' ? 'change_request' : 'comment',
        body: input.comment.trim(),
      });
    }

    const eligibleSet = new Set(activeDirectorIds.filter((id) => id !== req.requestedByUserId));
    const approvals = await tx
      .select({ reviewerUserId: approvalDecisions.reviewerUserId })
      .from(approvalDecisions)
      .where(
        and(
          eq(approvalDecisions.requestId, req.id),
          eq(approvalDecisions.boundPayloadHash, req.payloadHash),
          eq(approvalDecisions.decision, 'approve'),
        ),
      );
    const validPeers = approvals.filter((a) => eligibleSet.has(a.reviewerUserId));
    const approvalsCount = new Set(validPeers.map((a) => a.reviewerUserId)).size;
    const deadlockState = eligibleSet.size < req.quorumRequired;

    let nextStatus: GovernanceRequestStatus = req.status;
    if (input.decision === 'reject') {
      nextStatus = 'rejected';
    } else if (input.decision === 'request_changes') {
      nextStatus = 'changes_requested';
    } else if (!deadlockState && approvalsCount >= req.quorumRequired) {
      nextStatus = 'approved';
    }

    if (nextStatus !== req.status) {
      const allowed = ALLOWED_GOVERNANCE_TRANSITIONS[req.status];
      if (!allowed.includes(nextStatus)) {
        throw new AppError({
          code: 'CONFLICT',
          message: `Invalid transition from "${req.status}" to "${nextStatus}".`,
          statusCode: 409,
        });
      }
    }

    const updated = await tx
      .update(approvalRequests)
      .set({
        status: nextStatus,
        eligibleVoterCount: eligibleSet.size,
        deadlockState,
        version: req.version + 1,
        updatedAt: new Date(),
      })
      .where(and(eq(approvalRequests.id, req.id), eq(approvalRequests.version, req.version)))
      .returning({ id: approvalRequests.id });

    if (updated.length === 0) {
      throw new AppError({
        code: 'CONFLICT',
        message: 'Concurrent governance update detected. Refresh and retry.',
        statusCode: 409,
      });
    }

    await recordAuditEvent(tx as unknown as AppDb, {
      actorId: reviewer.userId,
      actorRole: reviewer.role,
      category: 'governance',
      action: `governance.decision_${input.decision}`,
      outcome: 'success',
      entityType: 'approval_request',
      entityId: req.id,
      revision: req.targetRevision,
      correlationId: reviewer.correlationId,
      before: { status: req.status, version: req.version },
      after: {
        status: nextStatus,
        approvalsCount,
        quorumRequired: req.quorumRequired,
        eligibleVoterCount: eligibleSet.size,
        deadlockState,
        boundPayloadHash: req.payloadHash,
      },
    });

    return {
      kind: 'ok' as const,
      status: nextStatus,
      approvalsCount,
      quorumRequired: req.quorumRequired,
    };
  });

  if (result.kind === 'self_approval_blocked') {
    await recordAuditEvent(db, {
      actorId: reviewer.userId,
      actorRole: reviewer.role,
      category: 'governance',
      action: 'governance.self_approval_blocked',
      outcome: 'denied',
      entityType: 'approval_request',
      entityId: result.requestId,
      correlationId: reviewer.correlationId,
    });
    throw new AppError({
      code: 'FORBIDDEN',
      message: 'Self-approval is strictly prohibited.',
      statusCode: 403,
    });
  }

  return {
    status: result.status,
    approvalsCount: result.approvalsCount,
    quorumRequired: result.quorumRequired,
  };
}

/**
 * Revising a request payload computes a new hash, invalidating all prior approvals.
 */
export async function reviseApprovalRequest(
  db: AppDb,
  actor: ActorContext,
  input: {
    requestId: string;
    summary: string;
    payload: Record<string, unknown>;
    comment: string;
  },
): Promise<{ payloadHash: string; targetRevision: number; invalidated: boolean }> {
  await requirePermission(db, actor, 'governance:requests:create');
  const activeDirectorIds = await getActiveDirectorIds(db);

  const txResult = await db.transaction(async (tx) => {
    const [req] = await tx
      .select()
      .from(approvalRequests)
      .where(eq(approvalRequests.id, input.requestId))
      .limit(1);
    if (!req) {
      throw new AppError({
        code: 'NOT_FOUND',
        message: 'Governance request not found.',
        statusCode: 404,
      });
    }
    if (req.requestedByUserId !== actor.userId) {
      // Return sentinel instead of throwing inside `tx` so the denial audit persists cleanly.
      return { kind: 'revise_denied_not_requester' as const, requestId: req.id };
    }
    if (req.status === 'executed' || req.status === 'rejected' || req.status === 'cancelled') {
      throw new AppError({
        code: 'CONFLICT',
        message: `Cannot revise request in status "${req.status}".`,
        statusCode: 409,
      });
    }

    const newHash = hashPayload(input.payload);
    const materialChange = newHash !== req.payloadHash;
    const nextRevision = materialChange ? req.targetRevision + 1 : req.targetRevision;
    const eligibleSet = new Set(activeDirectorIds.filter((id) => id !== req.requestedByUserId));
    const deadlockState = eligibleSet.size < req.quorumRequired;

    const updated = await tx
      .update(approvalRequests)
      .set({
        summary: input.summary,
        payloadJson: input.payload,
        payloadHash: newHash,
        targetRevision: nextRevision,
        eligibleVoterCount: eligibleSet.size,
        deadlockState,
        status: 'pending',
        version: req.version + 1,
        updatedAt: new Date(),
      })
      .where(and(eq(approvalRequests.id, req.id), eq(approvalRequests.version, req.version)))
      .returning({ id: approvalRequests.id });

    if (updated.length === 0) {
      throw new AppError({
        code: 'CONFLICT',
        message: 'Concurrent governance update detected. Refresh and retry.',
        statusCode: 409,
      });
    }

    await tx.insert(approvalComments).values({
      id: `cmt_${crypto.randomUUID().replace(/-/g, '')}`,
      requestId: req.id,
      authorUserId: actor.userId,
      kind: 'system',
      body: materialChange
        ? `Revision ${nextRevision} saved — prior approvals invalidated. ${input.comment}`
        : `Note added (no material payload change): ${input.comment}`,
    });

    await recordAuditEvent(tx as unknown as AppDb, {
      actorId: actor.userId,
      actorRole: actor.role,
      category: 'governance',
      action: materialChange ? 'governance.approvals_invalidated' : 'governance.request_noted',
      outcome: 'success',
      entityType: 'approval_request',
      entityId: req.id,
      revision: nextRevision,
      correlationId: actor.correlationId,
      before: { payloadHash: req.payloadHash, status: req.status, revision: req.targetRevision },
      after: {
        payloadHash: newHash,
        status: 'pending',
        revision: nextRevision,
        eligibleVoterCount: eligibleSet.size,
        deadlockState,
      },
    });

    return {
      kind: 'ok' as const,
      id: req.id,
      title: req.title,
      quorumRequired: req.quorumRequired,
      payloadHash: newHash,
      targetRevision: nextRevision,
      invalidated: materialChange,
    };
  });

  if (txResult.kind === 'revise_denied_not_requester') {
    await recordAuditEvent(db, {
      actorId: actor.userId,
      actorRole: actor.role,
      category: 'governance',
      action: 'governance.revise_denied_not_requester',
      outcome: 'denied',
      entityType: 'approval_request',
      entityId: txResult.requestId,
      correlationId: actor.correlationId,
    });
    throw new AppError({
      code: 'FORBIDDEN',
      message: 'Only the original requester may revise this request.',
      statusCode: 403,
    });
  }

  if (txResult.invalidated) {
    const peers = await resolvePeerDirectors(db, actor.userId);
    if (peers.length > 0) {
      await enqueueNotification(db, {
        dedupKey: `gov-revised:${txResult.id}:v${txResult.targetRevision}`,
        templateKey: 'governance.request_revised',
        severity: txResult.quorumRequired >= 2 ? 'warning' : 'info',
        title: `Revision ${txResult.targetRevision} requires re-approval: ${txResult.title}`,
        body: `${actor.email} revised this request (Rev ${txResult.targetRevision}). Prior approvals were invalidated; ${txResult.quorumRequired} eligible director approval(s) are required again.`,
        actorId: actor.userId,
        resourceType: 'approval_request',
        resourceId: txResult.id,
        correlationId: actor.correlationId,
        payload: {
          requestId: txResult.id,
          revision: txResult.targetRevision,
          payloadHash: txResult.payloadHash,
          quorumRequired: txResult.quorumRequired,
        },
        recipients: peers,
      });
    }
  }

  return {
    payloadHash: txResult.payloadHash,
    targetRevision: txResult.targetRevision,
    invalidated: txResult.invalidated,
  };
}

export async function cancelApprovalRequest(
  db: AppDb,
  actor: ActorContext,
  requestId: string,
  reason: string,
): Promise<{ status: 'cancelled' }> {
  const result = await db.transaction(async (tx) => {
    const [req] = await tx
      .select()
      .from(approvalRequests)
      .where(eq(approvalRequests.id, requestId))
      .limit(1);
    if (!req) {
      throw new AppError({
        code: 'NOT_FOUND',
        message: 'Governance request not found.',
        statusCode: 404,
      });
    }
    // Strict requester-only cancellation: Super Administrator holds no unrestricted unilateral override.
    // Return sentinel instead of throwing inside `tx` so the denial audit persists cleanly.
    if (req.requestedByUserId !== actor.userId) {
      return { kind: 'cancel_denied_not_requester' as const, requestId: req.id };
    }
    const allowed = ALLOWED_GOVERNANCE_TRANSITIONS[req.status];
    if (!allowed.includes('cancelled')) {
      throw new AppError({
        code: 'CONFLICT',
        message: `Cannot cancel request in status "${req.status}".`,
        statusCode: 409,
      });
    }

    const updated = await tx
      .update(approvalRequests)
      .set({ status: 'cancelled', version: req.version + 1, updatedAt: new Date() })
      .where(and(eq(approvalRequests.id, req.id), eq(approvalRequests.version, req.version)))
      .returning({ id: approvalRequests.id });
    if (updated.length === 0) {
      throw new AppError({
        code: 'CONFLICT',
        message: 'Concurrent governance update detected. Refresh and retry.',
        statusCode: 409,
      });
    }

    await tx.insert(approvalComments).values({
      id: `cmt_${crypto.randomUUID().replace(/-/g, '')}`,
      requestId: req.id,
      authorUserId: actor.userId,
      kind: 'system',
      body: `Request cancelled: ${reason.trim()}`,
    });

    await recordAuditEvent(tx as unknown as AppDb, {
      actorId: actor.userId,
      actorRole: actor.role,
      category: 'governance',
      action: 'governance.request_cancelled',
      outcome: 'success',
      entityType: 'approval_request',
      entityId: req.id,
      revision: req.targetRevision,
      correlationId: actor.correlationId,
      before: { status: req.status },
      after: { status: 'cancelled', reason: reason.trim() },
    });

    return { kind: 'ok' as const, status: 'cancelled' as const };
  });

  if (result.kind === 'cancel_denied_not_requester') {
    await recordAuditEvent(db, {
      actorId: actor.userId,
      actorRole: actor.role,
      category: 'governance',
      action: 'governance.cancel_denied_not_requester',
      outcome: 'denied',
      entityType: 'approval_request',
      entityId: result.requestId,
      correlationId: actor.correlationId,
    });
    throw new AppError({
      code: 'FORBIDDEN',
      message:
        'Only the original requester may cancel this request. Exceptional administrative cancellation requires a peer-approved policy.',
      statusCode: 403,
    });
  }

  return { status: result.status };
}

/**
 * Atomically executes an approved request exactly once.
 * Never lowers quorum when eligible directors drop below required approval count.
 */
export async function executeApprovedRequest(
  db: AppDb,
  executor: ActorContext,
  requestId: string,
  confirmationPhrase?: string,
): Promise<{ executed: true; executedAtUtc: string }> {
  await requirePermission(db, executor, 'governance:requests:execute');
  const activeDirectorIds = await getActiveDirectorIds(db);

  const result = await db.transaction(async (tx) => {
    const [req] = await tx
      .select()
      .from(approvalRequests)
      .where(eq(approvalRequests.id, requestId))
      .limit(1);
    if (!req) {
      throw new AppError({
        code: 'NOT_FOUND',
        message: 'Governance request not found.',
        statusCode: 404,
      });
    }
    if (req.status === 'executed') {
      throw new AppError({
        code: 'CONFLICT',
        message: 'This governance request has already been executed.',
        statusCode: 409,
      });
    }
    if (req.status !== 'approved') {
      throw new AppError({
        code: 'CONFLICT',
        message: `Request must be approved before execution (current: "${req.status}").`,
        statusCode: 409,
      });
    }

    if (req.quorumRequired >= 2) {
      assertCriticalConfirmation(confirmationPhrase ?? '');
    }

    const eligiblePeers = new Set(activeDirectorIds.filter((id) => id !== req.requestedByUserId));
    if (eligiblePeers.size < req.quorumRequired) {
      // Return sentinel instead of throwing inside `tx` so the denial audit persists cleanly.
      return {
        kind: 'insufficient_approvers_blocked' as const,
        requestId: req.id,
        eligibleVoterCount: eligiblePeers.size,
        quorumRequired: req.quorumRequired,
      };
    }

    const validApprovals = await tx
      .select({ reviewerUserId: approvalDecisions.reviewerUserId })
      .from(approvalDecisions)
      .where(
        and(
          eq(approvalDecisions.requestId, req.id),
          eq(approvalDecisions.boundPayloadHash, req.payloadHash),
          eq(approvalDecisions.decision, 'approve'),
        ),
      );
    const uniquePeers = new Set(
      validApprovals.map((a) => a.reviewerUserId).filter((id) => eligiblePeers.has(id)),
    );
    if (uniquePeers.size < req.quorumRequired) {
      throw new AppError({
        code: 'CONFLICT',
        message: 'Approval quorum is not satisfied for current revision.',
        statusCode: 409,
      });
    }

    const now = new Date();
    // Apply approved policy toggle / threshold mutation atomically (still blocking core.* disables).
    if (req.requestType === 'policy_toggle' || req.requestType === 'critical_policy_change') {
      const polKey =
        typeof req.payloadJson.policyKey === 'string' ? req.payloadJson.policyKey : null;
      if (polKey) {
        const isCoreKey = (MANDATORY_CORE_POLICY_KEYS as readonly string[]).includes(polKey);
        const isLockedOnboarding = (LOCKED_ONBOARDING_POLICY_KEYS as readonly string[]).includes(
          polKey,
        );
        const isUnavailableIntegration = (
          UNAVAILABLE_INTEGRATION_POLICY_KEYS as readonly string[]
        ).includes(polKey);
        if ((isCoreKey || isLockedOnboarding) && req.payloadJson.isEnabled === false) {
          throw new AppError({
            code: 'FORBIDDEN',
            message: 'This security or onboarding control cannot be disabled.',
            statusCode: 403,
          });
        }
        if (isUnavailableIntegration && req.payloadJson.isEnabled === true) {
          throw new AppError({
            code: 'CONFLICT',
            message: 'External integration is not yet available for activation.',
            statusCode: 409,
          });
        }
        const [pol] = await tx
          .select()
          .from(governancePolicies)
          .where(eq(governancePolicies.key, polKey))
          .limit(1);
        if (pol) {
          const patch: Partial<typeof governancePolicies.$inferInsert> = {
            revision: pol.revision + 1,
            updatedByUserId: executor.userId,
            updatedAt: now,
          };
          if (typeof req.payloadJson.isEnabled === 'boolean') {
            patch.isEnabled = req.payloadJson.isEnabled;
          }
          if (typeof req.payloadJson.thresholdMode === 'string') {
            patch.thresholdMode = req.payloadJson.thresholdMode as GovernanceThresholdMode;
          }
          if (typeof req.payloadJson.votingPopulation === 'string') {
            patch.votingPopulation = req.payloadJson.votingPopulation as VotingPopulation;
          }
          if (
            req.payloadJson.thresholdFixedCount === null ||
            typeof req.payloadJson.thresholdFixedCount === 'number'
          ) {
            patch.thresholdFixedCount = req.payloadJson.thresholdFixedCount;
          }
          await tx.update(governancePolicies).set(patch).where(eq(governancePolicies.key, polKey));
        }
      }
    }

    // Apply approved governed urgent-publish grant/revoke for non-directors atomically.
    // Unilateral grants/revokes are strictly blocked in `setUserPermissionOverride` regardless
    // of operating mode (`initial_delivery` or `formal_director_governance`).
    if (req.requestType === 'critical_access_change') {
      const accessAction =
        typeof req.payloadJson.action === 'string' ? req.payloadJson.action : null;
      const targetUserId =
        typeof req.payloadJson.targetUserId === 'string' ? req.payloadJson.targetUserId : null;
      const permKey =
        typeof req.payloadJson.permissionKey === 'string' ? req.payloadJson.permissionKey : null;
      if (
        (accessAction === 'grant_permission' || accessAction === 'revoke_permission') &&
        targetUserId &&
        permKey === 'content:publish_urgent'
      ) {
        if (req.quorumRequired < 2) {
          throw new AppError({
            code: 'FORBIDDEN',
            message:
              'Urgent publication access changes require critical director quorum (>= 2 approvals).',
            statusCode: 403,
          });
        }
        const reason =
          typeof req.payloadJson.reason === 'string' && req.payloadJson.reason.trim().length > 0
            ? req.payloadJson.reason.trim()
            : `Approved governance request ${req.id}`;
        if (accessAction === 'grant_permission') {
          await tx
            .insert(userPermissions)
            .values({
              userId: targetUserId,
              permissionKey: 'content:publish_urgent',
              effect: 'grant',
              grantedByUserId: executor.userId,
              reason,
            })
            .onConflictDoUpdate({
              target: [userPermissions.userId, userPermissions.permissionKey],
              set: {
                effect: 'grant',
                grantedByUserId: executor.userId,
                reason,
                createdAt: now,
              },
            });
          await recordAuditEvent(tx as unknown as AppDb, {
            actorId: executor.userId,
            actorRole: executor.role,
            category: 'security',
            action: 'rbac.permission_grant',
            outcome: 'success',
            entityType: 'user',
            entityId: targetUserId,
            correlationId: executor.correlationId,
            after: {
              permissionKey: 'content:publish_urgent',
              effect: 'grant',
              governanceRequestId: req.id,
              reason,
            },
          });
        } else {
          await tx
            .insert(userPermissions)
            .values({
              userId: targetUserId,
              permissionKey: 'content:publish_urgent',
              effect: 'deny',
              grantedByUserId: executor.userId,
              reason,
            })
            .onConflictDoUpdate({
              target: [userPermissions.userId, userPermissions.permissionKey],
              set: {
                effect: 'deny',
                grantedByUserId: executor.userId,
                reason,
                createdAt: now,
              },
            });
          // Revoke active sessions immediately upon privilege reduction.
          if (targetUserId !== executor.userId) {
            await tx.delete(sessions).where(eq(sessions.userId, targetUserId));
          }
          await recordAuditEvent(tx as unknown as AppDb, {
            actorId: executor.userId,
            actorRole: executor.role,
            category: 'security',
            action: 'rbac.permission_deny',
            outcome: 'success',
            entityType: 'user',
            entityId: targetUserId,
            correlationId: executor.correlationId,
            after: {
              permissionKey: 'content:publish_urgent',
              effect: 'deny',
              governanceRequestId: req.id,
              reason,
            },
          });
        }
      } else if (accessAction === 'promote_to_director' && targetUserId) {
        if (req.quorumRequired < 2) {
          throw new AppError({
            code: 'FORBIDDEN',
            message:
              'Promoting a user to Director requires critical director quorum (>= 2 approvals).',
            statusCode: 403,
          });
        }
        const [target] = await tx
          .select({ id: users.id, email: users.email, status: users.status })
          .from(users)
          .where(eq(users.id, targetUserId))
          .limit(1);
        if (!target) {
          throw new AppError({
            code: 'NOT_FOUND',
            message: 'Target user account not found.',
            statusCode: 404,
          });
        }
        const prevRolesRows = await tx
          .select({ roleKey: userRoles.roleKey })
          .from(userRoles)
          .where(eq(userRoles.userId, targetUserId));
        const previousRoles = prevRolesRows.map((r) => r.roleKey);
        const normalizedEmail = target.email.toLowerCase();
        const reason =
          typeof req.payloadJson.reason === 'string' && req.payloadJson.reason.trim().length > 0
            ? req.payloadJson.reason.trim()
            : `Approved governance request ${req.id}`;

        await tx.delete(userRoles).where(eq(userRoles.userId, targetUserId));
        await tx.insert(userRoles).values({
          userId: targetUserId,
          roleKey: GOVERNANCE_VOTER_ROLE,
          grantedByUserId: executor.userId,
        });
        await tx
          .update(emailAllowlist)
          .set({ roleKey: GOVERNANCE_VOTER_ROLE, updatedAt: now })
          .where(eq(emailAllowlist.email, normalizedEmail));
        await tx
          .update(invitations)
          .set({ status: 'revoked' })
          .where(and(eq(invitations.email, normalizedEmail), eq(invitations.status, 'pending')));
        await tx.delete(sessions).where(eq(sessions.userId, targetUserId));

        await recordAuditEvent(tx as unknown as AppDb, {
          actorId: executor.userId,
          actorRole: executor.role,
          category: 'security',
          action: 'user.role_reassigned',
          outcome: 'success',
          entityType: 'user',
          entityId: targetUserId,
          correlationId: executor.correlationId,
          before: { roles: previousRoles },
          after: { nextRole: GOVERNANCE_VOTER_ROLE, governanceRequestId: req.id, reason },
        });
      }
    }

    const updated = await tx
      .update(approvalRequests)
      .set({
        status: 'executed',
        executedAt: now,
        executedByUserId: executor.userId,
        version: req.version + 1,
        updatedAt: now,
      })
      .where(
        and(
          eq(approvalRequests.id, req.id),
          eq(approvalRequests.status, 'approved'),
          eq(approvalRequests.version, req.version),
        ),
      )
      .returning({ id: approvalRequests.id });

    if (updated.length === 0) {
      throw new AppError({
        code: 'CONFLICT',
        message: 'Request was already executed concurrently.',
        statusCode: 409,
      });
    }

    await recordAuditEvent(tx as unknown as AppDb, {
      actorId: executor.userId,
      actorRole: executor.role,
      category: 'governance',
      action: 'governance.request_executed',
      outcome: 'success',
      entityType: 'approval_request',
      entityId: req.id,
      revision: req.targetRevision,
      correlationId: executor.correlationId,
      before: { status: 'approved' },
      after: { status: 'executed', payloadHash: req.payloadHash, peers: Array.from(uniquePeers) },
    });

    return { kind: 'ok' as const, executed: true as const, executedAtUtc: now.toISOString() };
  });

  if (result.kind === 'insufficient_approvers_blocked') {
    await recordAuditEvent(db, {
      actorId: executor.userId,
      actorRole: executor.role,
      category: 'governance',
      action: 'governance.insufficient_approvers_blocked',
      outcome: 'denied',
      entityType: 'approval_request',
      entityId: result.requestId,
      correlationId: executor.correlationId,
      metadata: {
        eligibleVoterCount: result.eligibleVoterCount,
        quorumRequired: result.quorumRequired,
      },
    });
    throw new AppError({
      code: 'CONFLICT',
      message: `Deadlock: only ${result.eligibleVoterCount} eligible director(s) remain, fewer than required quorum of ${result.quorumRequired}. Quorum is never silently reduced.`,
      statusCode: 409,
    });
  }

  return { executed: result.executed, executedAtUtc: result.executedAtUtc };
}

/**
 * Configurable governance policy toggle (M04+: 05-S01, 05-S02, 16-S01).
 * - Mandatory core controls can NEVER be disabled.
 * - Requires typed confirmation phrase `I CONFIRM` + audit record.
 * - In `formal_director_governance` mode, disabling a workflow/restriction requires peer approval.
 */
export async function toggleGovernancePolicy(
  db: AppDb,
  actor: ActorContext,
  input: {
    policyKey: string;
    isEnabled: boolean;
    confirmationPhrase: string;
    reason: string;
  },
): Promise<{ status: 'updated' | 'approval_requested'; requestId?: string; revision?: number }> {
  await requirePermission(db, actor, 'governance:policies:manage');
  assertCriticalConfirmation(input.confirmationPhrase);

  const [policy] = await db
    .select()
    .from(governancePolicies)
    .where(eq(governancePolicies.key, input.policyKey))
    .limit(1);

  if (!policy) {
    throw new AppError({
      code: 'NOT_FOUND',
      message: 'Governance policy not found.',
      statusCode: 404,
    });
  }

  const isCoreKey = (MANDATORY_CORE_POLICY_KEYS as readonly string[]).includes(policy.key);
  const isLockedOnboarding = (LOCKED_ONBOARDING_POLICY_KEYS as readonly string[]).includes(
    policy.key,
  );
  const isUnavailableIntegration = (
    UNAVAILABLE_INTEGRATION_POLICY_KEYS as readonly string[]
  ).includes(policy.key);

  if ((policy.isMandatoryCore || isCoreKey) && !input.isEnabled) {
    await recordAuditEvent(db, {
      actorId: actor.userId,
      actorRole: actor.role,
      category: 'security',
      action: 'governance.core_policy_disable_blocked',
      outcome: 'denied',
      entityType: 'governance_policy',
      entityId: policy.key,
      correlationId: actor.correlationId,
      metadata: { reason: input.reason },
    });
    throw new AppError({
      code: 'FORBIDDEN',
      message: 'Mandatory core security controls cannot be disabled through governance settings.',
      statusCode: 403,
    });
  }

  if (isLockedOnboarding && !input.isEnabled) {
    await recordAuditEvent(db, {
      actorId: actor.userId,
      actorRole: actor.role,
      category: 'security',
      action: 'governance.policy_disable_blocked',
      outcome: 'denied',
      entityType: 'governance_policy',
      entityId: policy.key,
      correlationId: actor.correlationId,
      metadata: { reason: input.reason },
    });
    throw new AppError({
      code: 'FORBIDDEN',
      message:
        'Strict invitation-only onboarding cannot be disabled because public registration is not authorized.',
      statusCode: 403,
    });
  }

  if (isUnavailableIntegration && input.isEnabled) {
    throw new AppError({
      code: 'CONFLICT',
      message: 'GitHub peer-review enforcement is not yet integrated and cannot be enabled yet.',
      statusCode: 409,
    });
  }

  const mode = await getOperatingMode(db);
  if (mode === 'formal_director_governance' && !input.isEnabled) {
    const req = await createApprovalRequest(db, actor, {
      requestType: 'policy_toggle',
      title: `Disable policy: ${policy.label}`,
      summary: `Request to disable configurable policy "${policy.key}". Reason: ${input.reason}`,
      targetResourceType: 'governance_policy',
      targetResourceId: policy.key,
      targetRevision: policy.revision,
      payload: {
        policyKey: policy.key,
        isEnabled: input.isEnabled,
        reason: input.reason,
      },
    });
    return { status: 'approval_requested', requestId: req.id };
  }

  const nextRevision = policy.revision + 1;
  await db
    .update(governancePolicies)
    .set({
      isEnabled: input.isEnabled,
      revision: nextRevision,
      updatedByUserId: actor.userId,
      updatedAt: new Date(),
    })
    .where(eq(governancePolicies.key, policy.key));

  await recordAuditEvent(db, {
    actorId: actor.userId,
    actorRole: actor.role,
    category: 'governance',
    action: input.isEnabled ? 'governance.policy_enabled' : 'governance.policy_disabled',
    outcome: 'success',
    entityType: 'governance_policy',
    entityId: policy.key,
    revision: nextRevision,
    correlationId: actor.correlationId,
    before: { isEnabled: policy.isEnabled },
    after: { isEnabled: input.isEnabled, reason: input.reason },
  });

  return { status: 'updated', revision: nextRevision };
}

/**
 * Updates a policy's configurable approval threshold mode, fixed count, or voting population.
 * - Mandatory core controls cannot be weakened.
 * - In `formal_director_governance`, ANY weakening change requires dual director approval.
 * - Fails closed when insufficient eligible approvers exist to approve the change.
 */
export async function updateGovernancePolicyThreshold(
  db: AppDb,
  actor: ActorContext,
  input: {
    policyKey: string;
    thresholdMode: GovernanceThresholdMode;
    thresholdFixedCount?: number | null;
    votingPopulation: VotingPopulation;
    confirmationPhrase: string;
    reason: string;
  },
): Promise<{ status: 'updated' | 'approval_requested'; requestId?: string; revision?: number }> {
  await requirePermission(db, actor, 'governance:policies:manage');
  assertCriticalConfirmation(input.confirmationPhrase);

  const [policy] = await db
    .select()
    .from(governancePolicies)
    .where(eq(governancePolicies.key, input.policyKey))
    .limit(1);
  if (!policy) {
    throw new AppError({
      code: 'NOT_FOUND',
      message: 'Governance policy not found.',
      statusCode: 404,
    });
  }

  const activeDirectors = await getActiveDirectorIds(db);
  const weakens = isPolicyThresholdWeakening(
    {
      thresholdMode: policy.thresholdMode as GovernanceThresholdMode,
      thresholdFixedCount: policy.thresholdFixedCount,
      votingPopulation: policy.votingPopulation as VotingPopulation,
      minimumFloor: policy.requiredQuorum,
    },
    {
      thresholdMode: input.thresholdMode,
      thresholdFixedCount: input.thresholdFixedCount ?? null,
      votingPopulation: input.votingPopulation,
      minimumFloor: 1,
    },
    activeDirectors.length,
  );

  if (
    (policy.isMandatoryCore ||
      (LOCKED_ONBOARDING_POLICY_KEYS as readonly string[]).includes(policy.key) ||
      (UNAVAILABLE_INTEGRATION_POLICY_KEYS as readonly string[]).includes(policy.key)) &&
    weakens
  ) {
    throw new AppError({
      code: 'FORBIDDEN',
      message: 'Approval thresholds for locked or unavailable policies cannot be weakened.',
      statusCode: 403,
    });
  }

  const mode = await getOperatingMode(db);
  if (mode === 'formal_director_governance' && weakens) {
    const req = await createApprovalRequest(db, actor, {
      requestType: 'critical_policy_change',
      title: `Update threshold: ${policy.label}`,
      summary: `Request to change "${policy.key}" threshold to ${input.thresholdMode} (${input.votingPopulation}). Reason: ${input.reason}`,
      targetResourceType: 'governance_policy',
      targetResourceId: policy.key,
      targetRevision: policy.revision,
      payload: {
        policyKey: policy.key,
        thresholdMode: input.thresholdMode,
        thresholdFixedCount: input.thresholdFixedCount ?? null,
        votingPopulation: input.votingPopulation,
        reason: input.reason,
      },
    });
    return { status: 'approval_requested', requestId: req.id };
  }

  const computed = computeApprovalThreshold({
    thresholdMode: input.thresholdMode,
    thresholdFixedCount: input.thresholdFixedCount ?? null,
    votingPopulation: input.votingPopulation,
    minimumFloor: 1,
    activeDirectorCount: activeDirectors.length,
    requesterIsActiveDirector: activeDirectors.includes(actor.userId),
  });

  const nextRevision = policy.revision + 1;
  await db
    .update(governancePolicies)
    .set({
      thresholdMode: input.thresholdMode,
      thresholdFixedCount: input.thresholdFixedCount ?? null,
      votingPopulation: input.votingPopulation,
      requiredQuorum: computed.requiredApprovalCount,
      revision: nextRevision,
      updatedByUserId: actor.userId,
      updatedAt: new Date(),
    })
    .where(eq(governancePolicies.key, policy.key));

  await recordAuditEvent(db, {
    actorId: actor.userId,
    actorRole: actor.role,
    category: 'governance',
    action: 'governance.policy_threshold_updated',
    outcome: 'success',
    entityType: 'governance_policy',
    entityId: policy.key,
    revision: nextRevision,
    correlationId: actor.correlationId,
    before: {
      thresholdMode: policy.thresholdMode,
      thresholdFixedCount: policy.thresholdFixedCount,
      votingPopulation: policy.votingPopulation,
      requiredQuorum: policy.requiredQuorum,
    },
    after: {
      thresholdMode: input.thresholdMode,
      thresholdFixedCount: input.thresholdFixedCount ?? null,
      votingPopulation: input.votingPopulation,
      requiredQuorum: computed.requiredApprovalCount,
      reason: input.reason,
    },
  });

  return { status: 'updated', revision: nextRevision };
}

export async function listGovernanceRequests(db: AppDb) {
  const requests = await db
    .select()
    .from(approvalRequests)
    .orderBy(desc(approvalRequests.createdAt))
    .limit(50);

  const decisions = await db
    .select()
    .from(approvalDecisions)
    .orderBy(desc(approvalDecisions.createdAt));

  const comments = await db
    .select()
    .from(approvalComments)
    .orderBy(desc(approvalComments.createdAt));

  return requests.map((req) => ({
    ...req,
    decisions: decisions.filter((d) => d.requestId === req.id),
    comments: comments.filter((c) => c.requestId === req.id),
  }));
}
