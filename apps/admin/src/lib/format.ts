import { ROLE_LABELS, type RoleKey } from '@arovyannt/contracts';

const AUDIT_ACTION_LABELS: Record<string, string> = {
  'auth.password_signin_primary_ok': 'Password sign-in verified',
  'auth.password_signin_failed': 'Password sign-in failed',
  'auth.reauthenticated': 'Fresh re-authentication verified',
  'auth.password_reset_completed': 'Password reset completed',
  'mfa.enrolled': 'MFA enrolled',
  'mfa.challenge_passed': 'MFA challenge passed',
  'mfa.totp_failed': 'Authenticator verification failed',
  'mfa.totp_replay_blocked': 'Replayed authenticator code blocked',
  'mfa.recovery_code_used': 'Recovery code redeemed',
  'mfa.recovery_code_failed': 'Invalid recovery code attempt',
  'mfa.recovery_codes_regenerated': 'Recovery codes regenerated',
  'session.revoked': 'Session revoked',
  'session.revoked_others': 'Other sessions revoked',
  'rbac.permission_denied': 'Access denied (RBAC)',
  'rbac.permission_grant': 'Permission override granted',
  'rbac.permission_deny': 'Permission override denied',
  'rbac.permission_clear': 'Permission override cleared',
  'rbac.permission_override_blocked_governance_required':
    'Urgent-publish override blocked (governance required)',
  'user.suspended': 'Account suspended',
  'user.reactivated': 'Account reactivated',
  'user.role_reassigned': 'User role reassigned',
  'user.role_reassignment_blocked_governance_required':
    'Director promotion blocked (governance required)',
  'allowlist.allowed': 'Email added to allowlist',
  'allowlist.revoked': 'Email revoked from allowlist',
  'invitation.created': 'Invitation created',
  'invitation.reissued': 'Invitation reissued',
  'invitation.revoked': 'Invitation revoked',
  'invitation.accepted': 'Invitation accepted',
  'governance.mode_changed': 'Governance mode changed',
  'governance.request_created': 'Approval request created',
  'governance.request_type_denied': 'Governance request type denied',
  'governance.request_cancelled': 'Approval request cancelled',
  'governance.request_executed': 'Approved request executed',
  'governance.request_noted': 'Approval request noted',
  'governance.approvals_invalidated': 'Prior approvals invalidated',
  'governance.decision_approve': 'Peer approval recorded',
  'governance.decision_reject': 'Peer rejection recorded',
  'governance.decision_request_changes': 'Changes requested on review',
  'governance.self_approval_blocked': 'Self-approval blocked',
  'governance.non_director_vote_blocked': 'Non-director vote blocked',
  'governance.insufficient_approvers_blocked': 'Insufficient approvers (deadlock)',
  'governance.policy_enabled': 'Governance policy enabled',
  'governance.policy_disabled': 'Governance policy disabled',
  'governance.policy_disable_blocked': 'Policy disable blocked',
  'governance.core_policy_disable_blocked': 'Core policy disable blocked',
  'governance.policy_threshold_updated': 'Approval threshold updated',
  'bootstrap.initial_admin_created': 'Initial administrator bootstrapped',
  'security.mfa_compromise_remediated': 'MFA credentials reset for remediation',
};

const REQUEST_TYPE_LABELS: Record<string, string> = {
  routine_publication: 'Routine publication',
  critical_deletion: 'Critical deletion',
  critical_access_change: 'Critical access change',
  critical_policy_change: 'Critical policy change',
  policy_toggle: 'Policy toggle',
};

const THRESHOLD_MODE_LABELS: Record<string, string> = {
  fixed_count: 'Fixed count',
  all_other_active_directors: 'All other active directors',
  simple_majority: 'Simple majority (>50%)',
  supermajority_two_thirds: 'Two-thirds supermajority',
};

const VOTING_POPULATION_LABELS: Record<string, string> = {
  active_directors_excluding_requester: 'Active directors excluding requester',
  all_active_directors: 'All active directors',
};

export function formatRoleLabel(roleKey: string | null | undefined): string {
  if (!roleKey) return 'None';
  if (roleKey in ROLE_LABELS) return ROLE_LABELS[roleKey as RoleKey];
  if (roleKey === 'anonymous') return 'Unauthenticated';
  return roleKey
    .split('_')
    .map((part) => (part ? part[0]!.toUpperCase() + part.slice(1) : ''))
    .join(' ');
}

export function formatAuditAction(action: string): string {
  if (action in AUDIT_ACTION_LABELS) return AUDIT_ACTION_LABELS[action]!;
  return action.replace(/[._]/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function formatRequestType(requestType: string): string {
  return REQUEST_TYPE_LABELS[requestType] ?? requestType.replace(/_/g, ' ');
}

export function formatThresholdMode(mode: string | undefined): string {
  if (!mode) return 'Default policy';
  return THRESHOLD_MODE_LABELS[mode] ?? mode.replace(/_/g, ' ');
}

export function formatVotingPopulation(pop: string | undefined): string {
  if (!pop) return 'Active directors excluding requester';
  return VOTING_POPULATION_LABELS[pop] ?? pop.replace(/_/g, ' ');
}

export function formatDeliveryProvider(provider: string): string {
  switch (provider) {
    case 'local_test':
      return 'Simulated delivery (local)';
    case 'resend':
      return 'Resend email';
    case 'in_app':
      return 'In-app inbox';
    case 'telegram_stub':
      return 'Telegram (not yet active)';
    default:
      return provider;
  }
}

export function formatDeliveryStatus(status: string, provider: string): string {
  if (provider === 'local_test' && status === 'sent') return 'Simulated';
  if (provider === 'resend' && status === 'sent') return 'Accepted by provider';
  if (status === 'suppressed') return 'Not active';
  return status[0] ? status[0].toUpperCase() + status.slice(1) : status;
}

export function formatUtcTimestamp(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return '—';
  return `${date.toISOString().replace('T', ' ').slice(0, 19)} UTC`;
}

/**
 * Formats timestamps in the viewer's local timezone while clearly labelling the timezone abbreviation.
 * Intended for client display; always keep UTC available in forensic detail views.
 */
export function formatLocalTimestamp(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat(undefined, {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
      timeZoneName: 'short',
    }).format(date);
  } catch {
    return formatUtcTimestamp(date);
  }
}

export function formatReadinessLabel(status: string): string {
  switch (status) {
    case 'active_ready':
      return 'Active & ready';
    case 'pending_mfa':
      return 'Pending MFA setup';
    case 'allowlist_revoked':
      return 'Allowlist revoked';
    case 'suspended':
      return 'Suspended';
    default:
      return status;
  }
}

export function formatRequestLifecycleLabel(status: string | null | undefined): string | null {
  if (!status) return null;
  switch (status) {
    case 'pending':
      return 'Pending review';
    case 'changes_requested':
      return 'Changes requested';
    case 'approved':
      return 'Approved';
    case 'rejected':
      return 'Rejected';
    case 'invalidated':
      return 'Superseded / invalidated';
    case 'executed':
      return 'Completed (executed)';
    case 'cancelled':
      return 'Cancelled';
    case 'unavailable':
      return 'Unavailable';
    default:
      return status;
  }
}
