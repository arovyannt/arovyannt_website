'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Button } from '@arovyannt/ui';
import {
  formatDeliveryProvider,
  formatDeliveryStatus,
  formatRequestLifecycleLabel,
} from '../lib/format';
import { LocalTimestamp } from './local-timestamp';
import { EmptyState, NoticeBanner, PageHeader, ResponsiveTable, SectionCard } from './ui-helpers';

export interface NotificationInboxItem {
  recipientId: string;
  eventId: string;
  templateKey: string;
  severity: string;
  title: string;
  body: string;
  resourceType: string | null;
  resourceId: string | null;
  resourceStatus: string | null;
  requestDeadlock: boolean | null;
  readAtUtc: string | null;
  createdAtUtc: string;
}

export interface DeliveryAttemptRow {
  attemptId: string;
  recipientId: string;
  recipientEmail: string;
  channel: string;
  title: string;
  templateKey: string;
  attemptNumber: number;
  status: string;
  provider: string;
  errorSummary: string | null;
  attemptedAtUtc: string;
}

export function NotificationsView({
  canManage,
  deliveryScope = 'none',
  canReadGovernance,
  initialInbox,
  initialUnread,
  initialDeliveryLog,
}: {
  canManage: boolean;
  deliveryScope?: 'global' | 'invitations_and_self' | 'self' | 'none';
  canReadGovernance: boolean;
  initialInbox: NotificationInboxItem[];
  initialUnread: number;
  initialDeliveryLog: DeliveryAttemptRow[];
}) {
  const [inbox, setInbox] = useState(initialInbox);
  const [unread, setUnread] = useState(initialUnread);
  const [deliveryLog, setDeliveryLog] = useState(initialDeliveryLog);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; text: string } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);

  async function refresh() {
    const res = await fetch('/api/admin/notifications', { cache: 'no-store' });
    const json = (await res.json()) as {
      ok?: boolean;
      data?: {
        inbox: NotificationInboxItem[];
        unreadCount: number;
        deliveryLog: DeliveryAttemptRow[];
      };
    };
    if (res.ok && json.ok && json.data) {
      setInbox(json.data.inbox);
      setUnread(json.data.unreadCount);
      setDeliveryLog(json.data.deliveryLog);
    }
  }

  async function markRead(recipientId: string) {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/notifications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'mark_read', recipientId }),
      });
      if (!res.ok) throw new Error('Unable to mark notification read.');
      await refresh();
    } catch (err) {
      setFeedback({ tone: 'error', text: err instanceof Error ? err.message : 'Failed.' });
    } finally {
      setBusy(false);
    }
  }

  async function retryEmail(recipientId: string) {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/notifications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'retry_email', recipientId }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: { message?: string } };
      if (!res.ok || !json.ok) {
        throw new Error(json.error?.message ?? 'Retry failed.');
      }
      setFeedback({ tone: 'success', text: 'Email retry attempt recorded.' });
      await refresh();
    } catch (err) {
      setFeedback({ tone: 'error', text: err instanceof Error ? err.message : 'Retry failed.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Alerts & Delivery History"
        title="Notifications"
        description={`In-app inbox (${unread} unread). Telegram alerting is not yet active; sensitive customer data is strictly blocked from external chat channels.`}
      />

      {feedback ? <NoticeBanner tone={feedback.tone}>{feedback.text}</NoticeBanner> : null}

      <SectionCard title="In-App Inbox">
        {inbox.length === 0 ? (
          <EmptyState
            title="No notifications"
            description="Active governance requests, invitations, and security alerts addressed to your account will appear here."
          />
        ) : (
          <ul className="flex flex-col gap-3">
            {inbox.map((item) => {
              const lifecycleLabel = formatRequestLifecycleLabel(item.resourceStatus);
              return (
                <li
                  key={item.recipientId}
                  className={`rounded-sm border p-4 ${
                    item.readAtUtc
                      ? 'border-border-subtle bg-alabaster/70'
                      : 'border-border-gold bg-surface-white'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-sans text-sm font-semibold text-pine">{item.title}</p>
                        {lifecycleLabel ? (
                          <span className="rounded-full bg-tint px-2 py-0.5 font-sans text-[11px] font-semibold text-pine">
                            {lifecycleLabel}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 font-sans text-xs text-text-secondary">
                        <LocalTimestamp value={item.createdAtUtc} />
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {item.resourceType === 'approval_request' && canReadGovernance ? (
                        <Link
                          href="/governance"
                          className="font-sans text-xs font-semibold text-pine underline underline-offset-4 hover:text-sage"
                        >
                          Open Governance
                        </Link>
                      ) : null}
                      {!item.readAtUtc ? (
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={busy}
                          onClick={() => void markRead(item.recipientId)}
                        >
                          Mark read
                        </Button>
                      ) : (
                        <span className="font-sans text-xs text-text-secondary">Read</span>
                      )}
                    </div>
                  </div>
                  <p className="mt-2 font-sans text-sm text-pine">{item.body}</p>
                </li>
              );
            })}
          </ul>
        )}
      </SectionCard>

      {canManage ? (
        <SectionCard
          title="Delivery History"
          description={
            deliveryScope === 'global'
              ? 'Global delivery log across recipients. Distinguishes simulated local delivery from live external email delivery. Token-bearing emails must be reissued rather than retried.'
              : deliveryScope === 'invitations_and_self'
                ? 'Scoped to your account notifications and invitation delivery attempts. Token-bearing emails must be reissued rather than retried.'
                : 'Scoped strictly to delivery attempts addressed to your account.'
          }
        >
          {deliveryLog.length === 0 ? (
            <EmptyState
              title="No delivery records yet"
              description="Triggered notifications record delivery attempts here."
            />
          ) : (
            <ResponsiveTable label="Notification delivery history">
              <table className="w-full min-w-[50rem] border-collapse text-left font-sans text-xs">
                <caption className="sr-only">Notification delivery attempt log</caption>
                <thead className="bg-tint text-pine">
                  <tr>
                    <th scope="col" className="px-3 py-2.5 font-semibold">
                      Time (Local)
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-semibold">
                      Recipient
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-semibold">
                      Channel
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-semibold">
                      Delivery Provider
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-semibold">
                      Attempt
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-semibold">
                      Status
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-semibold">
                      Action
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {deliveryLog.map((d) => {
                    const isTokenEmail =
                      d.templateKey === 'auth.invitation_issued' ||
                      d.templateKey === 'auth.password_reset';
                    return (
                      <tr key={d.attemptId} className="bg-surface-white">
                        <td className="px-3 py-2.5 whitespace-nowrap text-text-secondary tabular-nums">
                          <LocalTimestamp value={d.attemptedAtUtc} />
                        </td>
                        <td className="px-3 py-2.5 text-pine">{d.recipientEmail}</td>
                        <td className="px-3 py-2.5 capitalize text-text-secondary">
                          {d.channel.replace('_', ' ')}
                        </td>
                        <td className="px-3 py-2.5 text-text-secondary">
                          {formatDeliveryProvider(d.provider)}
                        </td>
                        <td className="px-3 py-2.5 text-pine tabular-nums">#{d.attemptNumber}</td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              d.provider === 'local_test'
                                ? 'bg-tint text-pine'
                                : d.status === 'delivered' || d.status === 'sent'
                                  ? 'bg-pine text-mint'
                                  : 'bg-tint text-pine'
                            }`}
                          >
                            {formatDeliveryStatus(d.status, d.provider)}
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          {d.channel === 'email' && d.status === 'failed' && !isTokenEmail ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void retryEmail(d.recipientId)}
                              className="font-semibold text-pine underline underline-offset-4 hover:text-sage"
                            >
                              Retry
                            </button>
                          ) : (
                            <span className="text-text-secondary">
                              {d.errorSummary ?? (isTokenEmail ? 'Reissue to resend' : '—')}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </ResponsiveTable>
          )}
        </SectionCard>
      ) : null}
    </div>
  );
}
