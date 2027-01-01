'use client';

import { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Archive,
  CheckCircle2,
  Clock,
  FileEdit,
  FilePlus2,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  ContentClassificationSchema,
  ContentStatusSchema,
  ContentTypeSchema,
  type ContentClassification,
  type ContentStatus,
  type ContentType,
} from '@arovyannt/contracts';
import { Button, StatusBadge, type BadgeTone } from '@arovyannt/ui';
import type { ContentInventoryRow } from '../lib/cms-queries';
import { EmptyState, NoticeBanner, PageHeader, ResponsiveTable, SectionCard } from './ui-helpers';
import { LocalTimestamp } from './local-timestamp';

const TYPE_LABELS: Record<ContentType, string> = {
  homepage: 'Homepage',
  service_category: 'Service Category',
  service: 'Service',
  product: 'Product',
  insight: 'Insight',
  about_leadership: 'About & Leadership',
  legal_policy: 'Legal Policy',
  site_navigation: 'Site Navigation',
  seo_global: 'Global SEO',
};

const STATUS_META: Record<
  ContentStatus,
  { label: string; tone: BadgeTone; icon: typeof FileEdit }
> = {
  draft: { label: 'Draft', tone: 'light-neutral', icon: FileEdit },
  in_review: { label: 'In Review', tone: 'dark-gold', icon: Clock },
  changes_requested: { label: 'Changes Requested', tone: 'dark-gold', icon: ShieldAlert },
  approved: { label: 'Approved', tone: 'dark-mint', icon: CheckCircle2 },
  scheduled: { label: 'Scheduled', tone: 'dark-gold', icon: Clock },
  published: { label: 'Published', tone: 'dark-mint', icon: CheckCircle2 },
  unpublished: { label: 'Withdrawn', tone: 'pine', icon: Archive },
  archived: { label: 'Archived', tone: 'light-neutral', icon: Archive },
};

export interface ContentInventoryViewProps {
  initialData: {
    items: ContentInventoryRow[];
    total: number;
    page: number;
    pageSize: number;
  };
  canWrite: boolean;
}

