'use client';

import { useState } from 'react';
import { Lock } from 'lucide-react';
import { Button, StatusBadge } from '@arovyannt/ui';
import {
  computeApprovalThreshold,
  LOCKED_ONBOARDING_POLICY_KEYS,
  UNAVAILABLE_INTEGRATION_POLICY_KEYS,
  type GovernanceOperatingMode,
  type GovernanceRequestType,
  type GovernanceThresholdMode,
  type VotingPopulation,
} from '@arovyannt/contracts';
import {
  formatRequestLifecycleLabel,
  formatRequestType,
  formatThresholdMode,
  formatVotingPopulation,
} from '../lib/format';
import { CriticalActionDialog } from './critical-action-dialog';
import { LocalTimestamp } from './local-timestamp';
import { EmptyState, NoticeBanner, PageHeader, SectionCard } from './ui-helpers';

export interface GovernancePolicyRow {
  key: string;
  label: string;
  description: string;
  category: string;
  isEnabled: boolean;
  isMandatoryCore: boolean;
  requiredQuorum?: number;
  thresholdMode?: string;
  thresholdFixedCount?: number | null;
  votingPopulation?: string;
  revision: number;
}

export interface GovernanceRequestRow {
  id: string;
  requestType: string;
  title: string;
  summary: string;
  targetResourceType: string;
  targetResourceId: string;
  targetRevision: number;
  payloadHash: string;
  quorumRequired: number;
  thresholdMode?: string;
  votingPopulation?: string;
  eligibleVoterCount?: number;
  eligibleDenominator?: number;
  deadlockState?: boolean;
  status: string;
  operatingMode: string;
  requestedByUserId: string;
  executedAt: string | null;
  createdAt: string;
  decisions: Array<{
    id: string;
    reviewerUserId: string;
    boundPayloadHash: string;
    decision: string;
    comment: string;
    createdAt: string;
  }>;
  comments: Array<{
    id: string;
    authorUserId: string;
    kind: string;
    body: string;
    createdAt: string;
  }>;
}

export interface GovernanceData {
  currentUserId: string;
  isFresh: boolean;
  isRoutineFresh: boolean;
  isCriticalFresh: boolean;
  freshAuthPolicy: {
    routineMinutes: number;
    criticalMinutes: number;
  };
  isProduction: boolean;
  activeDirectorCount: number;
  canCreateRequests: boolean;
  canReadPolicies: boolean;
  canManagePolicies: boolean;
  canManageMode: boolean;
  canReview: boolean;
  canExecute: boolean;
  operatingMode: GovernanceOperatingMode;
  policies: GovernancePolicyRow[];
  requests: GovernanceRequestRow[];
}

