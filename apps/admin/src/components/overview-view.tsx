'use client';

import Link from 'next/link';
import { ArrowRight, Bell, FileSearch, Scale, ShieldCheck, Users } from 'lucide-react';
import { StatusBadge } from '@arovyannt/ui';
import { formatAuditAction, formatDeliveryProvider } from '../lib/format';
import { CountUpNumber } from './count-up-number';
import { LocalTimestamp } from './local-timestamp';
import { EmptyState, PageHeader, ResponsiveTable, SectionCard } from './ui-helpers';

export interface OverviewData {
  capabilities: {
    canReadUsers: boolean;
    canReadAllowlist: boolean;
    canReadInvitations: boolean;
    canReadGovernance: boolean;
    canReadAudit: boolean;
    canReadNotifications: boolean;
  };
  isProduction: boolean;
  metrics: {
    accounts: {
      registeredUsers: number;
      activeReadyUsers: number;
      pendingMfaUsers: number;
      suspendedUsers: number;
      revokedAccessUsers: number;
    } | null;
    allowlist: {
      allowed: number;
      revoked: number;
    } | null;
    pendingInvitations: number | null;
    pendingApprovals: number | null;
    auditEventsTotal: number | null;
    unreadNotifications: number | null;
  };
  operatingMode: 'initial_delivery' | 'formal_director_governance' | null;
  dbStatus: 'ok' | 'not_configured' | 'down';
  emailProvider: 'local_test' | 'resend';
  recentAudit: Array<{
    id: string;
    occurredAtUtc: string;
    actorId: string;
    category: string;
    action: string;
    outcome: string;
    entityType: string | null;
    entityId: string | null;
  }> | null;
}

