'use client';

import { useState } from 'react';
import { Button } from '@arovyannt/ui';
import { ROLE_LABELS, type PermissionKey, type RoleKey } from '@arovyannt/contracts';
import { formatReadinessLabel, formatRoleLabel } from '../lib/format';
import { CriticalActionDialog } from './critical-action-dialog';
import { LocalTimestamp } from './local-timestamp';
import { EmptyState, NoticeBanner, PageHeader, ResponsiveTable, SectionCard } from './ui-helpers';

export interface AccessData {
  currentUserId: string;
  isFresh: boolean;
  isRoutineFresh: boolean;
  isCriticalFresh: boolean;
  freshAuthPolicy: {
    routineMinutes: number;
    criticalMinutes: number;
  };
  isProduction: boolean;
  capabilities: {
    canReadAllowlist: boolean;
    canManageAllowlist: boolean;
    canReadInvitations: boolean;
    canManageInvitations: boolean;
    canSuspendUsers: boolean;
    canManageRoles: boolean;
  };
  allowlist: Array<{
    id: string;
    email: string;
    roleKey: string;
    status: string;
    note: string;
    createdAt: string;
  }>;
  invitations: Array<{
    id: string;
    email: string;
    roleKey: string;
    status: string;
    expiresAt: string;
    acceptedAt: string | null;
    createdAt: string;
  }>;
  users: Array<{
    id: string;
    name: string;
    email: string;
    status: string;
    twoFactorEnabled: boolean;
    allowlistStatus: string;
    readinessStatus: string;
    lastActivityAt: string | null;
    roles: string[];
    overrides: Array<{ permissionKey: string; effect: string; reason: string }>;
  }>;
  permissions: Array<{ key: string; label: string; category: string }>;
}

interface PendingCritical {
  title: string;
  description: string;
  confirmLabel: string;
  requireReason?: boolean;
  needsReauth?: boolean;
  reauthWindowLabel?: string;
  body: Record<string, unknown>;
}

const ALL_ROLE_KEYS: RoleKey[] = [
  'super_administrator',
  'director',
  'administrator',
  'content_manager',
  'viewer',
];