export function GovernanceView({ initialData }: { initialData: GovernanceData }) {
  const [data, setData] = useState<GovernanceData>(initialData);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; text: string } | null>(
    null,
  );
  const [commentByReq, setCommentByReq] = useState<Record<string, string>>({});
  const [revisingId, setRevisingId] = useState<string | null>(null);
  const [reviseSummary, setReviseSummary] = useState('');
  const [reviseComment, setReviseComment] = useState('');
  const [reqType, setReqType] = useState<GovernanceRequestType>('routine_publication');
  const [reqTitle, setReqTitle] = useState('');
  const [reqSummary, setReqSummary] = useState('');
  const [reqResource, setReqResource] = useState(
    initialData.isProduction ? 'publication' : 'test_artifact',
  );
  const [busy, setBusy] = useState(false);

  const [editingThresholdKey, setEditingThresholdKey] = useState<string | null>(null);
  const [thMode, setThMode] = useState<GovernanceThresholdMode>('fixed_count');
  const [thFixedCount, setThFixedCount] = useState<number>(1);
  const [thPopulation, setThPopulation] = useState<VotingPopulation>(
    'active_directors_excluding_requester',
  );

  const [critical, setCritical] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    body: Record<string, unknown>;
    needsReauth: boolean;
    reauthWindowLabel?: string;
  } | null>(null);

  async function refresh() {
    const res = await fetch('/api/admin/governance', { cache: 'no-store' });
    const json = (await res.json()) as { ok?: boolean; data?: GovernanceData };
    if (res.ok && json.ok && json.data) {
      setData(json.data);
    }
  }

  async function postMutation(body: Record<string, unknown>) {
    const res = await fetch('/api/admin/governance', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = (await res.json()) as {
      ok?: boolean;
      data?: { status?: string; requestId?: string };
      error?: { message?: string };
    };
    if (!res.ok || !json.ok) {
      throw new Error(json.error?.message ?? 'Governance operation failed.');
    }
    return json.data;
  }

  async function handleCreateRequest(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setBusy(true);
    try {
      await postMutation({
        action: 'create_request',
        requestType: reqType,
        title: reqTitle,
        summary: reqSummary,
        targetResourceType: reqResource,
        targetResourceId: `req_${Date.now()}`,
        targetRevision: 1,
        payload: { title: reqTitle, summary: reqSummary, submittedAtUtc: new Date().toISOString() },
      });
      setReqTitle('');
      setReqSummary('');
      setFeedback({
        tone: 'success',
        text: 'Governance request created and eligible peer directors notified.',
      });
      await refresh();
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to submit.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleDecision(
    req: GovernanceRequestRow,
    decision: 'approve' | 'reject' | 'request_changes',
  ) {
    setFeedback(null);
    setBusy(true);
    try {
      const res = await postMutation({
        action: 'decision',
        requestId: req.id,
        decision,
        comment: commentByReq[req.id] ?? '',
        expectedPayloadHash: req.payloadHash,
      });
      setFeedback({
        tone: 'success',
        text: `Decision recorded. Request status: ${formatRequestLifecycleLabel(res?.status) ?? 'updated'}.`,
      });
      await refresh();
    } catch (err) {
      setFeedback({ tone: 'error', text: err instanceof Error ? err.message : 'Decision failed.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleReviseRequest(req: GovernanceRequestRow, e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setBusy(true);
    try {
      const res = (await postMutation({
        action: 'revise',
        requestId: req.id,
        summary: reviseSummary.trim(),
        payload: {
          title: req.title,
          summary: reviseSummary.trim(),
          revisedAtUtc: new Date().toISOString(),
        },
        comment: reviseComment.trim(),
      })) as { targetRevision?: number; invalidated?: boolean } | undefined;
      setRevisingId(null);
      setReviseSummary('');
      setReviseComment('');
      setFeedback({
        tone: 'success',
        text: res?.invalidated
          ? `Revision ${res.targetRevision ?? req.targetRevision + 1} saved. Prior approvals were invalidated and eligible peer directors were notified.`
          : 'Revision note recorded without invalidating approvals.',
      });
      await refresh();
    } catch (err) {
      setFeedback({ tone: 'error', text: err instanceof Error ? err.message : 'Revision failed.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleCancelRequest(req: GovernanceRequestRow) {
    const reason = (commentByReq[req.id] ?? '').trim() || 'Cancelled by requester';
    setFeedback(null);
    setBusy(true);
    try {
      await postMutation({
        action: 'cancel_request',
        requestId: req.id,
        reason: reason.length >= 5 ? reason : 'Cancelled by requester',
      });
      setFeedback({ tone: 'success', text: 'Governance request cancelled.' });
      await refresh();
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Cancellation failed.',
      });
    } finally {
      setBusy(false);
    }
  }

  const thresholdPreview = computeApprovalThreshold({
    thresholdMode: thMode,
    thresholdFixedCount: thMode === 'fixed_count' ? thFixedCount : null,
    votingPopulation: thPopulation,
    minimumFloor: 1,
    activeDirectorCount: data.activeDirectorCount,
    requesterIsActiveDirector: true,
  });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Quorum & Policy Controls"
        title="Director Governance"
        description={
          data.isProduction
            ? 'Equal peer quorum governance, payload-hash binding, and configurable non-core approval policies.'
            : 'Equal peer quorum governance, payload-hash binding, and configurable approval policies (development environment using synthetic accounts).'
        }
        actions={
          <StatusBadge tone="dark-gold">
            {data.operatingMode === 'formal_director_governance'
              ? 'Formal Director Governance'
              : 'Initial Delivery Mode'}
          </StatusBadge>
        }
      />

      {feedback ? <NoticeBanner tone={feedback.tone}>{feedback.text}</NoticeBanner> : null}

      <SectionCard
        title="Operating Mode"
        description="Controls whether disabling policies or weakening thresholds requires peer director approval."
        action={
          data.canManageMode && data.operatingMode === 'initial_delivery' ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() =>
                setCritical({
                  title: 'Enable Formal Director Governance',
                  description:
                    'Switch to formal director governance mode. This transition cannot be reversed unilaterally through the console.',
                  confirmLabel: 'Enable formal mode',
                  needsReauth: !data.isCriticalFresh,
                  reauthWindowLabel: `${data.freshAuthPolicy.criticalMinutes}-minute critical window`,
                  body: { action: 'set_mode', mode: 'formal_director_governance' },
                })
              }
            >
              Enable formal mode
            </Button>
          ) : undefined
        }
      >
        <p className="font-sans text-sm text-text-secondary">
          {data.operatingMode === 'formal_director_governance'
            ? 'Formal mode is active: disabling policies, weakening thresholds, or changing governance roles requires peer director approval and cannot be reverted unilaterally.'
            : `Initial delivery mode is active (${data.activeDirectorCount} active allowlisted director(s)). Mandatory core security safeguards remain permanently locked.`}
        </p>
      </SectionCard>

      {data.canCreateRequests ? (
        <SectionCard
          title={
            data.isProduction
              ? 'Submit Approval Request'
              : 'Submit Approval Request (Synthetic Workflow)'
          }
          description="Routine publication requires 1 peer approval; critical operations require both other directors (when 3 active). Self-approval is blocked on the server."
        >
          <form onSubmit={handleCreateRequest} className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 font-sans text-xs font-medium text-pine">
              <span>Request type</span>
              <select
                value={reqType}
                onChange={(e) => setReqType(e.target.value as GovernanceRequestType)}
                className="rounded-sm border border-border-subtle bg-alabaster px-3 py-2 text-sm text-pine"
              >
                <option value="routine_publication">Routine publication (1 peer approval)</option>
                <option value="critical_deletion">Critical deletion (dual peer approval)</option>
                <option value="critical_access_change">
                  Critical access change (dual peer approval)
                </option>
                <option value="critical_policy_change">
                  Critical policy change (dual peer approval)
                </option>
              </select>
            </label>
            <label className="flex flex-col gap-1 font-sans text-xs font-medium text-pine">
              <span>Target resource type</span>
              <input
                type="text"
                required
                minLength={2}
                value={reqResource}
                onChange={(e) => setReqResource(e.target.value)}
                className="rounded-sm border border-border-subtle bg-alabaster px-3 py-2 text-sm text-pine"
              />
            </label>
            <label className="flex flex-col gap-1 font-sans text-xs font-medium text-pine sm:col-span-2">
              <span>Title</span>
              <input
                type="text"
                required
                minLength={4}
                value={reqTitle}
                onChange={(e) => setReqTitle(e.target.value)}
                placeholder="Describe the item requiring peer approval"
                className="rounded-sm border border-border-subtle bg-alabaster px-3 py-2 text-sm text-pine"
              />
            </label>
            <label className="flex flex-col gap-1 font-sans text-xs font-medium text-pine sm:col-span-2">
              <span>Summary</span>
              <textarea
                rows={2}
                required
                minLength={10}
                value={reqSummary}
                onChange={(e) => setReqSummary(e.target.value)}
                placeholder="Describe the proposed change and verification checks."
                className="rounded-sm border border-border-subtle bg-alabaster px-3 py-2 text-sm text-pine"
              />
            </label>
            <div className="sm:col-span-2">
              <Button type="submit" variant="primary" disabled={busy}>
                {busy ? 'Submitting…' : 'Create approval request'}
              </Button>
            </div>
          </form>
        </SectionCard>
      ) : null}

      <SectionCard
        title="Approval Queue"
        description="Every approval binds strictly to the SHA-256 payload hash for that revision. Material changes invalidate prior approvals."
      >
        {data.requests.length === 0 ? (
          <EmptyState
            title="No governance requests yet"
            description={
              data.canCreateRequests
                ? 'Create a request above to exercise peer approvals and quorum execution.'
                : 'Requests submitted by authorized roles will appear here for read-only inspection.'
            }
          />
        ) : (
          <div className="flex flex-col gap-4">
            {data.requests.map((req) => {
              const validApprovals = req.decisions.filter(
                (d) =>
                  d.boundPayloadHash === req.payloadHash &&
                  d.decision === 'approve' &&
                  d.reviewerUserId !== req.requestedByUserId,
              ).length;
              const isRequester = req.requestedByUserId === data.currentUserId;
              const canReviewThis =
                data.canReview &&
                !isRequester &&
                (req.status === 'pending' || req.status === 'changes_requested');
              const canExecuteThis =
                data.canExecute && req.status === 'approved' && !req.deadlockState;
              const canReviseThis =
                isRequester &&
                data.canCreateRequests &&
                ['pending', 'changes_requested', 'approved', 'invalidated'].includes(req.status);
              const canCancelThis =
                isRequester &&
                ['pending', 'changes_requested', 'approved', 'invalidated'].includes(req.status);
              const isRevisingThis = revisingId === req.id;

              return (
                <article
                  key={req.id}
                  className="rounded-sm border border-border-subtle bg-alabaster p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="font-sans text-sm font-bold text-pine">{req.title}</h3>
                      <p className="mt-0.5 font-sans text-xs text-text-secondary">
                        {formatRequestType(req.requestType)} · Rev {req.targetRevision} · Quorum{' '}
                        {validApprovals}/{req.quorumRequired} (eligible:{' '}
                        {req.eligibleVoterCount ?? 0}, denom: {req.eligibleDenominator ?? 0}) ·{' '}
                        <LocalTimestamp value={req.createdAt} />
                      </p>
                      {req.deadlockState ? (
                        <p className="mt-1 font-sans text-xs font-semibold text-pine">
                          Deadlock: insufficient eligible directors to satisfy quorum — quorum is
                          never silently reduced.
                        </p>
                      ) : null}
                    </div>
                    <span className="rounded-full bg-pine px-2.5 py-0.5 font-sans text-[11px] font-semibold text-mint">
                      {formatRequestLifecycleLabel(req.status) ?? req.status}
                    </span>
                  </div>
                  <p className="mt-2 font-sans text-sm text-pine">{req.summary}</p>
                  <p className="mt-1 break-all font-mono text-[11px] text-text-secondary">
                    Payload SHA-256: {req.payloadHash}
                  </p>

                  {req.comments.length > 0 ? (
                    <ul className="mt-3 flex flex-col gap-1.5 border-t border-border-subtle pt-2.5">
                      {req.comments.map((c) => (
                        <li key={c.id} className="font-sans text-xs text-text-secondary">
                          <strong className="text-pine capitalize">
                            {c.kind.replace('_', ' ')}:
                          </strong>{' '}
                          {c.body}
                        </li>
                      ))}
                    </ul>
                  ) : null}

                  {canReviewThis || canReviseThis || canCancelThis ? (
                    <div className="mt-3 flex flex-col gap-2 border-t border-border-subtle pt-3">
                      <input
                        type="text"
                        value={commentByReq[req.id] ?? ''}
                        onChange={(e) =>
                          setCommentByReq((prev) => ({ ...prev, [req.id]: e.target.value }))
                        }
                        placeholder="Optional review or cancellation note…"
                        aria-label={`Comment for ${req.title}`}
                        className="rounded-sm border border-border-subtle bg-surface-white px-3 py-1.5 font-sans text-xs text-pine"
                      />
                      <div className="flex flex-wrap gap-2">
                        {canReviewThis ? (
                          <>
                            <Button
                              type="button"
                              variant="primary"
                              disabled={busy}
                              onClick={() => void handleDecision(req, 'approve')}
                            >
                              Approve
                            </Button>
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={busy}
                              onClick={() => void handleDecision(req, 'request_changes')}
                            >
                              Request changes
                            </Button>
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={busy}
                              onClick={() => void handleDecision(req, 'reject')}
                            >
                              Reject
                            </Button>
                          </>
                        ) : null}
                        {canReviseThis ? (
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={busy}
                            onClick={() => {
                              if (isRevisingThis) {
                                setRevisingId(null);
                              } else {
                                setRevisingId(req.id);
                                setReviseSummary(req.summary);
                                setReviseComment('');
                              }
                            }}
                          >
                            {isRevisingThis ? 'Close revision' : 'Revise request'}
                          </Button>
                        ) : null}
                        {canCancelThis ? (
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={busy}
                            onClick={() => void handleCancelRequest(req)}
                          >
                            Cancel request
                          </Button>
                        ) : null}
                      </div>

                      {isRevisingThis ? (
                        <form
                          onSubmit={(e) => void handleReviseRequest(req, e)}
                          className="mt-2 flex flex-col gap-2.5 rounded-sm border border-border-gold bg-surface-white p-3"
                        >
                          <p className="font-sans text-[11px] text-text-secondary">
                            Saving a material revision increments the revision number, updates the
                            SHA-256 payload hash, invalidates prior approvals, and notifies eligible
                            peer directors to re-approve.
                          </p>
                          <label className="flex flex-col gap-1 font-sans text-xs font-medium text-pine">
                            <span>Updated summary</span>
                            <textarea
                              rows={2}
                              required
                              minLength={10}
                              value={reviseSummary}
                              onChange={(e) => setReviseSummary(e.target.value)}
                              className="rounded-sm border border-border-subtle bg-alabaster px-3 py-2 text-sm text-pine"
                            />
                          </label>
                          <label className="flex flex-col gap-1 font-sans text-xs font-medium text-pine">
                            <span>Revision note</span>
                            <input
                              type="text"
                              required
                              minLength={3}
                              value={reviseComment}
                              onChange={(e) => setReviseComment(e.target.value)}
                              placeholder="Summarize what changed for peer reviewers"
                              className="rounded-sm border border-border-subtle bg-alabaster px-3 py-2 text-sm text-pine"
                            />
                          </label>
                          <div className="flex flex-wrap gap-2">
                            <Button type="submit" variant="primary" disabled={busy}>
                              {busy ? 'Saving…' : 'Save revision & reset approvals'}
                            </Button>
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={busy}
                              onClick={() => setRevisingId(null)}
                            >
                              Cancel
                            </Button>
                          </div>
                        </form>
                      ) : null}
                    </div>
                  ) : null}

                  {canExecuteThis ? (
                    <div className="mt-3 border-t border-border-subtle pt-3">
                      <Button
                        type="button"
                        variant="primary"
                        onClick={() => {
                          if (req.quorumRequired >= 2) {
                            setCritical({
                              title: 'Execute Critical Approved Request',
                              description: `Execute "${req.title}" once and record execution timestamp.`,
                              confirmLabel: 'Execute request',
                              needsReauth: !data.isCriticalFresh,
                              reauthWindowLabel: `${data.freshAuthPolicy.criticalMinutes}-minute critical window`,
                              body: { action: 'execute', requestId: req.id },
                            });
                          } else {
                            void postMutation({ action: 'execute', requestId: req.id })
                              .then(() => refresh())
                              .then(() =>
                                setFeedback({
                                  tone: 'success',
                                  text: 'Approved request executed.',
                                }),
                              )
                              .catch((err) =>
                                setFeedback({
                                  tone: 'error',
                                  text: err instanceof Error ? err.message : 'Execution failed.',
                                }),
                              );
                          }
                        }}
                      >
                        Execute approved request
                      </Button>
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        )}
      </SectionCard>

      {data.canReadPolicies ? (
        <SectionCard
          title="Governance Policy Controls"
          description="Configurable controls require typed confirmation (I CONFIRM) and fresh re-authentication. Core security safeguards and unauthorized onboarding changes remain locked."
        >
          <div className="grid gap-3 md:grid-cols-2">
            {data.policies.map((pol) => {
              const isLockedOnboarding = (
                LOCKED_ONBOARDING_POLICY_KEYS as readonly string[]
              ).includes(pol.key);
              const isUnavailable = (
                UNAVAILABLE_INTEGRATION_POLICY_KEYS as readonly string[]
              ).includes(pol.key);
              const isConfigurableWorkflow =
                !pol.isMandatoryCore && !isLockedOnboarding && !isUnavailable;
              const isEditing = editingThresholdKey === pol.key;

              return (
                <div
                  key={pol.key}
                  className="flex flex-col justify-between gap-3 rounded-sm border border-border-subtle bg-alabaster p-4"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-sans text-sm font-semibold text-pine">
                        {pol.label.replace(' (Integration Ready)', '')}
                      </p>
                      {pol.isMandatoryCore ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-pine px-2 py-0.5 font-sans text-[10px] font-semibold text-gold">
                          <Lock className="size-3" aria-hidden="true" />
                          Locked Core
                        </span>
                      ) : isLockedOnboarding ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-pine px-2 py-0.5 font-sans text-[10px] font-semibold text-gold">
                          <Lock className="size-3" aria-hidden="true" />
                          Enforced
                        </span>
                      ) : isUnavailable ? (
                        <span className="shrink-0 rounded-full bg-tint px-2 py-0.5 font-sans text-[10px] font-semibold text-pine">
                          Not Yet Integrated
                        </span>
                      ) : (
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 font-sans text-[10px] font-semibold ${
                            pol.isEnabled ? 'bg-pine text-mint' : 'bg-tint text-pine'
                          }`}
                        >
                          {pol.isEnabled ? 'Enabled' : 'Disabled'}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 font-sans text-xs leading-relaxed text-text-secondary">
                      {isUnavailable
                        ? 'Awaiting future supported GitHub API integration. No repository enforcement is active.'
                        : isLockedOnboarding
                          ? `${pol.description} Locked because public registration is not authorized.`
                          : pol.description}
                    </p>
                    <p className="mt-1.5 font-sans text-[11px] text-text-secondary">
                      Rule:{' '}
                      <strong className="text-pine">
                        {formatThresholdMode(pol.thresholdMode)}
                      </strong>{' '}
                      (min {pol.requiredQuorum ?? 1}) · Rev {pol.revision}
                    </p>
                    <p className="font-mono text-[10px] text-text-secondary/80">{pol.key}</p>
                  </div>

                  {isConfigurableWorkflow && data.canManagePolicies ? (
                    <div className="flex flex-col gap-3">
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() =>
                            setCritical({
                              title: `${pol.isEnabled ? 'Disable' : 'Enable'} Policy`,
                              description: `${pol.isEnabled ? 'Disable' : 'Enable'} "${pol.label}". In formal governance mode, disabling creates a dual-approval peer request.`,
                              confirmLabel: pol.isEnabled ? 'Confirm disable' : 'Confirm enable',
                              needsReauth: !data.isCriticalFresh,
                              reauthWindowLabel: `${data.freshAuthPolicy.criticalMinutes}-minute critical window`,
                              body: {
                                action: 'toggle_policy',
                                policyKey: pol.key,
                                isEnabled: !pol.isEnabled,
                              },
                            })
                          }
                        >
                          {pol.isEnabled ? 'Disable policy…' : 'Enable policy…'}
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => {
                            if (isEditing) {
                              setEditingThresholdKey(null);
                            } else {
                              setEditingThresholdKey(pol.key);
                              setThMode(
                                (pol.thresholdMode as GovernanceThresholdMode) || 'fixed_count',
                              );
                              setThFixedCount(pol.thresholdFixedCount ?? pol.requiredQuorum ?? 1);
                              setThPopulation(
                                (pol.votingPopulation as VotingPopulation) ||
                                  'active_directors_excluding_requester',
                              );
                            }
                          }}
                        >
                          {isEditing ? 'Close threshold editor' : 'Configure quorum…'}
                        </Button>
                      </div>

                      {isEditing ? (
                        <div className="flex flex-col gap-2.5 rounded-sm border border-border-gold bg-surface-white p-3">
                          <label className="flex flex-col gap-1 font-sans text-xs font-medium text-pine">
                            <span>Threshold mode</span>
                            <select
                              value={thMode}
                              onChange={(e) => setThMode(e.target.value as GovernanceThresholdMode)}
                              className="rounded-sm border border-border-subtle bg-alabaster px-2.5 py-1.5 text-xs text-pine"
                            >
                              <option value="fixed_count">Fixed count</option>
                              <option value="all_other_active_directors">
                                All other active directors
                              </option>
                              <option value="simple_majority">Simple majority (&gt;50%)</option>
                              <option value="supermajority_two_thirds">
                                Two-thirds supermajority
                              </option>
                            </select>
                          </label>
                          {thMode === 'fixed_count' ? (
                            <label className="flex flex-col gap-1 font-sans text-xs font-medium text-pine">
                              <span>Fixed minimum approvals</span>
                              <input
                                type="number"
                                min={1}
                                max={10}
                                value={thFixedCount}
                                onChange={(e) =>
                                  setThFixedCount(Math.max(1, Number(e.target.value) || 1))
                                }
                                className="rounded-sm border border-border-subtle bg-alabaster px-2.5 py-1.5 text-xs text-pine tabular-nums"
                              />
                            </label>
                          ) : null}
                          <label className="flex flex-col gap-1 font-sans text-xs font-medium text-pine">
                            <span>Eligible voting population</span>
                            <select
                              value={thPopulation}
                              onChange={(e) => setThPopulation(e.target.value as VotingPopulation)}
                              className="rounded-sm border border-border-subtle bg-alabaster px-2.5 py-1.5 text-xs text-pine"
                            >
                              <option value="active_directors_excluding_requester">
                                {formatVotingPopulation('active_directors_excluding_requester')}
                              </option>
                              <option value="all_active_directors">
                                {formatVotingPopulation('all_active_directors')}
                              </option>
                            </select>
                          </label>
                          <p className="font-sans text-[11px] text-text-secondary">
                            Preview ({data.activeDirectorCount} active director(s)): requires{' '}
                            <strong className="text-pine">
                              {thresholdPreview.requiredApprovalCount}
                            </strong>{' '}
                            approval(s) from denominator{' '}
                            <strong className="text-pine">
                              {thresholdPreview.eligibleDenominator}
                            </strong>
                            {thresholdPreview.insufficientApprovers
                              ? ' — Deadlock: insufficient approvers'
                              : ''}
                          </p>
                          <Button
                            type="button"
                            variant="primary"
                            onClick={() =>
                              setCritical({
                                title: 'Update Approval Threshold',
                                description: `Set "${pol.label}" to ${formatThresholdMode(thMode)} (${formatVotingPopulation(thPopulation)}). Weakening thresholds requires peer approval in formal mode.`,
                                confirmLabel: 'Submit threshold change',
                                needsReauth: !data.isCriticalFresh,
                                reauthWindowLabel: `${data.freshAuthPolicy.criticalMinutes}-minute critical window`,
                                body: {
                                  action: 'update_threshold',
                                  policyKey: pol.key,
                                  thresholdMode: thMode,
                                  thresholdFixedCount:
                                    thMode === 'fixed_count' ? thFixedCount : null,
                                  votingPopulation: thPopulation,
                                },
                              })
                            }
                          >
                            Review threshold change
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </SectionCard>
      ) : null}

      <CriticalActionDialog
        open={Boolean(critical)}
        title={critical?.title ?? ''}
        description={critical?.description ?? ''}
        confirmLabel={critical?.confirmLabel}
        needsReauth={Boolean(critical?.needsReauth)}
        reauthWindowLabel={critical?.reauthWindowLabel}
        onCancel={() => setCritical(null)}
        onConfirm={async ({ confirmationPhrase, reason }) => {
          if (!critical) return;
          const res = await postMutation({ ...critical.body, confirmationPhrase, reason });
          setCritical(null);
          setEditingThresholdKey(null);
          setFeedback({
            tone: 'success',
            text:
              res?.status === 'approval_requested'
                ? 'Formal governance request created for peer approval.'
                : 'Governance update recorded in the audit trail.',
          });
          await refresh();
        }}
      />
    </div>
  );
}