export function ContentInventoryView({ initialData, canWrite }: ContentInventoryViewProps) {
  const router = useRouter();
  const [data, setData] = useState(initialData);
  const [q, setQ] = useState('');
  const [contentType, setContentType] = useState('');
  const [status, setStatus] = useState('');
  const [classification, setClassification] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // New draft dialog state
  const createDialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [createOpen, setCreateOpen] = useState(false);
  const [newType, setNewType] = useState<ContentType>('insight');
  const [newClass, setNewClass] = useState<ContentClassification>('ordinary');
  const [newSlug, setNewSlug] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = createDialogRef.current;
    if (!dialog) return;
    if (createOpen && !dialog.open) {
      setCreateError(null);
      dialog.showModal();
    } else if (!createOpen && dialog.open) {
      dialog.close();
    }
  }, [createOpen]);

  async function fetchInventory(nextPage = 1) {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set('q', q.trim());
      if (contentType) params.set('contentType', contentType);
      if (status) params.set('status', status);
      if (classification) params.set('classification', classification);
      params.set('page', String(nextPage));
      params.set('pageSize', String(data.pageSize));
      const res = await fetch(`/api/admin/content?${params.toString()}`);
      const json = (await res.json()) as {
        ok?: boolean;
        data?: typeof initialData;
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setError(json.error?.message ?? 'Unable to load content inventory.');
        return;
      }
      setData(json.data);
    } catch {
      setError('Unable to reach the server. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  async function handleCreateDraft(e: React.FormEvent) {
    e.preventDefault();
    setCreateError(null);
    setCreating(true);
    try {
      const effectiveClass =
        newType === 'legal_policy' && newClass === 'ordinary' ? 'legal' : newClass;
      const res = await fetch('/api/admin/content', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contentType: newType,
          slug: newSlug.trim().toLowerCase(),
          classification: effectiveClass,
          sectionVisibility: {},
          seoMeta: { title: newTitle.trim() || undefined },
          bodyAst: {
            type: 'doc',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: '' }] }],
          },
          changeSummary: 'Initial draft',
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        data?: { contentItemId: string };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setCreateError(json.error?.message ?? 'Unable to create content draft.');
        setCreating(false);
        return;
      }
      setCreateOpen(false);
      router.push(`/content/${json.data.contentItemId}`);
    } catch {
      setCreateError('Unable to create draft. Check your connection and retry.');
      setCreating(false);
    }
  }

  const totalPages = Math.max(1, Math.ceil(data.total / data.pageSize));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Structured CMS"
        title="Content Inventory"
        description="Manage governed website content across fixed sections with revision-bound approvals, dual retention, and immutable legal archives."
        actions={
          canWrite ? (
            <Button type="button" variant="primary" onClick={() => setCreateOpen(true)}>
              <FilePlus2 className="size-4" aria-hidden="true" />
              <span>New content draft</span>
            </Button>
          ) : null
        }
      />

      {error ? <NoticeBanner tone="error">{error}</NoticeBanner> : null}

      <SectionCard
        title="Filter inventory"
        description="Search and narrow results server-side without loading the entire content table."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void fetchInventory(1);
          }}
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
        >
          <div className="sm:col-span-2 lg:col-span-2">
            <label htmlFor="cms-search" className="sr-only">
              Search by title or slug
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-2.5 left-3 size-4 text-text-secondary"
                aria-hidden="true"
              />
              <input
                id="cms-search"
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search title or slug..."
                className="w-full rounded-sm border border-border-subtle bg-alabaster py-2 pr-3 pl-9 font-sans text-sm text-pine focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
              />
            </div>
          </div>

          <div>
            <label htmlFor="cms-type" className="sr-only">
              Content type
            </label>
            <select
              id="cms-type"
              value={contentType}
              onChange={(e) => setContentType(e.target.value)}
              className="w-full rounded-sm border border-border-subtle bg-alabaster px-3 py-2 font-sans text-sm text-pine focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
            >
              <option value="">All types</option>
              {ContentTypeSchema.options.map((t) => (
                <option key={t} value={t}>
                  {TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="cms-status" className="sr-only">
              Lifecycle status
            </label>
            <select
              id="cms-status"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="w-full rounded-sm border border-border-subtle bg-alabaster px-3 py-2 font-sans text-sm text-pine focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
            >
              <option value="">All statuses</option>
              {ContentStatusSchema.options.map((st) => (
                <option key={st} value={st}>
                  {STATUS_META[st].label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex gap-2">
            <select
              aria-label="Classification filter"
              value={classification}
              onChange={(e) => setClassification(e.target.value)}
              className="min-w-0 flex-1 rounded-sm border border-border-subtle bg-alabaster px-2 py-2 font-sans text-sm text-pine focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
            >
              <option value="">All tiers</option>
              {ContentClassificationSchema.options.map((c) => (
                <option key={c} value={c}>
                  {c[0]!.toUpperCase() + c.slice(1)}
                </option>
              ))}
            </select>
            <Button type="submit" variant="secondary" disabled={loading}>
              {loading ? 'Loading…' : 'Apply'}
            </Button>
          </div>
        </form>
      </SectionCard>

      <SectionCard
        title={`Content items (${data.total})`}
        description="Select an item to edit drafts, inspect revisions, manage approvals, or schedule publication."
      >
        {data.items.length === 0 ? (
          <EmptyState
            title="No content items match your filters"
            description={
              canWrite
                ? 'Create a new content draft or clear your active search filters.'
                : 'Try adjusting your search filters to view available content.'
            }
          />
        ) : (
          <>
            {/* Mobile stacked-card presentation (zero clipped badges or horizontal scroll) */}
            <ul aria-label="Content inventory items" className="space-y-3 md:hidden">
              {data.items.map((row) => {
                const meta = STATUS_META[row.status];
                const StatusIcon = meta.icon;
                return (
                  <li
                    key={row.id}
                    className="rounded-md border border-border-subtle bg-surface-white p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-pine">{row.title}</p>
                        <p className="mt-0.5 truncate font-mono text-xs text-text-secondary">
                          /{row.slug}
                        </p>
                      </div>
                      <StatusBadge tone={meta.tone} className="shrink-0 gap-1.5">
                        <StatusIcon className="size-3" aria-hidden="true" />
                        <span>{meta.label}</span>
                      </StatusBadge>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-text-secondary">
                      <span className="font-medium text-pine">{TYPE_LABELS[row.contentType]}</span>
                      {row.classification !== 'ordinary' ? (
                        <span className="rounded-sm border border-border-gold bg-tint px-1.5 py-0.5 text-[11px] font-semibold uppercase text-pine">
                          {row.classification}
                        </span>
                      ) : null}
                      {row.pendingScheduleForUtc ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-pine">
                          <Clock className="size-3" aria-hidden="true" />
                          Scheduled
                        </span>
                      ) : null}
                      {row.openApprovalStatus ? (
                        <span>Review: {row.openApprovalStatus.replace('_', ' ')}</span>
                      ) : null}
                    </div>
                    <div className="mt-3 flex items-center justify-between gap-2 border-t border-border-subtle pt-3 text-xs text-text-secondary">
                      <div className="min-w-0">
                        <span className="font-medium text-pine tabular-nums">
                          {row.hasPublishedSnapshot
                            ? `v${row.publishedVersionNumber} live`
                            : 'Not live'}
                        </span>
                        <span> · Draft r{row.latestRevisionNumber} · </span>
                        <LocalTimestamp value={row.updatedAtUtc} />
                      </div>
                      <Link
                        href={`/content/${row.id}`}
                        aria-label={`Open ${row.title}`}
                        className="inline-flex shrink-0 items-center rounded-sm border border-border-subtle px-3 py-1.5 text-xs font-semibold text-pine transition hover:bg-tint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
                      >
                        Open
                      </Link>
                    </div>
                  </li>
                );
              })}
            </ul>

            {/* Desktop table presentation */}
            <div className="hidden md:block">
              <ResponsiveTable label="Content inventory table">
                <table className="w-full min-w-[46rem] border-collapse text-left font-sans text-sm">
                  <thead className="border-b border-border-subtle bg-alabaster text-xs font-semibold uppercase tracking-wide text-text-secondary">
                    <tr>
                      <th className="px-4 py-3">Content</th>
                      <th className="px-4 py-3">Type</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Published</th>
                      <th className="px-4 py-3">Updated</th>
                      <th className="px-4 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle bg-surface-white">
                    {data.items.map((row) => {
                      const meta = STATUS_META[row.status];
                      const StatusIcon = meta.icon;
                      return (
                        <tr key={row.id} className="hover:bg-alabaster/60">
                          <td className="px-4 py-3">
                            <div className="font-semibold text-pine">{row.title}</div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-text-secondary">
                              <span className="font-mono">/{row.slug}</span>
                              {row.classification !== 'ordinary' ? (
                                <span className="rounded-sm border border-border-gold bg-tint px-1.5 py-0.5 text-[11px] font-semibold uppercase text-pine">
                                  {row.classification}
                                </span>
                              ) : null}
                              {row.pendingScheduleForUtc ? (
                                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-pine">
                                  <Clock className="size-3" aria-hidden="true" />
                                  Scheduled
                                </span>
                              ) : null}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-xs text-pine">
                            {TYPE_LABELS[row.contentType]}
                          </td>
                          <td className="px-4 py-3">
                            <StatusBadge tone={meta.tone} className="gap-1.5">
                              <StatusIcon className="size-3" aria-hidden="true" />
                              <span>{meta.label}</span>
                            </StatusBadge>
                            {row.openApprovalStatus ? (
                              <p className="mt-1 text-[11px] text-text-secondary">
                                Review: {row.openApprovalStatus.replace('_', ' ')}
                              </p>
                            ) : null}
                          </td>
                          <td className="px-4 py-3 text-xs text-pine tabular-nums">
                            {row.hasPublishedSnapshot ? (
                              <span>v{row.publishedVersionNumber} live</span>
                            ) : (
                              <span className="text-text-secondary">Not live</span>
                            )}
                            <div className="text-[11px] text-text-secondary">
                              Draft r{row.latestRevisionNumber} · {row.latestAuthorName}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-xs text-text-secondary">
                            <LocalTimestamp value={row.updatedAtUtc} />
                          </td>
                          <td className="px-4 py-3 text-right">
                            <Link
                              href={`/content/${row.id}`}
                              className="inline-flex items-center rounded-sm border border-border-subtle px-3 py-1.5 text-xs font-semibold text-pine transition hover:bg-tint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
                            >
                              Open
                            </Link>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </ResponsiveTable>
            </div>

            {totalPages > 1 ? (
              <div className="mt-4 flex items-center justify-between text-xs text-text-secondary">
                <span>
                  Page {data.page} of {totalPages}
                </span>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={loading || data.page <= 1}
                    onClick={() => void fetchInventory(data.page - 1)}
                  >
                    Previous
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={loading || data.page >= totalPages}
                    onClick={() => void fetchInventory(data.page + 1)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            ) : null}
          </>
        )}
      </SectionCard>

      <dialog
        ref={createDialogRef}
        aria-labelledby={titleId}
        onCancel={(e) => {
          e.preventDefault();
          if (!creating) setCreateOpen(false);
        }}
        className="ar-dialog m-auto w-[min(94vw,32rem)] rounded-lg border border-border-gold bg-surface-white p-0 text-pine shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-border-subtle bg-pine px-6 py-4 text-alabaster">
          <h2 id={titleId} className="font-sans text-base font-semibold">
            Create new content draft
          </h2>
          <button
            type="button"
            disabled={creating}
            onClick={() => setCreateOpen(false)}
            aria-label="Close new draft dialog"
            className="rounded-sm p-1 text-alabaster hover:bg-pine-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
        <form onSubmit={handleCreateDraft} className="space-y-4 p-6">
          <div>
            <label htmlFor="new-title" className="block font-sans text-xs font-medium text-pine">
              Content title
            </label>
            <input
              id="new-title"
              type="text"
              required
              maxLength={120}
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="e.g., Cloud Migration Playbook"
              className="mt-1 w-full rounded-sm border border-border-subtle bg-alabaster px-3 py-2 font-sans text-sm text-pine focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
            />
          </div>
          <div>
            <label htmlFor="new-slug" className="block font-sans text-xs font-medium text-pine">
              URL identifier (slug)
            </label>
            <input
              id="new-slug"
              type="text"
              required
              pattern="[a-z0-9][a-z0-9\-]*"
              value={newSlug}
              onChange={(e) => setNewSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))}
              placeholder="cloud-migration-playbook"
              className="mt-1 w-full rounded-sm border border-border-subtle bg-alabaster px-3 py-2 font-mono text-sm text-pine focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="new-type" className="block font-sans text-xs font-medium text-pine">
                Content type
              </label>
              <select
                id="new-type"
                value={newType}
                onChange={(e) => {
                  const t = e.target.value as ContentType;
                  setNewType(t);
                  if (t === 'legal_policy' && newClass === 'ordinary') {
                    setNewClass('legal');
                  }
                }}
                className="mt-1 w-full rounded-sm border border-border-subtle bg-alabaster px-3 py-2 font-sans text-sm text-pine focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
              >
                {ContentTypeSchema.options.map((t) => (
                  <option key={t} value={t}>
                    {TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="new-class" className="block font-sans text-xs font-medium text-pine">
                Governance tier
              </label>
              <select
                id="new-class"
                value={newType === 'legal_policy' && newClass === 'ordinary' ? 'legal' : newClass}
                onChange={(e) => setNewClass(e.target.value as ContentClassification)}
                className="mt-1 w-full rounded-sm border border-border-subtle bg-alabaster px-3 py-2 font-sans text-sm text-pine focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
              >
                {newType !== 'legal_policy' ? <option value="ordinary">Ordinary</option> : null}
                <option value="legal">Legal (2-director quorum)</option>
                <option value="critical">Critical (2-director quorum)</option>
              </select>
            </div>
          </div>
          {createError ? <NoticeBanner tone="error">{createError}</NoticeBanner> : null}
          <div className="flex justify-end gap-3 border-t border-border-subtle pt-4">
            <Button
              type="button"
              variant="secondary"
              disabled={creating}
              onClick={() => setCreateOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={creating}>
              {creating ? 'Creating…' : 'Create draft'}
            </Button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