export function OverviewView({
  data,
  accessDenied,
}: {
  data: OverviewData;
  accessDenied?: boolean;
}) {
  const cards: Array<{
    label: string;
    value: number;
    href: string;
    icon: typeof Users;
    note: string;
  }> = [];

  if (data.capabilities.canReadUsers && data.metrics.accounts) {
    const a = data.metrics.accounts;
    const parts = [`${a.registeredUsers} registered`, `${a.pendingMfaUsers} pending MFA`];
    if (a.suspendedUsers > 0) parts.push(`${a.suspendedUsers} suspended`);
    if (a.revokedAccessUsers > 0) parts.push(`${a.revokedAccessUsers} revoked`);
    cards.push({
      label: 'Active & Ready Accounts',
      value: a.activeReadyUsers,
      href: '/access',
      icon: Users,
      note: parts.join(' · '),
    });
  }

  if (data.capabilities.canReadAllowlist && data.metrics.allowlist) {
    cards.push({
      label: 'Allowlisted Emails',
      value: data.metrics.allowlist.allowed,
      href: '/access',
      icon: ShieldCheck,
      note: `${data.metrics.allowlist.revoked} revoked email(s)`,
    });
  } else if (data.capabilities.canReadInvitations && data.metrics.pendingInvitations !== null) {
    cards.push({
      label: 'Pending Invitations',
      value: data.metrics.pendingInvitations,
      href: '/access',
      icon: ShieldCheck,
      note: 'Expiring single-use tokens',
    });
  }

  if (data.capabilities.canReadGovernance && data.metrics.pendingApprovals !== null) {
    cards.push({
      label: 'Pending Approvals',
      value: data.metrics.pendingApprovals,
      href: '/governance',
      icon: Scale,
      note:
        data.operatingMode === 'formal_director_governance'
          ? 'Formal quorum mode'
          : 'Initial delivery mode',
    });
  }

  if (data.capabilities.canReadAudit && data.metrics.auditEventsTotal !== null) {
    cards.push({
      label: 'Audit Events',
      value: data.metrics.auditEventsTotal,
      href: '/audit',
      icon: FileSearch,
      note: 'Protected, append-only log',
    });
  }

  if (cards.length === 0 && data.capabilities.canReadNotifications) {
    cards.push({
      label: 'Unread Notifications',
      value: data.metrics.unreadNotifications ?? 0,
      href: '/notifications',
      icon: Bell,
      note: 'Your authorized inbox',
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="AROVYANNT Admin Console"
        title="Console Overview"
        description="Live database-backed status scoped strictly to your role permissions."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge tone="dark-mint">
              Database: {data.dbStatus === 'ok' ? 'Connected' : data.dbStatus.toUpperCase()}
            </StatusBadge>
            {data.operatingMode ? (
              <StatusBadge tone="dark-gold">
                {data.operatingMode === 'formal_director_governance'
                  ? 'Formal Governance'
                  : 'Initial Delivery'}
              </StatusBadge>
            ) : null}
          </div>
        }
      />

      {accessDenied ? (
        <div
          role="alert"
          className="rounded-sm border border-pine bg-tint px-4 py-3 font-sans text-sm font-medium text-pine"
        >
          Your account lacks permission for that section. Access denials are recorded in the audit
          log.
        </div>
      ) : null}

      <section
        aria-label="Key metrics"
        className={`grid min-w-0 gap-4 sm:grid-cols-2 ${
          cards.length >= 4 ? 'xl:grid-cols-4' : cards.length === 3 ? 'xl:grid-cols-3' : ''
        }`}
      >
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <Link
              key={card.label}
              href={card.href}
              className="group flex flex-col justify-between gap-4 rounded-md border border-border-subtle bg-surface-white p-5 transition hover:border-sage focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
            >
              <div className="flex items-start justify-between gap-3">
                <p className="font-sans text-xs font-semibold uppercase tracking-wide text-text-secondary">
                  {card.label}
                </p>
                <Icon className="size-4 text-sage" aria-hidden="true" />
              </div>
              <div>
                <p className="font-sans text-3xl font-bold text-pine">
                  <CountUpNumber value={card.value} label={card.label} />
                </p>
                <p className="mt-1 flex items-center justify-between gap-2 font-sans text-xs text-text-secondary">
                  <span>{card.note}</span>
                  <ArrowRight
                    className="size-3.5 shrink-0 text-sage transition group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </p>
              </div>
            </Link>
          );
        })}
      </section>

      <div
        className={`grid min-w-0 gap-6 ${
          data.capabilities.canReadAudit ? 'lg:grid-cols-[minmax(0,1fr)_20rem]' : 'lg:grid-cols-2'
        }`}
      >
        {data.capabilities.canReadAudit && data.recentAudit ? (
          <SectionCard
            title="Recent Security & Governance Activity"
            description="Latest protected, append-only hash-chained audit records."
            action={
              <Link
                href="/audit"
                className="font-sans text-xs font-semibold text-pine underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
              >
                View full audit trail
              </Link>
            }
          >
            {data.recentAudit.length === 0 ? (
              <EmptyState
                title="No audit events yet"
                description="Authentication, access, and governance mutations will appear here automatically."
              />
            ) : (
              <ResponsiveTable label="Recent audit events">
                <table className="w-full min-w-[36rem] border-collapse text-left font-sans text-xs">
                  <caption className="sr-only">Six most recent audit events</caption>
                  <thead className="bg-tint text-pine">
                    <tr>
                      <th scope="col" className="px-3 py-2.5 font-semibold">
                        Time (Local)
                      </th>
                      <th scope="col" className="px-3 py-2.5 font-semibold">
                        Event
                      </th>
                      <th scope="col" className="px-3 py-2.5 font-semibold">
                        Category
                      </th>
                      <th scope="col" className="px-3 py-2.5 font-semibold">
                        Outcome
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle">
                    {data.recentAudit.map((row) => (
                      <tr key={row.id} className="bg-surface-white hover:bg-alabaster/70">
                        <td className="px-3 py-2.5 whitespace-nowrap text-text-secondary tabular-nums">
                          <LocalTimestamp value={row.occurredAtUtc} />
                        </td>
                        <td className="px-3 py-2.5 font-medium text-pine">
                          {formatAuditAction(row.action)}
                        </td>
                        <td className="px-3 py-2.5 capitalize text-text-secondary">
                          {row.category}
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize ${
                              row.outcome === 'success'
                                ? 'bg-pine text-mint'
                                : 'border border-pine/20 bg-tint text-pine'
                            }`}
                          >
                            {row.outcome}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ResponsiveTable>
            )}
          </SectionCard>
        ) : (
          <SectionCard
            title="Your Workspace Access"
            description="Navigation and metrics reflect your assigned permissions."
          >
            <p className="font-sans text-sm leading-relaxed text-text-secondary">
              Use the sidebar to access your authorized modules. Privileged audit, access
              management, and administrative controls are restricted server-side and hidden from
              unauthorized roles.
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              {data.capabilities.canReadGovernance ? (
                <Link
                  href="/governance"
                  className="font-sans text-xs font-semibold text-pine underline underline-offset-4"
                >
                  Open Governance
                </Link>
              ) : null}
              {data.capabilities.canReadNotifications ? (
                <Link
                  href="/notifications"
                  className="font-sans text-xs font-semibold text-pine underline underline-offset-4"
                >
                  Open Notifications
                </Link>
              ) : null}
              <Link
                href="/security"
                className="font-sans text-xs font-semibold text-pine underline underline-offset-4"
              >
                Manage Security &amp; Sessions
              </Link>
            </div>
          </SectionCard>
        )}

        <SectionCard
          title="Security Posture"
          description="Active server-enforced session and delivery controls."
        >
          <dl className="flex flex-col gap-3 font-sans text-sm">
            <div className="flex items-center justify-between gap-3 border-b border-border-subtle pb-2.5">
              <dt className="text-text-secondary">Mandatory MFA</dt>
              <dd className="font-semibold text-pine">TOTP enforced</dd>
            </div>
            <div className="flex items-center justify-between gap-3 border-b border-border-subtle pb-2.5">
              <dt className="text-text-secondary">Inactivity Lock</dt>
              <dd className="font-semibold text-pine">15 min (server)</dd>
            </div>
            <div className="flex items-center justify-between gap-3 border-b border-border-subtle pb-2.5">
              <dt className="text-text-secondary">Email Delivery</dt>
              <dd className="font-semibold text-pine">
                {formatDeliveryProvider(data.emailProvider)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 border-b border-border-subtle pb-2.5">
              <dt className="text-text-secondary">Pending Invites</dt>
              <dd className="font-semibold text-pine tabular-nums">
                {data.capabilities.canReadInvitations && data.metrics.pendingInvitations !== null
                  ? data.metrics.pendingInvitations
                  : 'Restricted'}
              </dd>
            </div>
            {data.capabilities.canReadNotifications ? (
              <div className="flex items-center justify-between gap-3">
                <dt className="flex items-center gap-1.5 text-text-secondary">
                  <Bell className="size-3.5 text-sage" aria-hidden="true" />
                  <span>Unread Alerts</span>
                </dt>
                <dd className="font-semibold text-pine tabular-nums">
                  {data.metrics.unreadNotifications ?? 0}
                </dd>
              </div>
            ) : null}
          </dl>
        </SectionCard>
      </div>
    </div>
  );
}
