'use client';

import { useState } from 'react';
import { Button } from '@arovyannt/ui';
import {
  formatAuditAction,
  formatLocalTimestamp,
  formatRoleLabel,
  formatUtcTimestamp,
} from '../lib/format';
import { LocalTimestamp } from './local-timestamp';
import { EmptyState, NoticeBanner, PageHeader, ResponsiveTable, SectionCard } from './ui-helpers';

export interface AuditEventRow {
  id: string;
  occurredAtUtc: string;
  actorId: string;
  actorRole: string;
  category: string;
  action: string;
  outcome: string;
  entityType: string | null;
  entityId: string | null;
  revision: number | null;
  correlationId: string;
  beforeRedactedJson: Record<string, unknown> | null;
  afterRedactedJson: Record<string, unknown> | null;
  changedFieldsJson: string[];
  redactedFieldsJson: string[];
  referenceRevisionId: string | null;
  referenceHash: string | null;
  previousEventHash: string | null;
  eventHash: string;
}

export interface AuditInitialData {
  items: AuditEventRow[];
  total: number;
  page: number;
  pageSize: number;
}

export function AuditView({ initialData }: { initialData: AuditInitialData }) {
  const [data, setData] = useState<AuditInitialData>(initialData);
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [outcome, setOutcome] = useState('');
  const [selected, setSelected] = useState<AuditEventRow | null>(null);
  const [snapshot, setSnapshot] = useState<Record<string, unknown> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function runQuery(nextPage: number) {
    setBusy(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set('page', String(nextPage));
      params.set('pageSize', '20');
      if (q.trim()) params.set('q', q.trim());
      if (category) params.set('category', category);
      if (outcome) params.set('outcome', outcome);

      const res = await fetch(`/api/admin/audit?${params.toString()}`, { cache: 'no-store' });
      const json = (await res.json()) as {
        ok?: boolean;
        data?: AuditInitialData;
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setError(json.error?.message ?? 'Failed to query audit log.');
        return;
      }
      setData(json.data);
    } finally {
      setBusy(false);
    }
  }

  async function loadRevisionSnapshot(revisionId: string) {
    const res = await fetch(`/api/admin/audit?revisionId=${encodeURIComponent(revisionId)}`, {
      cache: 'no-store',
    });
    const json = (await res.json()) as {
      ok?: boolean;
      data?: { revision?: { snapshotRedactedJson?: Record<string, unknown> } };
    };
    if (res.ok && json.ok && json.data?.revision?.snapshotRedactedJson) {
      setSnapshot(json.data.revision.snapshotRedactedJson);
    }
  }

  const totalPages = Math.max(1, Math.ceil(data.total / data.pageSize));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Protected Forensic Log"
        title="Audit Trail"
        description="Protected, append-only hash-chained event records with automatic redaction and revision snapshots for large payloads. Database-owner tamper resistance is outside application-role guarantees."
      />

      {error ? <NoticeBanner tone="error">{error}</NoticeBanner> : null}

      <SectionCard title="Search & Filter" description={`${data.total} matching audit record(s).`}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runQuery(1);
          }}
          className="grid gap-3 sm:grid-cols-[1fr_10rem_10rem_auto] sm:items-end"
        >
          <label className="flex flex-col gap-1 font-sans text-xs font-medium text-pine">
            <span>Search event, actor, entity, or correlation ID</span>
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="e.g. mfa.enrolled or governance"
              className="rounded-sm border border-border-subtle bg-alabaster px-3 py-2 text-sm text-pine"
            />
          </label>
          <label className="flex flex-col gap-1 font-sans text-xs font-medium text-pine">
            <span>Category</span>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="rounded-sm border border-border-subtle bg-alabaster px-3 py-2 text-sm text-pine"
            >
              <option value="">All</option>
              <option value="auth">Auth</option>
              <option value="security">Security</option>
              <option value="governance">Governance</option>
              <option value="content">Content</option>
              <option value="system">System</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 font-sans text-xs font-medium text-pine">
            <span>Outcome</span>
            <select
              value={outcome}
              onChange={(e) => setOutcome(e.target.value)}
              className="rounded-sm border border-border-subtle bg-alabaster px-3 py-2 text-sm text-pine"
            >
              <option value="">All</option>
              <option value="success">Success</option>
              <option value="denied">Denied</option>
              <option value="failure">Failure</option>
            </select>
          </label>
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? 'Filtering…' : 'Apply'}
          </Button>
        </form>
      </SectionCard>

      <SectionCard title="Events">
        {data.items.length === 0 ? (
          <EmptyState
            title="No matching audit events"
            description="Adjust filters or perform an authorized admin action to generate events."
          />
        ) : (
          <div className="flex flex-col gap-4">
            <ResponsiveTable label="Audit trail events">
              <table className="w-full min-w-[54rem] border-collapse text-left font-sans text-xs">
                <caption className="sr-only">
                  Paginated protected append-only audit trail events
                </caption>
                <thead className="bg-tint text-pine">
                  <tr>
                    <th scope="col" className="px-3 py-2.5 font-semibold">
                      Timestamp (Local)
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-semibold">
                      Event
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-semibold">
                      Role
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-semibold">
                      Entity
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-semibold">
                      Outcome
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-semibold">
                      Inspect
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {data.items.map((row) => (
                    <tr key={row.id} className="bg-surface-white hover:bg-alabaster/70">
                      <td className="px-3 py-2.5 whitespace-nowrap text-text-secondary tabular-nums">
                        <LocalTimestamp value={row.occurredAtUtc} />
                      </td>
                      <td className="px-3 py-2.5 font-medium text-pine">
                        {formatAuditAction(row.action)}
                      </td>
                      <td className="px-3 py-2.5 text-text-secondary">
                        {formatRoleLabel(row.actorRole)}
                      </td>
                      <td className="px-3 py-2.5 text-text-secondary">
                        {row.entityType ? `${row.entityType.replace(/_/g, ' ')}` : '—'}
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize ${
                            row.outcome === 'success'
                              ? 'bg-pine text-mint'
                              : 'border border-pine/20 bg-tint text-pine'
                          }`}
                        >
                          {row.outcome}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <button
                          type="button"
                          onClick={() => {
                            setSelected(row);
                            setSnapshot(null);
                          }}
                          className="font-semibold text-pine underline underline-offset-4 hover:text-sage"
                        >
                          Details
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ResponsiveTable>

            <div className="flex items-center justify-between font-sans text-xs text-text-secondary">
              <span>
                Page {data.page} of {totalPages}
              </span>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy || data.page <= 1}
                  onClick={() => void runQuery(data.page - 1)}
                >
                  Previous
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy || data.page >= totalPages}
                  onClick={() => void runQuery(data.page + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          </div>
        )}
      </SectionCard>

      {selected ? (
        <SectionCard
          title={`Event Detail: ${formatAuditAction(selected.action)}`}
          description={`Occurred: ${formatUtcTimestamp(selected.occurredAtUtc)} · Local: ${formatLocalTimestamp(selected.occurredAtUtc)}`}
          action={
            <button
              type="button"
              onClick={() => setSelected(null)}
              className="font-sans text-xs font-semibold text-pine underline underline-offset-4"
            >
              Close detail
            </button>
          }
        >
          <div className="grid gap-4 font-sans text-xs md:grid-cols-2">
            <div>
              <p className="font-semibold text-pine">Technical Identifiers</p>
              <p className="mt-1 font-mono text-[11px] text-text-secondary">
                Action code: {selected.action}
              </p>
              <p className="mt-0.5 font-mono text-[11px] text-text-secondary">
                Actor ID: {selected.actorId} ({selected.actorRole})
              </p>
              <p className="mt-0.5 font-mono text-[11px] text-text-secondary">
                Event ID: {selected.id}
              </p>
              <p className="mt-0.5 font-mono text-[11px] text-text-secondary">
                Entity: {selected.entityType ?? '—'}:{selected.entityId ?? '—'}
              </p>
              <p className="mt-0.5 font-mono text-[11px] text-text-secondary">
                Correlation: {selected.correlationId}
              </p>
            </div>
            <div>
              <p className="font-semibold text-pine">Hash Chain</p>
              <p className="mt-1 break-all font-mono text-[11px] text-text-secondary">
                Event: {selected.eventHash}
              </p>
              <p className="mt-1 break-all font-mono text-[11px] text-text-secondary">
                Previous: {selected.previousEventHash ?? 'GENESIS'}
              </p>
              <p className="mt-2 font-semibold text-pine">Changed / Redacted Fields</p>
              <p className="mt-0.5 text-text-secondary">
                Changed: {selected.changedFieldsJson.join(', ') || 'None'}
              </p>
              <p className="mt-0.5 text-text-secondary">
                Redacted: {selected.redactedFieldsJson.join(', ') || 'None'}
              </p>
            </div>
            <div className="md:col-span-2">
              <p className="font-semibold text-pine">Redacted Before / After Diff</p>
              <pre className="mt-1 max-h-64 overflow-auto rounded-sm bg-alabaster p-3 font-mono text-[11px] text-pine">
                {JSON.stringify(
                  { before: selected.beforeRedactedJson, after: selected.afterRedactedJson },
                  null,
                  2,
                )}
              </pre>
            </div>
            {selected.referenceRevisionId ? (
              <div className="md:col-span-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => void loadRevisionSnapshot(selected.referenceRevisionId!)}
                >
                  Load revision snapshot ({selected.referenceRevisionId})
                </Button>
                {snapshot ? (
                  <pre className="mt-2 max-h-64 overflow-auto rounded-sm bg-alabaster p-3 font-mono text-[11px] text-pine">
                    {JSON.stringify(snapshot, null, 2)}
                  </pre>
                ) : null}
              </div>
            ) : null}
          </div>
        </SectionCard>
      ) : null}
    </div>
  );
}