export function AccessView({ initialData }: { initialData: AccessData }) {
  const [data, setData] = useState<AccessData>(initialData);
  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [allowEmail, setAllowEmail] = useState('');
  const [allowRole, setAllowRole] = useState<RoleKey | ''>('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteHours, setInviteHours] = useState(72);

  const otherUsers = data.users.filter((u) => u.id !== data.currentUserId);
  const [reassignUserId, setReassignUserId] = useState(otherUsers[0]?.id ?? '');
  const [reassignRole, setReassignRole] = useState<RoleKey | ''>('');

  const [overrideUserId, setOverrideUserId] = useState(data.users[0]?.id ?? '');
  const [overridePerm, setOverridePerm] = useState<PermissionKey>('audit:events:export');
  const [overrideEffect, setOverrideEffect] = useState<'grant' | 'deny' | 'clear'>('deny');

  const [critical, setCritical] = useState<PendingCritical | null>(null);

  const registeredEmails = new Set(data.users.map((u) => u.email.toLowerCase()));
  const allowlistedMap = new Map(data.allowlist.map((a) => [a.email.toLowerCase(), a]));
  const invitableAllowlist = data.allowlist.filter(
    (a) => a.status === 'allowed' && !registeredEmails.has(a.email.toLowerCase()),
  );
  const matchedInviteAllow = allowlistedMap.get(inviteEmail.trim().toLowerCase());
  const matchedInviteRegistered = registeredEmails.has(inviteEmail.trim().toLowerCase());

  const activeReadyCount = data.users.filter((u) => u.readinessStatus === 'active_ready').length;
  const pendingMfaCount = data.users.filter((u) => u.readinessStatus === 'pending_mfa').length;
  const suspendedCount = data.users.filter((u) => u.readinessStatus === 'suspended').length;
  const revokedUserCount = data.users.filter(
    (u) => u.readinessStatus === 'allowlist_revoked',
  ).length;
  const allowedEmailCount = data.allowlist.filter((a) => a.status === 'allowed').length;
  const revokedEmailCount = data.allowlist.filter((a) => a.status === 'revoked').length;

  async function refresh() {
    const res = await fetch('/api/admin/access', { cache: 'no-store' });
    const json = (await res.json()) as { ok?: boolean; data?: AccessData };
    if (res.ok && json.ok && json.data) {
      setData(json.data);
    }
  }

  async function postMutation(body: Record<string, unknown>) {
    const res = await fetch('/api/admin/access', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = (await res.json()) as {
      ok?: boolean;
      data?: {
        oneTimeInviteUrl?: string;
        roleKey?: string;
        revokedPreviousCount?: number;
        emailDelivery?: {
          status: 'sent' | 'failed' | 'suppressed';
          provider: 'local_test' | 'resend';
          errorSummary?: string;
        } | null;
      };
      error?: { message?: string };
    };
    if (!res.ok || !json.ok) {
      throw new Error(json.error?.message ?? 'Action failed.');
    }
    return json.data;
  }

  async function handleInviteAction(email: string, reissue: boolean) {
    setFeedback(null);
    setInviteUrl(null);
    setBusy(true);
    try {
      const res = await postMutation({
        action: reissue ? 'reissue_invite' : 'create_invite',
        email,
        expiresInHours: inviteHours,
      });
      if (!reissue) setInviteEmail('');
      if (res?.oneTimeInviteUrl) {
        setInviteUrl(res.oneTimeInviteUrl);
      }
      const roleNote = res?.roleKey ? ` (${formatRoleLabel(res.roleKey)})` : '';
      const revokedNote =
        res?.revokedPreviousCount && res.revokedPreviousCount > 0
          ? ` Revoked ${res.revokedPreviousCount} prior pending invitation(s).`
          : '';
      const delivery = res?.emailDelivery;
      if (delivery?.status === 'failed') {
        const reason = delivery.errorSummary ? ` (${delivery.errorSummary})` : '';
        setFeedback({
          tone: 'error',
          text: `Invitation ${reissue ? 'reissued' : 'created'}${roleNote}.${revokedNote} Email delivery failed via ${delivery.provider}${reason}. Check Notifications delivery log or copy the one-time link below.`,
        });
      } else {
        const deliveryNote =
          delivery?.provider === 'resend' && delivery.status === 'sent'
            ? ' Email accepted by Resend for delivery.'
            : delivery?.provider === 'local_test'
              ? ' Simulated locally (no external email sent).'
              : '';
        setFeedback({
          tone: 'success',
          text: `Expiring single-use invitation ${reissue ? 'reissued' : 'created'}${roleNote}.${revokedNote}${deliveryNote} The link below is displayed only once.`,
        });
      }
      await refresh();
    } catch (err) {
      setFeedback({ tone: 'error', text: err instanceof Error ? err.message : 'Invite failed.' });
    } finally {
      setBusy(false);
    }
  }

  const caps = data.capabilities;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Identity & Access"
        title="Access Control"
        description="Server-enforced email allowlist, single-use invitation onboarding, account readiness, role assignment, and permission overrides."
      />

      {feedback ? <NoticeBanner tone={feedback.tone}>{feedback.text}</NoticeBanner> : null}

      <section
        aria-label="Account readiness summary"
        className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6"
      >
        {[
          { label: 'Registered', value: data.users.length },
          { label: 'Active & Ready', value: activeReadyCount },
          { label: 'Pending MFA', value: pendingMfaCount },
          { label: 'Suspended', value: suspendedCount },
          { label: 'Revoked Accounts', value: revokedUserCount },
          ...(caps.canReadAllowlist
            ? [
                {
                  label: 'Allowlisted Emails',
                  value: `${allowedEmailCount} (${revokedEmailCount} rev.)`,
                },
              ]
            : []),
        ].map((item) => (
          <div
            key={item.label}
            className="rounded-md border border-border-subtle bg-surface-white px-4 py-3"
          >
            <p className="font-sans text-[11px] font-semibold uppercase tracking-wide text-text-secondary">
              {item.label}
            </p>
            <p className="mt-1 font-sans text-xl font-bold text-pine tabular-nums">{item.value}</p>
          </div>
        ))}
      </section>

      {inviteUrl ? (
        <div className="rounded-sm border border-border-gold bg-surface-white p-4">
          <p className="font-sans text-xs font-semibold uppercase tracking-wide text-pine">
            One-time invitation link (copy now — not stored in readable form)
          </p>
          <p className="mt-2 break-all rounded-sm bg-alabaster px-3 py-2 font-mono text-xs text-pine select-all">
            {inviteUrl}
          </p>
        </div>
      ) : null}

      {caps.canManageAllowlist || caps.canManageInvitations ? (
        <div
          className={`grid gap-6 ${caps.canManageAllowlist && caps.canManageInvitations ? 'lg:grid-cols-2' : ''}`}
        >
          {caps.canManageAllowlist ? (
            <SectionCard
              title="Add to Email Allowlist"
              description="Explicit role selection is required. Only allowlisted emails can redeem invitations or sign in."
            >
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!allowRole) {
                    setFeedback({
                      tone: 'error',
                      text: 'Select an explicit role before proceeding.',
                    });
                    return;
                  }
                  const isPrivileged =
                    allowRole === 'director' || allowRole === 'super_administrator';
                  setCritical({
                    title: 'Authorize Allowlist Email',
                    description: `Add ${allowEmail.trim().toLowerCase()} with role "${formatRoleLabel(allowRole)}" to the server-side allowlist.`,
                    confirmLabel: 'Authorize email',
                    needsReauth: isPrivileged ? !data.isCriticalFresh : !data.isRoutineFresh,
                    reauthWindowLabel: isPrivileged
                      ? `${data.freshAuthPolicy.criticalMinutes}-minute critical window`
                      : `${data.freshAuthPolicy.routineMinutes}-minute routine window`,
                    body: { action: 'add_allowlist', email: allowEmail, roleKey: allowRole },
                  });
                }}
                className="flex flex-col gap-3"
              >
                <div className="grid gap-3 sm:grid-cols-[1fr_12rem]">
                  <label className="flex flex-col gap-1 font-sans text-xs font-medium text-pine">
                    <span>Email address</span>
                    <input
                      type="email"
                      required
                      value={allowEmail}
                      onChange={(e) => setAllowEmail(e.target.value)}
                      placeholder={
                        data.isProduction ? 'member@arovyannt.in' : 'member@test.arovyannt.invalid'
                      }
                      className="rounded-sm border border-border-subtle bg-alabaster px-3 py-2 text-sm text-pine focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
                    />
                  </label>
                  <label className="flex flex-col gap-1 font-sans text-xs font-medium text-pine">
                    <span>Assigned role</span>
                    <select
                      required
                      value={allowRole}
                      onChange={(e) => setAllowRole(e.target.value as RoleKey | '')}
                      className="rounded-sm border border-border-subtle bg-alabaster px-3 py-2 text-sm text-pine focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
                    >
                      <option value="">Select a role…</option>
                      {ALL_ROLE_KEYS.map((rk) => (
                        <option key={rk} value={rk}>
                          {ROLE_LABELS[rk]}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div>
                  <Button type="submit" variant="primary" disabled={!allowRole}>
                    Review &amp; authorize email
                  </Button>
                </div>
              </form>
            </SectionCard>
          ) : null}

          {caps.canManageInvitations ? (
            <SectionCard
              title="Issue Single-Use Invitation"
              description="The invitation role is derived automatically from the server-side allowlist entry."
            >
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleInviteAction(inviteEmail, false);
                }}
                className="flex flex-col gap-3"
              >
                <div className="grid gap-3 sm:grid-cols-[1fr_7rem]">
                  <label className="flex flex-col gap-1 font-sans text-xs font-medium text-pine">
                    <span>Allowlisted unregistered email</span>
                    <input
                      type="email"
                      required
                      list="invitable-allowlist-emails"
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder={
                        invitableAllowlist[0]?.email ??
                        (data.isProduction
                          ? 'member@arovyannt.in'
                          : 'member@test.arovyannt.invalid')
                      }
                      className="rounded-sm border border-border-subtle bg-alabaster px-3 py-2 text-sm text-pine focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
                    />
                    <datalist id="invitable-allowlist-emails">
                      {invitableAllowlist.map((entry) => (
                        <option key={entry.id} value={entry.email} />
                      ))}
                    </datalist>
                  </label>
                  <label className="flex flex-col gap-1 font-sans text-xs font-medium text-pine">
                    <span>TTL (hours)</span>
                    <input
                      type="number"
                      min={1}
                      max={168}
                      value={inviteHours}
                      onChange={(e) => setInviteHours(Number(e.target.value) || 72)}
                      className="rounded-sm border border-border-subtle bg-alabaster px-3 py-2 text-sm text-pine tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
                    />
                  </label>
                </div>
                <p className="font-sans text-xs text-text-secondary">
                  {matchedInviteRegistered ? (
                    'An account is already registered for this email.'
                  ) : matchedInviteAllow?.status === 'allowed' ? (
                    <>
                      Derived allowlist role:{' '}
                      <strong className="text-pine">
                        {formatRoleLabel(matchedInviteAllow.roleKey)}
                      </strong>
                    </>
                  ) : matchedInviteAllow?.status === 'revoked' ? (
                    'This email is currently revoked on the allowlist.'
                  ) : (
                    'Role is locked to the authorized allowlist entry.'
                  )}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="submit"
                    variant="primary"
                    disabled={
                      busy || matchedInviteRegistered || matchedInviteAllow?.status !== 'allowed'
                    }
                  >
                    {busy ? 'Creating…' : 'Create invitation'}
                  </Button>
                </div>
              </form>
            </SectionCard>
          ) : null}
        </div>
      ) : null}

      {caps.canReadAllowlist || caps.canManageAllowlist ? (
        <SectionCard
          title="Server-Side Email Allowlist"
          description="Revoking an email immediately invalidates all active sessions and pending invitations for that address."
        >
          {data.allowlist.length === 0 ? (
            <EmptyState
              title="No allowlist records"
              description="No authorized emails are currently registered."
            />
          ) : (
            <ResponsiveTable label="Email allowlist">
              <table className="w-full min-w-[42rem] border-collapse text-left font-sans text-xs">
                <caption className="sr-only">Server-side email allowlist</caption>
                <thead className="bg-tint text-pine">
                  <tr>
                    <th scope="col" className="px-3 py-2.5 font-semibold">
                      Email
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-semibold">
                      Assigned Role
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-semibold">
                      Status
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-semibold">
                      Note
                    </th>
                    {caps.canManageAllowlist ? (
                      <th scope="col" className="px-3 py-2.5 font-semibold">
                        Action
                      </th>
                    ) : null}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {data.allowlist.map((row) => (
                    <tr key={row.id} className="bg-surface-white">
                      <td className="px-3 py-2.5 font-medium text-pine">{row.email}</td>
                      <td className="px-3 py-2.5 text-text-secondary">
                        {formatRoleLabel(row.roleKey)}
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize ${
                            row.status === 'allowed' ? 'bg-pine text-mint' : 'bg-tint text-pine'
                          }`}
                        >
                          {row.status}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-text-secondary">{row.note || '—'}</td>
                      {caps.canManageAllowlist ? (
                        <td className="px-3 py-2.5">
                          {row.status === 'allowed' ? (
                            <button
                              type="button"
                              onClick={() => {
                                const isPrivileged =
                                  row.roleKey === 'director' ||
                                  row.roleKey === 'super_administrator';
                                setCritical({
                                  title: 'Revoke Allowlist Email',
                                  description: `Revoke ${row.email} and purge any active sessions and pending invitations.`,
                                  confirmLabel: 'Revoke access',
                                  needsReauth: isPrivileged
                                    ? !data.isCriticalFresh
                                    : !data.isRoutineFresh,
                                  reauthWindowLabel: isPrivileged
                                    ? `${data.freshAuthPolicy.criticalMinutes}-minute critical window`
                                    : `${data.freshAuthPolicy.routineMinutes}-minute routine window`,
                                  body: {
                                    action: 'revoke_allowlist',
                                    email: row.email,
                                    roleKey: row.roleKey,
                                  },
                                });
                              }}
                              className="font-semibold text-pine underline underline-offset-4 hover:text-sage"
                            >
                              Revoke
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                const isPrivileged =
                                  row.roleKey === 'director' ||
                                  row.roleKey === 'super_administrator';
                                setCritical({
                                  title: 'Restore Allowlist Email',
                                  description: `Restore ${row.email} (${formatRoleLabel(row.roleKey)}) on the server-side allowlist.`,
                                  confirmLabel: 'Restore access',
                                  needsReauth: isPrivileged
                                    ? !data.isCriticalFresh
                                    : !data.isRoutineFresh,
                                  reauthWindowLabel: isPrivileged
                                    ? `${data.freshAuthPolicy.criticalMinutes}-minute critical window`
                                    : `${data.freshAuthPolicy.routineMinutes}-minute routine window`,
                                  body: {
                                    action: 'add_allowlist',
                                    email: row.email,
                                    roleKey: row.roleKey,
                                  },
                                });
                              }}
                              className="font-semibold text-pine underline underline-offset-4 hover:text-sage"
                            >
                              Restore
                            </button>
                          )}
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </ResponsiveTable>
          )}
        </SectionCard>
      ) : null}

      <SectionCard
        title="Registered User Accounts"
        description="Readiness distinguishes active MFA-enrolled accounts from pending MFA, suspended, or allowlist-revoked identities."
      >
        {data.users.length === 0 ? (
          <EmptyState
            title="No registered accounts"
            description="Redeem an invitation to activate an account."
          />
        ) : (
          <ResponsiveTable label="Registered user accounts">
            <table className="w-full min-w-[48rem] border-collapse text-left font-sans text-xs">
              <caption className="sr-only">Registered user accounts</caption>
              <thead className="bg-tint text-pine">
                <tr>
                  <th scope="col" className="px-3 py-2.5 font-semibold">
                    User
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">
                    Role
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">
                    MFA
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">
                    Access Readiness
                  </th>
                  {caps.canManageRoles ? (
                    <th scope="col" className="px-3 py-2.5 font-semibold">
                      Overrides
                    </th>
                  ) : null}
                  {caps.canSuspendUsers ? (
                    <th scope="col" className="px-3 py-2.5 font-semibold">
                      Action
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {data.users.map((u) => (
                  <tr key={u.id} className="bg-surface-white">
                    <td className="px-3 py-2.5">
                      <p className="font-semibold text-pine">{u.name}</p>
                      <p className="text-text-secondary">{u.email}</p>
                    </td>
                    <td className="px-3 py-2.5 text-text-secondary">
                      {u.roles.map((r) => formatRoleLabel(r)).join(', ') || 'None'}
                    </td>
                    <td className="px-3 py-2.5 font-medium text-pine">
                      {u.twoFactorEnabled ? 'Enrolled' : 'Pending'}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          u.readinessStatus === 'active_ready'
                            ? 'bg-pine text-mint'
                            : 'bg-tint text-pine'
                        }`}
                      >
                        {formatReadinessLabel(u.readinessStatus)}
                      </span>
                    </td>
                    {caps.canManageRoles ? (
                      <td className="px-3 py-2.5 text-text-secondary">
                        {u.overrides.length === 0
                          ? 'None'
                          : u.overrides.map((o) => `${o.effect}:${o.permissionKey}`).join(', ')}
                      </td>
                    ) : null}
                    {caps.canSuspendUsers ? (
                      <td className="px-3 py-2.5">
                        {u.id !== data.currentUserId ? (
                          <button
                            type="button"
                            onClick={() => {
                              const isPrivileged = u.roles.some(
                                (r) => r === 'director' || r === 'super_administrator',
                              );
                              setCritical({
                                title:
                                  u.status === 'active'
                                    ? 'Suspend User Account'
                                    : 'Reactivate User Account',
                                description: `${u.status === 'active' ? 'Suspend' : 'Reactivate'} ${u.email}.${u.status === 'active' ? ' All active sessions will be revoked immediately.' : ''}`,
                                confirmLabel:
                                  u.status === 'active' ? 'Suspend account' : 'Reactivate account',
                                needsReauth: isPrivileged
                                  ? !data.isCriticalFresh
                                  : !data.isRoutineFresh,
                                reauthWindowLabel: isPrivileged
                                  ? `${data.freshAuthPolicy.criticalMinutes}-minute critical window`
                                  : `${data.freshAuthPolicy.routineMinutes}-minute routine window`,
                                body: {
                                  action: 'set_status',
                                  targetUserId: u.id,
                                  status: u.status === 'active' ? 'suspended' : 'active',
                                },
                              });
                            }}
                            className="font-semibold text-pine underline underline-offset-4 hover:text-sage"
                          >
                            {u.status === 'active' ? 'Suspend' : 'Reactivate'}
                          </button>
                        ) : (
                          <span className="text-text-secondary">Current</span>
                        )}
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </ResponsiveTable>
        )}
      </SectionCard>

      {caps.canManageRoles && otherUsers.length > 0 ? (
        <SectionCard
          title="Reassign Existing User Role"
          description="Synchronizes role assignment with the allowlist and revokes active sessions for the target account. Director membership changes are blocked while open governance requests exist."
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!reassignUserId || !reassignRole) return;
              const target = otherUsers.find((u) => u.id === reassignUserId);
              setCritical({
                title: 'Reassign User Role',
                description: `Reassign ${target?.email ?? 'selected user'} to "${formatRoleLabel(reassignRole)}". Existing sessions will be terminated immediately.`,
                confirmLabel: 'Reassign role',
                needsReauth: !data.isCriticalFresh,
                reauthWindowLabel: `${data.freshAuthPolicy.criticalMinutes}-minute critical window`,
                body: {
                  action: 'reassign_role',
                  targetUserId: reassignUserId,
                  roleKey: reassignRole,
                },
              });
            }}
            className="grid gap-3 sm:grid-cols-3 sm:items-end"
          >
            <label className="flex flex-col gap-1 font-sans text-xs font-medium text-pine">
              <span>Target account</span>
              <select
                value={reassignUserId}
                onChange={(e) => setReassignUserId(e.target.value)}
                className="rounded-sm border border-border-subtle bg-alabaster px-3 py-2 text-sm text-pine"
              >
                {otherUsers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.email} ({u.roles.map((r) => formatRoleLabel(r)).join(', ') || 'None'})
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 font-sans text-xs font-medium text-pine">
              <span>New role</span>
              <select
                required
                value={reassignRole}
                onChange={(e) => setReassignRole(e.target.value as RoleKey | '')}
                className="rounded-sm border border-border-subtle bg-alabaster px-3 py-2 text-sm text-pine"
              >
                <option value="">Select new role…</option>
                {ALL_ROLE_KEYS.map((rk) => (
                  <option key={rk} value={rk}>
                    {ROLE_LABELS[rk]}
                  </option>
                ))}
              </select>
            </label>
            <Button type="submit" variant="secondary" disabled={!reassignRole}>
              Review reassignment
            </Button>
          </form>
        </SectionCard>
      ) : null}

      {caps.canManageRoles && data.users.length > 0 ? (
        <SectionCard
          title="Per-User Permission Override"
          description="Explicit deny always overrides role grants. Users cannot grant privileges to themselves, and director quorum rights cannot be assigned to non-directors."
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setCritical({
                title: 'Apply Permission Override',
                description: `Apply "${overrideEffect}" for permission "${overridePerm}" on the selected user.`,
                confirmLabel: 'Apply override',
                needsReauth: !data.isCriticalFresh,
                reauthWindowLabel: `${data.freshAuthPolicy.criticalMinutes}-minute critical window`,
                body: {
                  action: 'set_permission_override',
                  targetUserId: overrideUserId,
                  permissionKey: overridePerm,
                  effect: overrideEffect,
                },
              });
            }}
            className="grid gap-3 sm:grid-cols-4 sm:items-end"
          >
            <label className="flex flex-col gap-1 font-sans text-xs font-medium text-pine">
              <span>Target user</span>
              <select
                value={overrideUserId}
                onChange={(e) => setOverrideUserId(e.target.value)}
                className="rounded-sm border border-border-subtle bg-alabaster px-3 py-2 text-sm text-pine"
              >
                {data.users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.email}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 font-sans text-xs font-medium text-pine">
              <span>Permission</span>
              <select
                value={overridePerm}
                onChange={(e) => setOverridePerm(e.target.value as PermissionKey)}
                className="rounded-sm border border-border-subtle bg-alabaster px-3 py-2 text-sm text-pine"
              >
                {data.permissions.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.label} ({p.key})
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 font-sans text-xs font-medium text-pine">
              <span>Effect</span>
              <select
                value={overrideEffect}
                onChange={(e) => setOverrideEffect(e.target.value as 'grant' | 'deny' | 'clear')}
                className="rounded-sm border border-border-subtle bg-alabaster px-3 py-2 text-sm text-pine"
              >
                <option value="deny">Explicit deny</option>
                <option value="grant">Explicit grant</option>
                <option value="clear">Clear override</option>
              </select>
            </label>
            <Button type="submit" variant="secondary">
              Review override
            </Button>
          </form>
        </SectionCard>
      ) : null}

      {caps.canReadInvitations || caps.canManageInvitations ? (
        <SectionCard
          title="Invitations Log"
          description="Invitation tokens are hashed at rest and never exposed after issuance."
        >
          {data.invitations.length === 0 ? (
            <EmptyState
              title="No invitations issued"
              description={
                caps.canManageInvitations
                  ? 'Issue an invitation above to onboard an allowlisted account.'
                  : 'No invitation records are present.'
              }
            />
          ) : (
            <ResponsiveTable label="Invitations">
              <table className="w-full min-w-[44rem] border-collapse text-left font-sans text-xs">
                <caption className="sr-only">Invitation records</caption>
                <thead className="bg-tint text-pine">
                  <tr>
                    <th scope="col" className="px-3 py-2.5 font-semibold">
                      Email
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-semibold">
                      Role
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-semibold">
                      Status
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-semibold">
                      Expires (Local)
                    </th>
                    {caps.canManageInvitations ? (
                      <th scope="col" className="px-3 py-2.5 font-semibold">
                        Action
                      </th>
                    ) : null}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {data.invitations.map((inv) => {
                    const isUnregisteredAllowed =
                      !registeredEmails.has(inv.email.toLowerCase()) &&
                      allowlistedMap.get(inv.email.toLowerCase())?.status === 'allowed';
                    return (
                      <tr key={inv.id} className="bg-surface-white">
                        <td className="px-3 py-2.5 font-medium text-pine">{inv.email}</td>
                        <td className="px-3 py-2.5 text-text-secondary">
                          {formatRoleLabel(inv.roleKey)}
                        </td>
                        <td className="px-3 py-2.5 capitalize text-pine">{inv.status}</td>
                        <td className="px-3 py-2.5 whitespace-nowrap text-text-secondary tabular-nums">
                          <LocalTimestamp value={inv.expiresAt} />
                        </td>
                        {caps.canManageInvitations ? (
                          <td className="px-3 py-2.5">
                            <div className="flex flex-wrap gap-3">
                              {inv.status === 'pending' ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const isPrivileged =
                                      inv.roleKey === 'director' ||
                                      inv.roleKey === 'super_administrator';
                                    setCritical({
                                      title: 'Revoke Pending Invitation',
                                      description: `Invalidate the invitation token sent to ${inv.email}.`,
                                      confirmLabel: 'Revoke invitation',
                                      requireReason: false,
                                      needsReauth: isPrivileged
                                        ? !data.isCriticalFresh
                                        : !data.isRoutineFresh,
                                      reauthWindowLabel: isPrivileged
                                        ? `${data.freshAuthPolicy.criticalMinutes}-minute critical window`
                                        : `${data.freshAuthPolicy.routineMinutes}-minute routine window`,
                                      body: { action: 'revoke_invite', invitationId: inv.id },
                                    });
                                  }}
                                  className="font-semibold text-pine underline underline-offset-4 hover:text-sage"
                                >
                                  Revoke
                                </button>
                              ) : null}
                              {isUnregisteredAllowed && inv.status !== 'accepted' ? (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleInviteAction(inv.email, true)}
                                  className="font-semibold text-sage underline underline-offset-4 hover:text-pine"
                                >
                                  Reissue
                                </button>
                              ) : null}
                              {inv.status !== 'pending' &&
                              (!isUnregisteredAllowed || inv.status === 'accepted') ? (
                                <span className="text-text-secondary">—</span>
                              ) : null}
                            </div>
                          </td>
                        ) : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </ResponsiveTable>
          )}
        </SectionCard>
      ) : null}

      <CriticalActionDialog
        open={Boolean(critical)}
        title={critical?.title ?? ''}
        description={critical?.description ?? ''}
        confirmLabel={critical?.confirmLabel}
        requireReason={critical?.requireReason ?? true}
        needsReauth={Boolean(critical?.needsReauth)}
        reauthWindowLabel={critical?.reauthWindowLabel}
        onCancel={() => setCritical(null)}
        onConfirm={async ({ confirmationPhrase, reason }) => {
          if (!critical) return;
          await postMutation({
            ...critical.body,
            confirmationPhrase,
            ...(critical.requireReason === false ? {} : { reason }),
          });
          setCritical(null);
          setFeedback({
            tone: 'success',
            text: 'Access change applied and recorded in the audit trail.',
          });
          await refresh();
        }}
      />
    </div>
  );
}
