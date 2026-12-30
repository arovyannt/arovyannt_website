import { z } from 'zod';

/**
 * Governance engine, director approval lifecycle, policy toggles, and critical actions.
 * Requirement refs: 05-M05, 05-M08..05-M14, 05-S01, 05-S02, 16-S01.
 */

export const CRITICAL_CONFIRMATION_PHRASE = 'I CONFIRM' as const;

export const GovernanceOperatingModeSchema = z.enum([
  'initial_delivery',
  'formal_director_governance',
]);
export type GovernanceOperatingMode = z.infer<typeof GovernanceOperatingModeSchema>;

export const GovernanceRequestTypeSchema = z.enum([
  'routine_publication',
  'critical_deletion',
  'critical_access_change',
  'critical_policy_change',
  'policy_toggle',
]);
export type GovernanceRequestType = z.infer<typeof GovernanceRequestTypeSchema>;

export const GovernanceRequestStatusSchema = z.enum([
  'pending',
  'changes_requested',
  'approved',
  'rejected',
  'invalidated',
  'executed',
  'cancelled',
]);
export type GovernanceRequestStatus = z.infer<typeof GovernanceRequestStatusSchema>;

export const GovernanceDecisionTypeSchema = z.enum(['approve', 'reject', 'request_changes']);
export type GovernanceDecisionType = z.infer<typeof GovernanceDecisionTypeSchema>;

export const GovernancePolicyCategorySchema = z.enum([
  'business_workflow',
  'operational_restriction',
  'github_policy',
]);
export type GovernancePolicyCategory = z.infer<typeof GovernancePolicyCategorySchema>;

export const GovernanceThresholdModeSchema = z.enum([
  'fixed_count',
  'all_other_active_directors',
  'simple_majority',
  'supermajority_two_thirds',
]);
export type GovernanceThresholdMode = z.infer<typeof GovernanceThresholdModeSchema>;

export const VotingPopulationSchema = z.enum([
  'active_directors_excluding_requester',
  'all_active_directors',
]);
export type VotingPopulation = z.infer<typeof VotingPopulationSchema>;

export const MANDATORY_CORE_POLICY_KEYS = [
  'core.authentication',
  'core.server_authorization',
  'core.mandatory_mfa',
  'core.secret_protection',
  'core.audit_integrity',
  'core.input_validation',
] as const;

/** Policies locked pending explicit owner policy approval (public registration is unauthorized). */
export const LOCKED_ONBOARDING_POLICY_KEYS = ['restriction.strict_invite_only'] as const;

/** Policies awaiting external integration before activation is permitted. */
export const UNAVAILABLE_INTEGRATION_POLICY_KEYS = ['github.peer_review_policy'] as const;

export const CriticalConfirmationSchema = z.object({
  confirmationPhrase: z.string().refine((val) => val.trim() === CRITICAL_CONFIRMATION_PHRASE, {
    message: `Type "${CRITICAL_CONFIRMATION_PHRASE}" to confirm this critical action.`,
  }),
  reason: z.string().trim().min(5, 'Provide a brief reason (minimum 5 characters).').max(500),
});

export const CreateApprovalRequestSchema = z.object({
  requestType: GovernanceRequestTypeSchema,
  title: z.string().trim().min(4).max(160),
  summary: z.string().trim().min(10).max(1000),
  targetResourceType: z.string().trim().min(2).max(80),
  targetResourceId: z.string().trim().min(1).max(128),
  targetRevision: z.number().int().nonnegative().default(1),
  payload: z.record(z.string(), z.unknown()),
});

export const SubmitGovernanceDecisionSchema = z.object({
  requestId: z.string().min(1),
  decision: GovernanceDecisionTypeSchema,
  comment: z.string().trim().max(1000).optional(),
  expectedPayloadHash: z.string().regex(/^[a-f0-9]{64}$/),
});

export const ReviseApprovalRequestSchema = z.object({
  requestId: z.string().min(1),
  summary: z.string().trim().min(10).max(1000),
  payload: z.record(z.string(), z.unknown()),
  comment: z.string().trim().min(3).max(1000),
});

export const ToggleGovernancePolicySchema = z.object({
  policyKey: z.string().min(3).max(120),
  isEnabled: z.boolean(),
  confirmationPhrase: z.string().refine((val) => val.trim() === CRITICAL_CONFIRMATION_PHRASE, {
    message: `Type "${CRITICAL_CONFIRMATION_PHRASE}" to change a governance policy.`,
  }),
  reason: z.string().trim().min(5).max(500),
});

export const UpdateGovernancePolicyThresholdSchema = z.object({
  policyKey: z.string().min(3).max(120),
  thresholdMode: GovernanceThresholdModeSchema,
  thresholdFixedCount: z.number().int().min(1).max(50).nullable().optional(),
  votingPopulation: VotingPopulationSchema.default('active_directors_excluding_requester'),
  confirmationPhrase: z.string().refine((val) => val.trim() === CRITICAL_CONFIRMATION_PHRASE, {
    message: `Type "${CRITICAL_CONFIRMATION_PHRASE}" to change an approval threshold.`,
  }),
  reason: z.string().trim().min(5).max(500),
});

