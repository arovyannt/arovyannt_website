'use client';

import { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Archive,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Clock,
  FileEdit,
  GitCompare,
  Lock,
  RotateCcw,
  Save,
  Send,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import {
  CRITICAL_CONFIRMATION_PHRASE,
  OPTIONAL_SECTIONS_BY_TYPE,
  URGENT_PUBLISH_ACK_PHRASE,
  type CmsBodyAst,
  type ContentClassification,
  type ContentStatus,
  type ContentType,
  type PermissionKey,
} from '@arovyannt/contracts';
import { Button, StatusBadge, type BadgeTone } from '@arovyannt/ui';
import { diffTextLines, extractAstLines, normalizeCmsBodyAst } from '../lib/cms-ast';
import { CmsAstViewer } from './cms-ast-viewer';
import { CmsTiptapEditor } from './cms-tiptap-editor';
import { CriticalActionDialog } from './critical-action-dialog';
import { LocalTimestamp } from './local-timestamp';
import { EmptyState, NoticeBanner, PageHeader, SectionCard } from './ui-helpers';

type TabKey = 'editor' | 'revisions' | 'workflow' | 'seo';

export interface ContentDetailData {
  item: {
    id: string;
    contentType: ContentType;
    slug: string;
    title: string;
    classification: ContentClassification;
    status: ContentStatus;
    version: number;
    currentPublishedRevisionId: string | null;
    publishedVersionNumber: number;
    sectionVisibilityJson: Record<string, boolean>;
    seoMetaJson: Record<string, unknown>;
    updatedAtUtc: string;
  };
  revisions: Array<{
    id: string;
    revisionNumber: number;
    isPublishedSnapshot: boolean;
    isCurrentPublished: boolean;
    isPruned: boolean;
    prunedAtUtc: string | null;
    bodyAstJson: Record<string, unknown>;
    sectionVisibilitySnapshotJson: Record<string, boolean>;
    seoSnapshotJson: Record<string, unknown>;
    payloadHash: string;
    changeSummary: string;
    authorId: string;
    authorName: string;
    publishedAtUtc: string | null;
    createdAtUtc: string;
  }>;
  approvals: Array<{
    id: string;
    revisionId: string;
    boundPayloadHash: string;
    classification: string;
    linkedGovernanceRequestId: string | null;
    status: string;
    requestedByUserId: string;
    requestedByName: string;
    urgentBypassUsed: boolean;
    urgentBypassReason: string | null;
    createdAtUtc: string;
    decisions: Array<{
      id: string;
      reviewerUserId: string;
      reviewerName: string;
      decision: string;
      comment: string;
      boundPayloadHash: string;
      decidedAtUtc: string;
    }>;
  }>;
  schedules: Array<{
    id: string;
    revisionId: string;
    boundPayloadHash: string;
    scheduledForUtc: string;
    displayTimezone: string;
    reminderMinutesBefore: number;
    scheduleVersion: number;
    status: string;
    createdByName: string;
    createdAtUtc: string;
  }>;
  legalVersions: Array<{
    id: string;
    versionLabel: string;
    previousVersionId: string | null;
    effectiveAtUtc: string;
    bodyAstJson: Record<string, unknown>;
    contentHash: string;
    approvalRequestId: string;
    publishedByName: string;
    publishedAtUtc: string;
  }>;
  mediaRefs: Array<{
    refId: string;
    mediaAssetId: string;
    revisionId: string;
    refRole: string;
    mimeType: string;
    mediaKind: string;
    altText: string;
    byteSize: number;
    visibility: string;
  }>;
  linkedGovernanceRequests: Array<{
    id: string;
    title: string;
    status: string;
    payloadHash: string;
    quorumRequired: number;
  }>;
}

export interface ContentDetailViewProps {
  initialDetail: ContentDetailData;
  initialTab?: TabKey;
  currentUserId: string;
  permissions: PermissionKey[];
  isRoutineFresh: boolean;
  isCriticalFresh: boolean;
  googleConfigured?: boolean;
}

const STATUS_BADGE: Record<ContentStatus, { label: string; tone: BadgeTone }> = {
  draft: { label: 'Draft', tone: 'light-neutral' },
  in_review: { label: 'In Review', tone: 'dark-gold' },
  changes_requested: { label: 'Changes Requested', tone: 'dark-gold' },
  approved: { label: 'Approved', tone: 'dark-mint' },
  scheduled: { label: 'Scheduled', tone: 'dark-gold' },
  published: { label: 'Published (Live)', tone: 'dark-mint' },
  unpublished: { label: 'Withdrawn', tone: 'pine' },
  archived: { label: 'Archived', tone: 'light-neutral' },
};

const SECTION_LABELS: Record<string, string> = {
  capabilities_highlight: 'Capabilities Highlight',
  insights_preview: 'Insights Preview',
  cta_banner: 'Call-to-Action Banner',
  overview_stats: 'Overview Metrics Band',
  related_insights: 'Related Insights',
  faq: 'Frequently Asked Questions',
  deliverables: 'Key Deliverables',
  methodology: 'Delivery Methodology',
  related_services: 'Related Services',
  architecture_notes: 'Architecture Notes',
  roadmap_note: 'Roadmap Note',
  key_takeaways: 'Key Takeaways',
  author_note: 'Author Attribution Note',
  philosophy_note: 'Philosophy Callout',
  milestones: 'Milestones Timeline',
  footer_secondary_group: 'Secondary Footer Link Group',
};

export function ContentDetailView({
  initialDetail,
  initialTab = 'editor',
  currentUserId,
  permissions,
  isRoutineFresh,
  isCriticalFresh,
  googleConfigured = false,
}: ContentDetailViewProps) {
  const router = useRouter();
  const [detail, setDetail] = useState(initialDetail);
  const [tab, setTab] = useState<TabKey>(initialTab);
  const [googleReauthBusy, setGoogleReauthBusy] = useState(false);
  const latestRev = detail.revisions[0] ?? null;

  const [bodyAst, setBodyAst] = useState<CmsBodyAst>(() =>
    normalizeCmsBodyAst(latestRev?.bodyAstJson ?? { type: 'doc', content: [] }),
  );
  const [sectionVis, setSectionVis] = useState<Record<string, boolean>>(
    detail.item.sectionVisibilityJson ?? {},
  );
  const [seoTitle, setSeoTitle] = useState(String(detail.item.seoMetaJson?.title ?? ''));
  const [seoDesc, setSeoDesc] = useState(String(detail.item.seoMetaJson?.description ?? ''));
  const [seoCanonical, setSeoCanonical] = useState(
    String(detail.item.seoMetaJson?.canonicalPath ?? ''),
  );
  const [seoNoIndex, setSeoNoIndex] = useState(Boolean(detail.item.seoMetaJson?.noIndex));
  const [changeSummary, setChangeSummary] = useState('');
  const [dirty, setDirty] = useState(false);

  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ tone: 'info' | 'success' | 'error'; text: string } | null>(
    null,
  );
  const [conflictDetected, setConflictDetected] = useState(false);

  // Revisions comparison
  const [inspectRevId, setInspectRevId] = useState<string>(latestRev?.id ?? '');
  const [compareRevId, setCompareRevId] = useState<string>(detail.revisions[1]?.id ?? '');
  const [rollbackTarget, setRollbackTarget] = useState<{
    sourceRevisionId?: string;
    sourceLegalVersionId?: string;
    label: string;
  } | null>(null);
  const [rollbackReason, setRollbackReason] = useState('');
  const rollbackDialogRef = useRef<HTMLDialogElement>(null);
  const rollbackTitleId = useId();

  // Workflow controls
  const [decisionComment, setDecisionComment] = useState('');
  const [selectedGovReqId, setSelectedGovReqId] = useState(
    detail.linkedGovernanceRequests[0]?.id ?? '',
  );
  const [legalLabel, setLegalLabel] = useState(`v${detail.item.publishedVersionNumber + 1}.0`);
  const [scheduleDatetime, setScheduleDatetime] = useState('');
  const [scheduleTz, setScheduleTz] = useState<'Asia/Kolkata' | 'UTC'>('Asia/Kolkata');

  // Urgent bypass dialog (with inline 5m critical re-auth when stale)
  const urgentDialogRef = useRef<HTMLDialogElement>(null);
  const [urgentOpen, setUrgentOpen] = useState(false);
  const [urgentPhrase, setUrgentPhrase] = useState('');
  const [urgentReason, setUrgentReason] = useState('');
  const [urgentPassword, setUrgentPassword] = useState('');
  const [urgentTotp, setUrgentTotp] = useState('');
  const [urgentError, setUrgentError] = useState<string | null>(null);
  const [urgentReauthed, setUrgentReauthed] = useState(false);

  // Critical legal publish & withdraw dialogs
  const [legalPublishOpen, setLegalPublishOpen] = useState(false);
  const [unpublishOpen, setUnpublishOpen] = useState(false);

  const canWrite = permissions.includes('content:write');
  const canApproveOrdinary = permissions.includes('content:approve_ordinary');
  const canPublishOrdinary = permissions.includes('content:publish_ordinary');
  const canPublishUrgent = permissions.includes('content:publish_urgent');
  const canPublishLegal = permissions.includes('content:publish_legal');
  const canUnpublish = permissions.includes('content:unpublish');
  const canRollback = permissions.includes('content:rollback') && canWrite;
  const canSchedule = permissions.includes('content:schedule');
  const isLegal = detail.item.classification !== 'ordinary';

  const optionalSections = OPTIONAL_SECTIONS_BY_TYPE[detail.item.contentType] ?? [];
  const latestApprovalForRev = detail.approvals.find(
    (a) =>
      a.revisionId === latestRev?.id &&
      a.boundPayloadHash === latestRev?.payloadHash &&
      a.status !== 'invalidated',
  );
  const isAuthorOfApproval = latestApprovalForRev?.requestedByUserId === currentUserId;
  const pendingSchedules = detail.schedules.filter((s) => s.status === 'pending');

  // Warn before closing tab with unsaved changes
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  useEffect(() => {
    const d = rollbackDialogRef.current;
    if (!d) return;
    if (rollbackTarget && !d.open) {
      setRollbackReason('');
      d.showModal();
    } else if (!rollbackTarget && d.open) {
      d.close();
    }
  }, [rollbackTarget]);

  useEffect(() => {
    const d = urgentDialogRef.current;
    if (!d) return;
    if (urgentOpen && !d.open) {
      setUrgentPhrase('');
      setUrgentReason('');
      setUrgentPassword('');
      setUrgentTotp('');
      setUrgentError(null);
      setUrgentReauthed(false);
      d.showModal();
    } else if (!urgentOpen && d.open) {
      d.close();
    }
  }, [urgentOpen]);

  async function reloadDetail(resetDirty = false) {
    const res = await fetch(`/api/admin/content/${detail.item.id}`);
    const json = (await res.json()) as {
      ok?: boolean;
      data?: ContentDetailData;
      error?: { message?: string };
    };
    if (res.ok && json.ok && json.data) {
      setDetail(json.data);
      const nextLatest = json.data.revisions[0];
      if (resetDirty && nextLatest) {
        setBodyAst(normalizeCmsBodyAst(nextLatest.bodyAstJson));
        setSectionVis(json.data.item.sectionVisibilityJson ?? {});
        setSeoTitle(String(json.data.item.seoMetaJson?.title ?? ''));
        setSeoDesc(String(json.data.item.seoMetaJson?.description ?? ''));
        setSeoCanonical(String(json.data.item.seoMetaJson?.canonicalPath ?? ''));
        setSeoNoIndex(Boolean(json.data.item.seoMetaJson?.noIndex));
        setDirty(false);
        setConflictDetected(false);
      }
      if (nextLatest) setInspectRevId(nextLatest.id);
      router.refresh();
    }
  }

  async function handleSaveDraft() {
    if (!canWrite) return;
    setBusy(true);
    setBanner(null);
    setConflictDetected(false);
    try {
      const seoMeta: Record<string, unknown> = {};
      if (seoTitle.trim()) seoMeta.title = seoTitle.trim();
      if (seoDesc.trim()) seoMeta.description = seoDesc.trim();
      if (seoCanonical.trim()) seoMeta.canonicalPath = seoCanonical.trim();
      if (seoNoIndex) seoMeta.noIndex = true;

      const res = await fetch(`/api/admin/content/${detail.item.id}/revisions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          expectedVersion: detail.item.version,
          bodyAst,
          sectionVisibility: sectionVis,
          seoMeta,
          changeSummary: changeSummary.trim() || 'Draft update',
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: { code?: string; message?: string };
      };
      if (res.status === 409) {
        setConflictDetected(true);
        setBanner({
          tone: 'error',
          text: 'Someone else saved a newer version of this item. Your local changes are preserved below — reload to inspect the latest version before saving again.',
        });
        return;
      }
      if (!res.ok || !json.ok) {
        setBanner({ tone: 'error', text: json.error?.message ?? 'Unable to save draft.' });
        return;
      }
      setChangeSummary('');
      await reloadDetail(true);
      setBanner({
        tone: 'success',
        text: 'New draft revision saved. Any live published version remains unchanged until approved and published.',
      });
    } catch {
      setBanner({ tone: 'error', text: 'Network error while saving draft.' });
    } finally {
      setBusy(false);
    }
  }

  async function postAction(
    url: string,
    payload: Record<string, unknown>,
    successMessage: string,
  ): Promise<boolean> {
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as { ok?: boolean; error?: { message?: string } };
      if (!res.ok || !json.ok) {
        setBanner({ tone: 'error', text: json.error?.message ?? 'Action could not be completed.' });
        return false;
      }
      await reloadDetail(false);
      setBanner({ tone: 'success', text: successMessage });
      return true;
    } catch {
      setBanner({ tone: 'error', text: 'Network error while communicating with the server.' });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmRollback(e: React.FormEvent) {
    e.preventDefault();
    if (!rollbackTarget) return;
    const ok = await postAction(
      `/api/admin/content/${detail.item.id}/rollback`,
      {
        expectedVersion: detail.item.version,
        sourceRevisionId: rollbackTarget.sourceRevisionId,
        sourceLegalVersionId: rollbackTarget.sourceLegalVersionId,
        changeSummary: rollbackReason.trim() || `Restored ${rollbackTarget.label}`,
      },
      'New draft created from historical snapshot. Review and approve before publishing.',
    );
    if (ok) {
      setRollbackTarget(null);
      await reloadDetail(true);
      setTab('editor');
    }
  }

  async function handleGoogleUrgentReauth() {
    if (busy || googleReauthBusy) return;
    setUrgentError(null);
    setGoogleReauthBusy(true);
    try {
      const returnPath = `/content/${detail.item.id}?tab=workflow`;
      const prep = await fetch('/api/auth/reauth/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ returnPath }),
      });
      const prepJson = (await prep.json()) as { ok?: boolean; error?: { message?: string } };
      if (!prep.ok || !prepJson.ok) {
        setUrgentError(prepJson.error?.message ?? 'Unable to start Google re-authentication.');
        setGoogleReauthBusy(false);
        return;
      }
      const res = await fetch('/api/auth/sign-in/social', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: 'google',
          callbackURL: '/api/auth/oauth/complete?intent=reauth',
          errorCallbackURL: returnPath,
        }),
      });
      const json = (await res.json()) as { url?: string };
      if (!res.ok || !json.url) {
        setUrgentError('Unable to reach Google sign-in.');
        setGoogleReauthBusy(false);
        return;
      }
      window.location.href = json.url;
    } catch {
      setUrgentError('Network error while starting Google re-authentication.');
      setGoogleReauthBusy(false);
    }
  }

  async function handleUrgentPublish(e: React.FormEvent) {
    e.preventDefault();
    if (!latestRev || busy) return;
    setUrgentError(null);
    if (urgentPhrase.trim() !== URGENT_PUBLISH_ACK_PHRASE) {
      setUrgentError(`Type "${URGENT_PUBLISH_ACK_PHRASE}" exactly to confirm.`);
      return;
    }
    if (urgentReason.trim().length < 10) {
      setUrgentError('Provide an urgent justification of at least 10 characters.');
      return;
    }

    const needsInlineReauth = !isCriticalFresh && !urgentReauthed;
    if (needsInlineReauth) {
      if (!urgentPassword || !/^\d{6}$/.test(urgentTotp.trim())) {
        setUrgentError(
          'Enter your password and 6-digit authenticator code to satisfy fresh critical verification (5-minute window).',
        );
        return;
      }
      setBusy(true);
      try {
        const reauthRes = await fetch('/api/auth/reauth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            password: urgentPassword,
            totpCode: urgentTotp.trim(),
          }),
        });
        // Clear sensitive inputs immediately after submission (never keep credentials in client state).
        setUrgentPassword('');
        setUrgentTotp('');
        const reauthJson = (await reauthRes.json()) as {
          ok?: boolean;
          error?: { message?: string };
        };
        if (!reauthRes.ok || !reauthJson.ok) {
          setUrgentError(
            reauthJson.error?.message ?? 'Critical re-authentication failed. Please try again.',
          );
          setBusy(false);
          return;
        }
        setUrgentReauthed(true);
      } catch {
        setUrgentPassword('');
        setUrgentTotp('');
        setUrgentError('Network error during critical re-authentication.');
        setBusy(false);
        return;
      }
      setBusy(false);
    }

    const ok = await postAction(
      `/api/admin/content/${detail.item.id}/publish`,
      {
        revisionId: latestRev.id,
        expectedVersion: detail.item.version,
        urgentBypass: true,
        urgentAckPhrase: urgentPhrase.trim(),
        urgentReason: urgentReason.trim(),
      },
      'Urgent publication completed. Directors have been notified for oversight.',
    );
    if (ok) {
      setUrgentPassword('');
      setUrgentTotp('');
      setUrgentOpen(false);
    }
  }

  async function handleSchedule(e: React.FormEvent) {
    e.preventDefault();
    if (!latestRev || !latestApprovalForRev || !scheduleDatetime) return;
    const offset = scheduleTz === 'Asia/Kolkata' ? '+05:30' : 'Z';
    const iso = `${scheduleDatetime}:00${offset}`;
    const parsedDate = new Date(iso);
    if (Number.isNaN(parsedDate.getTime())) {
      setBanner({ tone: 'error', text: 'Select a valid future date and time.' });
      return;
    }
    await postAction(
      `/api/admin/content/${detail.item.id}/schedule`,
      {
        revisionId: latestRev.id,
        scheduledForUtc: parsedDate.toISOString(),
        displayTimezone: scheduleTz,
        approvalRequestId: latestApprovalForRev.id,
      },
      `Publication scheduled for ${scheduleDatetime} (${scheduleTz}). Exact timing depends on external job trigger availability.`,
    );
  }

  async function handleCancelSchedule(scheduleId: string) {
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/admin/content/${detail.item.id}/schedule/${scheduleId}`, {
        method: 'DELETE',
      });
      const json = (await res.json()) as { ok?: boolean; error?: { message?: string } };
      if (!res.ok || !json.ok) {
        setBanner({ tone: 'error', text: json.error?.message ?? 'Unable to cancel schedule.' });
        return;
      }
      await reloadDetail(false);
      setBanner({ tone: 'success', text: 'Scheduled publication cancelled.' });
    } finally {
      setBusy(false);
    }
  }

  const inspectedRev = detail.revisions.find((r) => r.id === inspectRevId) ?? latestRev;
  const comparedRev = detail.revisions.find((r) => r.id === compareRevId) ?? null;
  const diffRows =
    inspectedRev && comparedRev
      ? diffTextLines(
          extractAstLines(comparedRev.bodyAstJson),
          extractAstLines(inspectedRev.bodyAstJson),
        )
      : [];
  const statusBadge = STATUS_BADGE[detail.item.status];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/content"
          className="inline-flex items-center gap-1.5 font-sans text-xs font-semibold text-pine hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          <span>Back to Content Inventory</span>
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge tone={statusBadge.tone}>{statusBadge.label}</StatusBadge>
          {isLegal ? (
            <StatusBadge tone="dark-gold" className="gap-1">
              <Lock className="size-3" aria-hidden="true" />
              <span>{detail.item.classification.toUpperCase()} · 2-Director Quorum</span>
            </StatusBadge>
          ) : null}
          {dirty ? (
            <StatusBadge tone="dark-gold" className="gap-1">
              <FileEdit className="size-3" aria-hidden="true" />
              <span>Unsaved changes</span>
            </StatusBadge>
          ) : null}
        </div>
      </div>

      <PageHeader
        eyebrow={`/${detail.item.slug} · ${detail.item.contentType.replace('_', ' ')}`}
        title={detail.item.title}
        description={
          detail.item.currentPublishedRevisionId
            ? `Version v${detail.item.publishedVersionNumber} is currently published. Saving new draft edits never alters live public content until approved and published.`
            : 'This item is not currently live on the public website. Complete editing, approval, and publication to make it visible.'
        }
        actions={
          canWrite ? (
            <Button
              type="button"
              variant="primary"
              disabled={busy || !dirty}
              onClick={() => void handleSaveDraft()}
            >
              <Save className="size-4" aria-hidden="true" />
              <span>{busy ? 'Saving…' : 'Save draft revision'}</span>
            </Button>
          ) : null
        }
      />

      {banner ? <NoticeBanner tone={banner.tone}>{banner.text}</NoticeBanner> : null}

      {conflictDetected ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-sm border border-border-gold bg-tint px-4 py-3 text-sm text-pine">
          <span className="font-medium">
            Optimistic lock prevented overwriting a newer server revision.
          </span>
          <Button type="button" variant="secondary" onClick={() => void reloadDetail(true)}>
            Reload latest revision
          </Button>
        </div>
      ) : null}

      {/* Accessible tab navigation */}
      <div
        role="tablist"
        aria-label="Content item sections"
        className="flex flex-wrap gap-1 border-b border-border-subtle"
      >
        {(
          [
            ['editor', 'Editor'],
            ['revisions', `Revisions (${detail.revisions.length})`],
            ['workflow', 'Workflow & Schedule'],
            ['seo', 'SEO & Sections'],
          ] as Array<[TabKey, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`border-b-2 px-4 py-2.5 font-sans text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine ${
              tab === key
                ? 'border-pine text-pine'
                : 'border-transparent text-text-secondary hover:text-pine'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* TAB 1: EDITOR */}
      {tab === 'editor' ? (
        <SectionCard
          title={`Draft editor (latest r${latestRev?.revisionNumber ?? 1})`}
          description={
            canWrite
              ? 'Edit structured blocks using approved typography (no italics or raw HTML). Changes are saved explicitly as a new revision.'
              : 'Read-only preview. Your role does not include draft editing permissions.'
          }
        >
          <div className="space-y-4">
            <CmsTiptapEditor
              value={bodyAst}
              readOnly={!canWrite}
              onChange={(next) => {
                setBodyAst(next);
                setDirty(true);
              }}
            />

            {canWrite ? (
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="flex-1">
                  <label
                    htmlFor="change-summary"
                    className="block font-sans text-xs font-medium text-pine"
                  >
                    Revision summary
                  </label>
                  <input
                    id="change-summary"
                    type="text"
                    maxLength={400}
                    value={changeSummary}
                    onChange={(e) => {
                      setChangeSummary(e.target.value);
                      setDirty(true);
                    }}
                    placeholder="Briefly describe what changed in this draft..."
                    className="mt-1 w-full rounded-sm border border-border-subtle bg-alabaster px-3 py-2 font-sans text-sm text-pine focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
                  />
                </div>
                <Button
                  type="button"
                  variant="primary"
                  disabled={busy}
                  onClick={() => void handleSaveDraft()}
                >
                  <Save className="size-4" aria-hidden="true" />
                  <span>{busy ? 'Saving…' : 'Save draft'}</span>
                </Button>
              </div>
            ) : null}
          </div>
        </SectionCard>
      ) : null}

      {/* TAB 2: REVISIONS & ROLLBACK */}
      {tab === 'revisions' ? (
        <div className="grid gap-6 lg:grid-cols-5">
          <SectionCard
            title="Revision history"
            description={
              isLegal
                ? 'Legal and critical items retain unlimited immutable published archive versions.'
                : 'Ordinary items retain up to 3 published snapshots (including the live version), protecting active approvals and schedules.'
            }
            className="lg:col-span-2"
          >
            <ul className="space-y-2">
              {detail.revisions.map((r) => (
                <li
                  key={r.id}
                  className={`rounded-sm border p-3 ${
                    inspectRevId === r.id
                      ? 'border-pine bg-alabaster'
                      : 'border-border-subtle bg-surface-white'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <button
                        type="button"
                        onClick={() => setInspectRevId(r.id)}
                        className="font-sans text-sm font-semibold text-pine hover:underline"
                      >
                        Revision r{r.revisionNumber}
                      </button>
                      <p className="mt-0.5 text-xs text-text-secondary">{r.changeSummary}</p>
                    </div>
                    <div className="flex flex-wrap justify-end gap-1">
                      {r.isCurrentPublished ? (
                        <StatusBadge tone="dark-mint">Live</StatusBadge>
                      ) : null}
                      {r.isPruned ? <StatusBadge tone="light-neutral">Pruned</StatusBadge> : null}
                    </div>
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-text-secondary">
                    <span>
                      {r.authorName} · <LocalTimestamp value={r.createdAtUtc} />
                    </span>
                    {canRollback && !r.isPruned ? (
                      <button
                        type="button"
                        onClick={() =>
                          setRollbackTarget({
                            sourceRevisionId: r.id,
                            label: `r${r.revisionNumber}`,
                          })
                        }
                        className="inline-flex items-center gap-1 font-semibold text-pine hover:underline"
                      >
                        <RotateCcw className="size-3" aria-hidden="true" />
                        <span>Restore as draft</span>
                      </button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>

            {detail.legalVersions.length > 0 ? (
              <div className="mt-6 border-t border-border-subtle pt-4">
                <h3 className="font-sans text-xs font-semibold uppercase tracking-wide text-pine">
                  Immutable legal archive ({detail.legalVersions.length})
                </h3>
                <ul className="mt-2 space-y-2">
                  {detail.legalVersions.map((lv) => (
                    <li
                      key={lv.id}
                      className="rounded-sm border border-border-gold bg-alabaster p-3 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-pine">{lv.versionLabel}</span>
                        {canRollback ? (
                          <button
                            type="button"
                            onClick={() =>
                              setRollbackTarget({
                                sourceLegalVersionId: lv.id,
                                label: lv.versionLabel,
                              })
                            }
                            className="inline-flex items-center gap-1 font-semibold text-pine hover:underline"
                          >
                            <RotateCcw className="size-3" aria-hidden="true" />
                            <span>Restore as draft</span>
                          </button>
                        ) : null}
                      </div>
                      <p className="mt-0.5 text-[11px] text-text-secondary">
                        Published by {lv.publishedByName} ·{' '}
                        <LocalTimestamp value={lv.publishedAtUtc} />
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </SectionCard>

          <SectionCard
            title={
              inspectedRev
                ? `Inspecting revision r${inspectedRev.revisionNumber}`
                : 'Revision preview'
            }
            description="Read-only structured preview rendered without raw HTML injection."
            className="lg:col-span-3"
            action={
              detail.revisions.length > 1 ? (
                <label className="flex items-center gap-2 text-xs text-text-secondary">
                  <GitCompare className="size-3.5 text-sage" aria-hidden="true" />
                  <select
                    aria-label="Compare against revision"
                    value={compareRevId}
                    onChange={(e) => setCompareRevId(e.target.value)}
                    className="rounded-sm border border-border-subtle bg-alabaster px-2 py-1 text-xs text-pine"
                  >
                    <option value="">No comparison</option>
                    {detail.revisions
                      .filter((x) => x.id !== inspectedRev?.id)
                      .map((x) => (
                        <option key={x.id} value={x.id}>
                          vs r{x.revisionNumber}
                        </option>
                      ))}
                  </select>
                </label>
              ) : null
            }
          >
            {inspectedRev?.isPruned ? (
              <EmptyState
                title="Snapshot pruned under ordinary retention"
                description="Audit metadata and hash records remain permanently retained, while older body snapshots beyond the latest 3 published versions are pruned."
              />
            ) : comparedRev && diffRows.length > 0 ? (
              <div className="space-y-1 font-mono text-xs">
                {diffRows.map((row, idx) => (
                  <div
                    key={idx}
                    className={`rounded-xs px-2.5 py-1 ${
                      row.kind === 'added'
                        ? 'border-l-2 border-sage bg-pine/5 text-pine'
                        : row.kind === 'removed'
                          ? 'border-l-2 border-border-gold bg-tint text-text-secondary line-through'
                          : 'text-text-secondary'
                    }`}
                  >
                    {row.kind === 'added' ? '+ ' : row.kind === 'removed' ? '− ' : '  '}
                    {row.text}
                  </div>
                ))}
              </div>
            ) : (
              <CmsAstViewer doc={inspectedRev?.bodyAstJson} />
            )}
          </SectionCard>
        </div>
      ) : null}

      {/* TAB 3: WORKFLOW & SCHEDULE */}
      {tab === 'workflow' ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <SectionCard
            title="Approval & publication"
            description={
              isLegal
                ? 'Legal and critical content strictly requires an executed two-director governance quorum. Urgent bypass and Super Administrator overrides are prohibited.'
                : 'Ordinary content requires one independent peer approval before standard publication. Authors cannot approve their own submissions.'
            }
          >
            <div className="space-y-4">
              {dirty ? (
                <NoticeBanner tone="info">
                  Save your draft changes first so approvals and publications bind to the exact
                  latest revision.
                </NoticeBanner>
              ) : null}

              {/* Status summary */}
              <div className="rounded-sm border border-border-subtle bg-alabaster p-4 text-sm">
                <p className="font-semibold text-pine">Current revision status</p>
                <p className="mt-1 text-xs text-text-secondary">
                  {latestApprovalForRev
                    ? `Approval request is "${latestApprovalForRev.status.replace('_', ' ')}" for revision r${latestRev?.revisionNumber ?? 1} (submitted by ${latestApprovalForRev.requestedByName}).`
                    : `No active approval request has been submitted yet for revision r${latestRev?.revisionNumber ?? 1}.`}
                </p>
              </div>

              {/* Submit for review */}
              {canWrite && latestRev && !latestApprovalForRev ? (
                <div className="space-y-3 rounded-sm border border-border-subtle p-4">
                  {isLegal ? (
                    <div>
                      <label
                        htmlFor="gov-req-select"
                        className="block font-sans text-xs font-medium text-pine"
                      >
                        Linked 2-director governance request
                      </label>
                      <select
                        id="gov-req-select"
                        value={selectedGovReqId}
                        onChange={(e) => setSelectedGovReqId(e.target.value)}
                        className="mt-1 w-full rounded-sm border border-border-subtle bg-alabaster px-3 py-2 text-xs text-pine"
                      >
                        <option value="">Select governance request…</option>
                        {detail.linkedGovernanceRequests.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.title} ({g.status})
                          </option>
                        ))}
                      </select>
                      <p className="mt-1 text-[11px] text-text-secondary">
                        Manage director votes on the{' '}
                        <Link href="/governance" className="font-semibold underline">
                          Governance
                        </Link>{' '}
                        page.
                      </p>
                    </div>
                  ) : null}
                  <Button
                    type="button"
                    variant="primary"
                    disabled={busy || dirty || (isLegal && !selectedGovReqId)}
                    onClick={() =>
                      void postAction(
                        `/api/admin/content/${detail.item.id}/approvals`,
                        {
                          revisionId: latestRev.id,
                          ...(isLegal ? { linkedGovernanceRequestId: selectedGovReqId } : {}),
                        },
                        'Approval request submitted and bound to the exact revision snapshot.',
                      )
                    }
                  >
                    <Send className="size-4" aria-hidden="true" />
                    <span>Submit for review</span>
                  </Button>
                </div>
              ) : null}

              {/* Ordinary peer decision */}
              {!isLegal &&
              latestApprovalForRev &&
              (latestApprovalForRev.status === 'pending' ||
                latestApprovalForRev.status === 'changes_requested') ? (
                <div className="space-y-3 rounded-sm border border-border-gold bg-alabaster p-4">
                  <p className="font-sans text-xs font-semibold text-pine">
                    Independent peer review
                  </p>
                  {isAuthorOfApproval ? (
                    <p className="text-xs text-text-secondary">
                      You submitted this revision. Another authorised reviewer must record the
                      approval decision.
                    </p>
                  ) : canApproveOrdinary ? (
                    <>
                      <textarea
                        rows={2}
                        value={decisionComment}
                        onChange={(e) => setDecisionComment(e.target.value)}
                        placeholder="Optional reviewer feedback..."
                        className="w-full rounded-sm border border-border-subtle bg-surface-white px-3 py-2 text-xs text-pine"
                      />
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          variant="primary"
                          disabled={busy}
                          onClick={() =>
                            void postAction(
                              `/api/admin/content/${detail.item.id}/approvals/${latestApprovalForRev.id}/decision`,
                              {
                                expectedPayloadHash: latestApprovalForRev.boundPayloadHash,
                                decision: 'approve',
                                comment: decisionComment.trim(),
                              },
                              'Approval recorded. Revision is ready for publication.',
                            )
                          }
                        >
                          <CheckCircle2 className="size-4" aria-hidden="true" />
                          <span>Approve revision</span>
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={busy}
                          onClick={() =>
                            void postAction(
                              `/api/admin/content/${detail.item.id}/approvals/${latestApprovalForRev.id}/decision`,
                              {
                                expectedPayloadHash: latestApprovalForRev.boundPayloadHash,
                                decision: 'request_changes',
                                comment: decisionComment.trim(),
                              },
                              'Changes requested on this revision.',
                            )
                          }
                        >
                          Request changes
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={busy}
                          onClick={() =>
                            void postAction(
                              `/api/admin/content/${detail.item.id}/approvals/${latestApprovalForRev.id}/decision`,
                              {
                                expectedPayloadHash: latestApprovalForRev.boundPayloadHash,
                                decision: 'reject',
                                comment: decisionComment.trim(),
                              },
                              'Revision rejected.',
                            )
                          }
                        >
                          Reject
                        </Button>
                      </div>
                    </>
                  ) : (
                    <p className="text-xs text-text-secondary">
                      Awaiting decision from an authorised independent Content Manager.
                    </p>
                  )}
                </div>
              ) : null}

              {/* Publish controls */}
              <div className="space-y-3 border-t border-border-subtle pt-4">
                {!isLegal && canPublishOrdinary && latestApprovalForRev?.status === 'approved' ? (
                  <Button
                    type="button"
                    variant="primary"
                    disabled={busy || dirty}
                    onClick={() =>
                      void postAction(
                        `/api/admin/content/${detail.item.id}/publish`,
                        {
                          revisionId: latestRev!.id,
                          expectedVersion: detail.item.version,
                          approvalRequestId: latestApprovalForRev.id,
                        },
                        isRoutineFresh ? 'Content published successfully.' : 'Published.',
                      )
                    }
                  >
                    <CheckCircle2 className="size-4" aria-hidden="true" />
                    <span>Publish approved revision</span>
                  </Button>
                ) : null}

                {isLegal && canPublishLegal && latestApprovalForRev ? (
                  <div className="space-y-2">
                    <label
                      htmlFor="legal-ver-label"
                      className="block text-xs font-medium text-pine"
                    >
                      Immutable legal archive label
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <input
                        id="legal-ver-label"
                        type="text"
                        value={legalLabel}
                        onChange={(e) => setLegalLabel(e.target.value)}
                        placeholder="v1.0"
                        className="w-36 rounded-sm border border-border-subtle bg-alabaster px-3 py-2 text-sm text-pine"
                      />
                      <Button
                        type="button"
                        variant="primary"
                        disabled={busy || dirty || !legalLabel.trim()}
                        onClick={() => setLegalPublishOpen(true)}
                      >
                        <Lock className="size-4" aria-hidden="true" />
                        <span>Publish legal version</span>
                      </Button>
                    </div>
                  </div>
                ) : null}

                <div className="flex flex-wrap gap-2">
                  {!isLegal && canPublishUrgent && latestRev ? (
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={busy || dirty}
                      onClick={() => setUrgentOpen(true)}
                    >
                      <ShieldAlert className="size-4" aria-hidden="true" />
                      <span>Urgent publish bypass…</span>
                    </Button>
                  ) : null}

                  {canUnpublish && detail.item.status === 'published' ? (
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={busy}
                      onClick={() => setUnpublishOpen(true)}
                    >
                      <Archive className="size-4" aria-hidden="true" />
                      <span>Withdraw from site…</span>
                    </Button>
                  ) : null}
                </div>
              </div>
            </div>
          </SectionCard>

          {/* Scheduling card */}
          <SectionCard
            title="Scheduled publication"
            description="Schedule approved revisions using UTC or Asia/Kolkata. Pending schedules are cancelled automatically if the content is withdrawn."
          >
            <div className="space-y-4">
              <NoticeBanner tone="info">
                Exact minute-level execution requires an external job trigger. Until automated
                scheduling is active, scheduled items execute when the internal job processor runs.
              </NoticeBanner>

              {canSchedule &&
              latestRev &&
              latestApprovalForRev &&
              (isLegal || latestApprovalForRev.status === 'approved') ? (
                <form
                  onSubmit={handleSchedule}
                  className="space-y-3 rounded-sm border border-border-subtle p-4"
                >
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="sched-dt" className="block text-xs font-medium text-pine">
                        Publication date & time
                      </label>
                      <input
                        id="sched-dt"
                        type="datetime-local"
                        required
                        value={scheduleDatetime}
                        onChange={(e) => setScheduleDatetime(e.target.value)}
                        className="mt-1 w-full rounded-sm border border-border-subtle bg-alabaster px-3 py-2 text-xs text-pine"
                      />
                    </div>
                    <div>
                      <label htmlFor="sched-tz" className="block text-xs font-medium text-pine">
                        Timezone
                      </label>
                      <select
                        id="sched-tz"
                        value={scheduleTz}
                        onChange={(e) => setScheduleTz(e.target.value as 'Asia/Kolkata' | 'UTC')}
                        className="mt-1 w-full rounded-sm border border-border-subtle bg-alabaster px-3 py-2 text-xs text-pine"
                      >
                        <option value="Asia/Kolkata">Asia/Kolkata (IST, UTC+05:30)</option>
                        <option value="UTC">UTC</option>
                      </select>
                    </div>
                  </div>
                  <Button type="submit" variant="primary" disabled={busy || dirty}>
                    <CalendarClock className="size-4" aria-hidden="true" />
                    <span>Schedule approved revision</span>
                  </Button>
                </form>
              ) : null}

              {detail.schedules.length === 0 ? (
                <EmptyState
                  title="No schedules recorded"
                  description="Approved revisions can be scheduled for future publication."
                />
              ) : (
                <ul className="space-y-2">
                  {detail.schedules.map((s) => (
                    <li
                      key={s.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-border-subtle bg-alabaster px-3 py-2 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-pine">
                          <Clock className="mr-1 inline size-3" aria-hidden="true" />
                          <LocalTimestamp value={s.scheduledForUtc} /> ({s.displayTimezone})
                        </p>
                        <p className="text-[11px] text-text-secondary">
                          v{s.scheduleVersion} · {s.status} · by {s.createdByName}
                        </p>
                      </div>
                      {s.status === 'pending' && canSchedule ? (
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={busy}
                          onClick={() => void handleCancelSchedule(s.id)}
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                          <span>Cancel</span>
                        </Button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </SectionCard>
        </div>
      ) : null}

      {/* TAB 4: SEO & FIXED SECTIONS */}
      {tab === 'seo' ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <SectionCard
            title="Fixed optional sections"
            description="Section ordering is locked by brand architecture. Only approved optional sections may be toggled visible or hidden."
          >
            {optionalSections.length === 0 ? (
              <EmptyState
                title="All sections are mandatory"
                description="This content type does not expose optional toggleable sections."
              />
            ) : (
              <ul className="space-y-2">
                {optionalSections.map((key) => {
                  const enabled = sectionVis[key] ?? true;
                  return (
                    <li
                      key={key}
                      className="flex items-center justify-between rounded-sm border border-border-subtle bg-alabaster px-4 py-3"
                    >
                      <span className="font-sans text-sm font-medium text-pine">
                        {SECTION_LABELS[key] ?? key}
                      </span>
                      <label className="flex items-center gap-2 text-xs font-medium text-pine">
                        <input
                          type="checkbox"
                          disabled={!canWrite}
                          checked={enabled}
                          onChange={(e) => {
                            setSectionVis((prev) => ({ ...prev, [key]: e.target.checked }));
                            setDirty(true);
                          }}
                          className="size-4 accent-pine"
                        />
                        <span>{enabled ? 'Visible' : 'Hidden'}</span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
          </SectionCard>

          <SectionCard
            title="Search & sharing metadata"
            description="Metadata snapshots are frozen upon publication so draft edits never leak publicly."
          >
            <div className="space-y-3">
              <div>
                <label htmlFor="seo-title" className="block text-xs font-medium text-pine">
                  Meta title
                </label>
                <input
                  id="seo-title"
                  type="text"
                  maxLength={120}
                  disabled={!canWrite}
                  value={seoTitle}
                  onChange={(e) => {
                    setSeoTitle(e.target.value);
                    setDirty(true);
                  }}
                  className="mt-1 w-full rounded-sm border border-border-subtle bg-alabaster px-3 py-2 text-sm text-pine disabled:opacity-60"
                />
              </div>
              <div>
                <label htmlFor="seo-desc" className="block text-xs font-medium text-pine">
                  Meta description
                </label>
                <textarea
                  id="seo-desc"
                  rows={3}
                  maxLength={320}
                  disabled={!canWrite}
                  value={seoDesc}
                  onChange={(e) => {
                    setSeoDesc(e.target.value);
                    setDirty(true);
                  }}
                  className="mt-1 w-full rounded-sm border border-border-subtle bg-alabaster px-3 py-2 text-sm text-pine disabled:opacity-60"
                />
              </div>
              <div>
                <label htmlFor="seo-canon" className="block text-xs font-medium text-pine">
                  Canonical path or URL
                </label>
                <input
                  id="seo-canon"
                  type="text"
                  disabled={!canWrite}
                  value={seoCanonical}
                  onChange={(e) => {
                    setSeoCanonical(e.target.value);
                    setDirty(true);
                  }}
                  placeholder="/insights/cloud-migration"
                  className="mt-1 w-full rounded-sm border border-border-subtle bg-alabaster px-3 py-2 font-mono text-xs text-pine disabled:opacity-60"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-pine">
                <input
                  type="checkbox"
                  disabled={!canWrite}
                  checked={seoNoIndex}
                  onChange={(e) => {
                    setSeoNoIndex(e.target.checked);
                    setDirty(true);
                  }}
                  className="size-4 accent-pine"
                />
                <span>Ask search engines not to index this page (noindex)</span>
              </label>
            </div>
          </SectionCard>
        </div>
      ) : null}

      {/* Rollback to draft dialog */}
      <dialog
        ref={rollbackDialogRef}
        aria-labelledby={rollbackTitleId}
        onCancel={(e) => {
          e.preventDefault();
          if (!busy) setRollbackTarget(null);
        }}
        className="ar-dialog m-auto w-[min(92vw,30rem)] rounded-lg border border-border-gold bg-surface-white p-0 text-pine shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-border-subtle bg-pine px-5 py-3.5 text-alabaster">
          <h2 id={rollbackTitleId} className="font-sans text-base font-semibold">
            Restore {rollbackTarget?.label} as new draft
          </h2>
          <button
            type="button"
            disabled={busy}
            onClick={() => setRollbackTarget(null)}
            aria-label="Close rollback dialog"
            className="rounded-sm p-1 text-alabaster hover:bg-pine-hover"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
        <form onSubmit={handleConfirmRollback} className="space-y-4 p-5">
          <p className="text-xs leading-relaxed text-text-secondary">
            Restoring creates a brand-new draft revision. It does{' '}
            <strong className="text-pine">not</strong> automatically replace live public content.
            The restored draft must pass the applicable approval workflow before publishing.
          </p>
          <div>
            <label htmlFor="rb-reason" className="block text-xs font-medium text-pine">
              Reason for restoring
            </label>
            <input
              id="rb-reason"
              type="text"
              required
              minLength={3}
              maxLength={400}
              value={rollbackReason}
              onChange={(e) => setRollbackReason(e.target.value)}
              placeholder="e.g., Reverting wording error in draft"
              className="mt-1 w-full rounded-sm border border-border-subtle bg-alabaster px-3 py-2 text-sm text-pine"
            />
          </div>
          <div className="flex justify-end gap-2 border-t border-border-subtle pt-3">
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => setRollbackTarget(null)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={busy}>
              {busy ? 'Creating draft…' : 'Create draft copy'}
            </Button>
          </div>
        </form>
      </dialog>

      {/* Urgent publish bypass dialog (ordinary only) */}
      <dialog
        ref={urgentDialogRef}
        aria-label="Urgent publication acknowledgement"
        onCancel={(e) => {
          e.preventDefault();
          if (!busy) setUrgentOpen(false);
        }}
        className="ar-dialog m-auto w-[min(94vw,32rem)] rounded-lg border border-border-gold bg-surface-white p-0 text-pine shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-border-subtle bg-pine px-5 py-3.5 text-alabaster">
          <h2 className="font-sans text-base font-semibold">Urgent publication bypass</h2>
          <button
            type="button"
            disabled={busy}
            onClick={() => setUrgentOpen(false)}
            aria-label="Close urgent publish dialog"
            className="rounded-sm p-1 text-alabaster hover:bg-pine-hover"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
        <form onSubmit={handleUrgentPublish} className="space-y-4 p-5">
          <p className="text-xs leading-relaxed text-text-secondary">
            Bypasses standard peer review for <strong className="text-pine">ordinary</strong>{' '}
            content only. This action is audited permanently and notifies Directors immediately.
            Fresh critical re-authentication (5-minute window) is required.
          </p>
          <div>
            <label htmlFor="urg-reason" className="block text-xs font-medium text-pine">
              Urgent justification (min 10 characters)
            </label>
            <textarea
              id="urg-reason"
              rows={2}
              required
              minLength={10}
              value={urgentReason}
              onChange={(e) => setUrgentReason(e.target.value)}
              className="mt-1 w-full rounded-sm border border-border-subtle bg-alabaster px-3 py-2 text-sm text-pine"
            />
          </div>
          <div>
            <label htmlFor="urg-phrase" className="block text-xs font-medium text-pine">
              Type <span className="font-bold">{URGENT_PUBLISH_ACK_PHRASE}</span> to confirm
            </label>
            <input
              id="urg-phrase"
              type="text"
              required
              value={urgentPhrase}
              onChange={(e) => setUrgentPhrase(e.target.value)}
              placeholder={URGENT_PUBLISH_ACK_PHRASE}
              className="mt-1 w-full rounded-sm border border-border-subtle bg-alabaster px-3 py-2 text-sm text-pine"
            />
          </div>
          {!isCriticalFresh && !urgentReauthed ? (
            <div className="space-y-3 rounded-sm border border-border-gold bg-alabaster p-3.5">
              <p className="font-sans text-xs font-semibold text-pine">
                Fresh critical re-authentication required (5-minute window)
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="urg-pass" className="block text-xs font-medium text-pine">
                    Password
                  </label>
                  <input
                    id="urg-pass"
                    type="password"
                    autoComplete="current-password"
                    required
                    value={urgentPassword}
                    onChange={(e) => setUrgentPassword(e.target.value)}
                    className="mt-1 w-full rounded-sm border border-border-subtle bg-surface-white px-3 py-2 text-sm text-pine"
                  />
                </div>
                <div>
                  <label htmlFor="urg-totp" className="block text-xs font-medium text-pine">
                    6-digit TOTP code
                  </label>
                  <input
                    id="urg-totp"
                    type="text"
                    inputMode="numeric"
                    pattern="\d{6}"
                    maxLength={6}
                    autoComplete="one-time-code"
                    required
                    value={urgentTotp}
                    onChange={(e) => setUrgentTotp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    className="mt-1 w-full rounded-sm border border-border-subtle bg-surface-white px-3 py-2 font-mono text-sm tracking-widest text-pine"
                  />
                </div>
              </div>
              {googleConfigured ? (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-2.5">
                  <span className="text-[11px] text-text-secondary">
                    Using Google SSO? Re-verify and return here automatically (no auto-publish).
                  </span>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={busy || googleReauthBusy}
                    onClick={() => void handleGoogleUrgentReauth()}
                  >
                    {googleReauthBusy ? 'Redirecting…' : 'Re-verify with Google'}
                  </Button>
                </div>
              ) : (
                <p className="text-[11px] text-text-secondary">
                  Google-only accounts should re-verify via Security &amp; Sessions (fresh sign-in
                  flow preserves same-identity checks) before returning here.
                </p>
              )}
            </div>
          ) : null}
          {urgentError ? <NoticeBanner tone="error">{urgentError}</NoticeBanner> : null}
          <div className="flex justify-end gap-2 border-t border-border-subtle pt-3">
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => setUrgentOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={
                busy ||
                urgentPhrase.trim() !== URGENT_PUBLISH_ACK_PHRASE ||
                urgentReason.trim().length < 10
              }
            >
              {busy ? 'Publishing…' : 'Publish urgently'}
            </Button>
          </div>
        </form>
      </dialog>

      {/* Legal publication confirmation */}
      <CriticalActionDialog
        open={legalPublishOpen}
        title="Publish legal / critical version"
        description={`Publishes revision r${latestRev?.revisionNumber ?? 1} into the permanent, immutable legal archive as "${legalLabel}". Requires an executed 2-director quorum matching this exact content hash.`}
        confirmLabel="Publish legal version"
        requireReason={false}
        needsReauth={!isCriticalFresh}
        reauthWindowLabel="5-minute critical window"
        busy={busy}
        onCancel={() => setLegalPublishOpen(false)}
        onConfirm={async ({ confirmationPhrase }) => {
          const ok = await postAction(
            `/api/admin/content/${detail.item.id}/publish`,
            {
              revisionId: latestRev!.id,
              expectedVersion: detail.item.version,
              approvalRequestId: latestApprovalForRev!.id,
              confirmationPhrase: confirmationPhrase || CRITICAL_CONFIRMATION_PHRASE,
              legalVersionLabel: legalLabel.trim(),
            },
            `Legal version "${legalLabel.trim()}" published and archived immutably.`,
          );
          if (ok) setLegalPublishOpen(false);
        }}
      />

      {/* Withdraw / unpublish dialog */}
      <CriticalActionDialog
        open={unpublishOpen}
        title="Withdraw published content"
        description={
          pendingSchedules.length > 0
            ? `Removes this item from the public website immediately (expire: 0) and cancels ${pendingSchedules.length} pending scheduled publication(s) transactionally.`
            : 'Removes this item from the public website immediately using targeted cache eviction (expire: 0).'
        }
        confirmLabel="Withdraw content"
        requireReason
        needsReauth={isLegal && !isCriticalFresh}
        reauthWindowLabel={isLegal ? '5-minute critical window' : '40-minute routine window'}
        busy={busy}
        onCancel={() => setUnpublishOpen(false)}
        onConfirm={async ({ confirmationPhrase, reason }) => {
          const ok = await postAction(
            `/api/admin/content/${detail.item.id}/unpublish`,
            {
              expectedVersion: detail.item.version,
              reason,
              confirmationPhrase,
            },
            pendingSchedules.length > 0
              ? `Content withdrawn and ${pendingSchedules.length} pending schedule(s) cancelled.`
              : 'Content withdrawn and immediate cache eviction queued.',
          );
          if (ok) setUnpublishOpen(false);
        }}
      />
    </div>
  );
}
