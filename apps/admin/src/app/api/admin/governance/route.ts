import { asc, eq } from 'drizzle-orm';
import { type NextRequest } from 'next/server';
import { z } from 'zod';
import {
  cancelApprovalRequest,
  createApprovalRequest,
  executeApprovedRequest,
  getActiveDirectorIds,
  getOperatingMode,
  listGovernanceRequests,
  reviseApprovalRequest,
  setOperatingMode,
  submitGovernanceDecision,
  toggleGovernancePolicy,
  updateGovernancePolicyThreshold,
} from '@arovyannt/auth';
import {
  CreateApprovalRequestSchema,
  GovernanceOperatingModeSchema,
  ReviseApprovalRequestSchema,
  SubmitGovernanceDecisionSchema,
  ToggleGovernancePolicySchema,
  UpdateGovernancePolicyThresholdSchema,
} from '@arovyannt/contracts';
import { approvalRequests, getAdminRuntimeEnv, governancePolicies } from '@arovyannt/db';
import { AppError } from '@arovyannt/utils';
import { apiError, apiOk, assertGuardAccess, requireApiAuth } from '../../../../lib/admin-context';

export const dynamic = 'force-dynamic';

const GovernanceMutationSchema = z.discriminatedUnion('action', [
  CreateApprovalRequestSchema.extend({ action: z.literal('create_request') }),
  SubmitGovernanceDecisionSchema.extend({ action: z.literal('decision') }),
  ReviseApprovalRequestSchema.extend({ action: z.literal('revise') }),
  z.object({
    action: z.literal('cancel_request'),
    requestId: z.string().min(1),
    reason: z.string().trim().min(5).max(500),
  }),
  z.object({
    action: z.literal('execute'),
    requestId: z.string().min(1),
    confirmationPhrase: z.string().optional(),
  }),
  ToggleGovernancePolicySchema.extend({ action: z.literal('toggle_policy') }),
  UpdateGovernancePolicyThresholdSchema.extend({ action: z.literal('update_threshold') }),
  z.object({
    action: z.literal('set_mode'),
    mode: GovernanceOperatingModeSchema,
    confirmationPhrase: z.string(),
    reason: z.string().trim().min(5).max(500),
  }),
]);

export async function GET(req: NextRequest) {
  try {
    const { db, actor, guard } = await requireApiAuth(req, {
      permission: 'governance:requests:read',
    });
    const perms = guard.permissions ?? new Set();
    const runtime = getAdminRuntimeEnv();

    const canReadPolicies = perms.has('governance:policies:read');
    const [operatingMode, policies, requests, activeDirectors] = await Promise.all([
      getOperatingMode(db),
      canReadPolicies
        ? db.select().from(governancePolicies).orderBy(asc(governancePolicies.key))
        : Promise.resolve([]),
      listGovernanceRequests(db),
      getActiveDirectorIds(db),
    ]);

    return apiOk({
      currentUserId: actor.userId,
      isFresh: Boolean(guard.isCriticalFresh),
      isRoutineFresh: Boolean(guard.isRoutineFresh),
      isCriticalFresh: Boolean(guard.isCriticalFresh),
      freshAuthPolicy: {
        routineMinutes: guard.policy?.routineFreshAuthWindowMinutes ?? 40,
        criticalMinutes: guard.policy?.criticalFreshAuthWindowMinutes ?? 5,
      },
      isProduction: runtime.appEnv === 'production',
      activeDirectorCount: activeDirectors.length,
      canCreateRequests: perms.has('governance:requests:create'),
      canReadPolicies,
      canManagePolicies: perms.has('governance:policies:manage'),
      canManageMode: perms.has('governance:mode:manage'),
      canReview: perms.has('governance:requests:review'),
      canExecute: perms.has('governance:requests:execute'),
      operatingMode,
      policies,
      requests,
    });
  } catch (err) {
    return apiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { db, actor, guard } = await requireApiAuth(req);
    const parsed = GovernanceMutationSchema.safeParse(await req.json());
    if (!parsed.success) {
      throw new AppError({
        code: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message ?? 'Invalid governance payload.',
        statusCode: 400,
      });
    }

    const input = parsed.data;

    if (input.action === 'create_request') {
      const res = await createApprovalRequest(db, actor, {
        requestType: input.requestType,
        title: input.title,
        summary: input.summary,
        targetResourceType: input.targetResourceType,
        targetResourceId: input.targetResourceId,
        targetRevision: input.targetRevision,
        payload: input.payload,
      });
      return apiOk(res, 201);
    }

    if (input.action === 'decision') {
      const res = await submitGovernanceDecision(db, actor, {
        requestId: input.requestId,
        decision: input.decision,
        comment: input.comment,
        expectedPayloadHash: input.expectedPayloadHash,
      });
      return apiOk(res);
    }

    if (input.action === 'revise') {
      const res = await reviseApprovalRequest(db, actor, {
        requestId: input.requestId,
        summary: input.summary,
        payload: input.payload,
        comment: input.comment,
      });
      return apiOk(res);
    }

    if (input.action === 'cancel_request') {
      const res = await cancelApprovalRequest(db, actor, input.requestId, input.reason);
      return apiOk(res);
    }

    if (input.action === 'execute') {
      const [reqRow] = await db
        .select({ quorumRequired: approvalRequests.quorumRequired })
        .from(approvalRequests)
        .where(eq(approvalRequests.id, input.requestId))
        .limit(1);
      const isCriticalExec = !reqRow || reqRow.quorumRequired >= 2;
      await assertGuardAccess(db, guard, actor, {
        permission: 'governance:requests:execute',
        operationKey: isCriticalExec
          ? 'governance.request.execute_critical'
          : 'governance.request.execute_routine',
      });
      const res = await executeApprovedRequest(
        db,
        actor,
        input.requestId,
        input.confirmationPhrase,
      );
      return apiOk(res);
    }

    if (input.action === 'toggle_policy') {
      await assertGuardAccess(db, guard, actor, {
        permission: 'governance:policies:manage',
        operationKey: 'governance.policy.toggle',
      });
      const res = await toggleGovernancePolicy(db, actor, {
        policyKey: input.policyKey,
        isEnabled: input.isEnabled,
        confirmationPhrase: input.confirmationPhrase,
        reason: input.reason,
      });
      return apiOk(res);
    }

    if (input.action === 'update_threshold') {
      await assertGuardAccess(db, guard, actor, {
        permission: 'governance:policies:manage',
        operationKey: 'governance.policy.threshold_update',
      });
      const res = await updateGovernancePolicyThreshold(db, actor, {
        policyKey: input.policyKey,
        thresholdMode: input.thresholdMode,
        thresholdFixedCount: input.thresholdFixedCount ?? null,
        votingPopulation: input.votingPopulation,
        confirmationPhrase: input.confirmationPhrase,
        reason: input.reason,
      });
      return apiOk(res);
    }

    if (input.action === 'set_mode') {
      await assertGuardAccess(db, guard, actor, {
        permission: 'governance:mode:manage',
        operationKey: 'governance.mode.change',
      });
      const res = await setOperatingMode(
        db,
        actor,
        input.mode,
        input.confirmationPhrase,
        input.reason,
      );
      return apiOk(res);
    }

    throw new AppError({
      code: 'VALIDATION_ERROR',
      message: 'Unsupported governance action.',
      statusCode: 400,
    });
  } catch (err) {
    return apiError(err);
  }
}