/** Allowed state machine transitions for governance approval requests. */
export const ALLOWED_GOVERNANCE_TRANSITIONS: Record<
  GovernanceRequestStatus,
  readonly GovernanceRequestStatus[]
> = {
  pending: ['changes_requested', 'approved', 'rejected', 'invalidated', 'cancelled'],
  changes_requested: ['pending', 'invalidated', 'rejected', 'cancelled'],
  approved: ['executed', 'invalidated', 'cancelled'],
  rejected: [],
  invalidated: ['pending', 'cancelled'],
  executed: [],
  cancelled: [],
};

/**
 * Default minimum peer approval count for standard 3-director baseline.
 * Routine publication: 1 other active director.
 * Critical operations & policy weakening: 2 other active directors (both others when 3 active).
 */
export function getRequiredQuorum(requestType: GovernanceRequestType): 1 | 2 {
  if (requestType === 'routine_publication') {
    return 1;
  }
  return 2;
}

export interface ThresholdComputationInput {
  thresholdMode: GovernanceThresholdMode;
  thresholdFixedCount?: number | null;
  votingPopulation: VotingPopulation;
  /** Minimum safe floor preserved even if active directors temporarily drop (prevents silent downgrade). */
  minimumFloor?: number;
  activeDirectorCount: number;
  requesterIsActiveDirector: boolean;
}

export interface ThresholdComputationResult {
  eligibleVoterCount: number;
  eligibleDenominator: number;
  requiredApprovalCount: number;
  /** True when fewer eligible peer voters exist than required — caller MUST fail closed, never lower quorum. */
  insufficientApprovers: boolean;
  ruleSummary: string;
}

/**
 * Computes exact eligible voting population, denominator, required approvals,
 * and deadlock state without ever silently reducing the required quorum.
 */
export function computeApprovalThreshold(
  input: ThresholdComputationInput,
): ThresholdComputationResult {
  const active = Math.max(0, input.activeDirectorCount);
  const eligibleVoterCount = Math.max(0, input.requesterIsActiveDirector ? active - 1 : active);
  const eligibleDenominator =
    input.votingPopulation === 'all_active_directors' ? active : eligibleVoterCount;
  const floor = Math.max(1, input.minimumFloor ?? 1);

  let computed = floor;
  let ruleSummary = '';

  switch (input.thresholdMode) {
    case 'fixed_count': {
      computed = Math.max(floor, input.thresholdFixedCount ?? floor);
      ruleSummary = `Fixed minimum: ${computed} eligible director approval(s)`;
      break;
    }
    case 'all_other_active_directors': {
      computed = Math.max(floor, eligibleVoterCount);
      ruleSummary = `All other active directors (minimum floor ${floor})`;
      break;
    }
    case 'simple_majority': {
      const maj = eligibleDenominator > 0 ? Math.floor(eligibleDenominator / 2) + 1 : floor;
      computed = Math.max(floor, maj);
      ruleSummary = `Simple majority (>50%) of ${eligibleDenominator} (${input.votingPopulation})`;
      break;
    }
    case 'supermajority_two_thirds': {
      const sup = eligibleDenominator > 0 ? Math.ceil((eligibleDenominator * 2) / 3) : floor;
      computed = Math.max(floor, sup);
      ruleSummary = `Two-thirds supermajority of ${eligibleDenominator} (${input.votingPopulation})`;
      break;
    }
  }

  return {
    eligibleVoterCount,
    eligibleDenominator,
    requiredApprovalCount: computed,
    insufficientApprovers: eligibleVoterCount < computed,
    ruleSummary,
  };
}

/**
 * Returns true if proposed policy threshold change weakens protection compared to current policy
 * at the active director population.
 */
export function isPolicyThresholdWeakening(
  current: {
    thresholdMode: GovernanceThresholdMode;
    thresholdFixedCount?: number | null;
    votingPopulation: VotingPopulation;
    minimumFloor?: number;
  },
  proposed: {
    thresholdMode: GovernanceThresholdMode;
    thresholdFixedCount?: number | null;
    votingPopulation: VotingPopulation;
    minimumFloor?: number;
  },
  activeDirectorCount: number,
): boolean {
  const curEval = computeApprovalThreshold({
    ...current,
    activeDirectorCount,
    requesterIsActiveDirector: true,
  });
  const propEval = computeApprovalThreshold({
    ...proposed,
    activeDirectorCount,
    requesterIsActiveDirector: true,
  });
  return (
    propEval.requiredApprovalCount < curEval.requiredApprovalCount ||
    (current.thresholdMode === 'all_other_active_directors' &&
      proposed.thresholdMode !== 'all_other_active_directors') ||
    (current.thresholdMode === 'supermajority_two_thirds' &&
      (proposed.thresholdMode === 'simple_majority' || proposed.thresholdMode === 'fixed_count'))
  );
}
