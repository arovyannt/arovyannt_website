'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@arovyannt/ui';
import { CriticalActionDialog } from './critical-action-dialog';
import { LocalTimestamp } from './local-timestamp';
import { SignOutDialog } from './sign-out-dialog';
import { NoticeBanner, PageHeader, ResponsiveTable, SectionCard } from './ui-helpers';

export interface SecurityData {
  email: string;
  twoFactorEnabled: boolean;
  isFresh: boolean;
  isRoutineFresh: boolean;
  isCriticalFresh: boolean;
  canManagePolicy: boolean;
  unusedRecoveryCodes: number;
  googleConfigured: boolean;
  policy: {
    inactivityMinutes: number;
    absoluteExpiryHours: number;
    routineFreshAuthMinutes: number;
    criticalFreshAuthMinutes: number;
    freshAuthMinutes: number;
    totpMaxFailedAttempts: number;
    totpLockoutMinutes: number;
  };
  sessions: Array<{
    id: string;
    ipAddress: string | null;
    userAgent: string | null;
    createdAt: string;
    lastActiveAt: string;
    expiresAt: string;
    lockedAt: string | null;
    mfaVerifiedAt: string | null;
    isCurrent: boolean;
  }>;
}

export function SecurityView({ initialData }: { initialData: SecurityData }) {
  const router = useRouter();
  const [data, setData] = useState<SecurityData>(initialData);
  const [newCodes, setNewCodes] = useState<string[] | null>(null);
  const [showRegen, setShowRegen] = useState(false);
  const [currentSignOutId, setCurrentSignOutId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; text: string } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);

  async function refresh() {
    const res = await fetch('/api/admin/security', { cache: 'no-store' });
    const json = (await res.json()) as { ok?: boolean; data?: SecurityData };
    if (res.ok && json.ok && json.data) {
      setData(json.data);
    }
  }

  async function revokeSession(sessionId: string) {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/security', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'revoke_session', sessionId }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        data?: { signedOutCurrent?: boolean };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok) {
        throw new Error(json.error?.message ?? 'Unable to revoke session.');
      }
      if (json.data?.signedOutCurrent) {
        setCurrentSignOutId(null);
        router.push('/sign-in');
        router.refresh();
        return;
      }
      setFeedback({ tone: 'success', text: 'Session revoked immediately.' });
      await refresh();
    } catch (err) {
      setFeedback({ tone: 'error', text: err instanceof Error ? err.message : 'Failed.' });
    } finally {
      setBusy(false);
    }
  }

  async function revokeOthers() {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/security', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'revoke_other_sessions' }),
      });
      const json = (await res.json()) as { ok?: boolean; data?: { revokedCount?: number } };
      if (!res.ok || !json.ok) throw new Error('Unable to revoke other sessions.');
      setFeedback({
        tone: 'success',
        text: `Revoked ${json.data?.revokedCount ?? 0} other session(s).`,
      });
      await refresh();
    } catch (err) {
      setFeedback({ tone: 'error', text: err instanceof Error ? err.message : 'Failed.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Personal Security & Sessions"
        title="Security & Sessions"
        description="Manage your active server-side sessions, TOTP multi-factor authentication status, and single-use recovery codes."
      />

      {feedback ? <NoticeBanner tone={feedback.tone}>{feedback.text}</NoticeBanner> : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <SectionCard
          title="Multi-Factor Authentication"
          description="Mandatory for both password and Google SSO sign-in."
        >
          <dl className="flex flex-col gap-2.5 font-sans text-sm">
            <div className="flex items-center justify-between border-b border-border-subtle pb-2">
              <dt className="text-text-secondary">Account</dt>
              <dd className="font-semibold text-pine">{data.email}</dd>
            </div>
            <div className="flex items-center justify-between border-b border-border-subtle pb-2">
              <dt className="text-text-secondary">TOTP Status</dt>
              <dd className="font-semibold text-pine">
                {data.twoFactorEnabled ? 'Enrolled & enforced' : 'Pending enrollment'}
              </dd>
            </div>
            <div className="flex items-center justify-between border-b border-border-subtle pb-2">
              <dt className="text-text-secondary">Unused Recovery Codes</dt>
              <dd className="font-semibold text-pine tabular-nums">{data.unusedRecoveryCodes}</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-text-secondary">Google OAuth SSO</dt>
              <dd className="font-medium text-text-secondary">
                {data.googleConfigured ? 'Configured' : 'Not yet configured'}
              </dd>
            </div>
          </dl>
          <div className="mt-4">
            <Button type="button" variant="secondary" onClick={() => setShowRegen(true)}>
              Regenerate recovery codes…
            </Button>
          </div>
          {newCodes ? (
            <div className="mt-4 rounded-sm border border-border-gold bg-alabaster p-4">
              <p className="font-sans text-xs font-semibold text-pine">
                New single-use recovery codes (shown once — previous codes invalidated):
              </p>
              <ul className="mt-2 grid grid-cols-2 gap-2 font-mono text-xs font-semibold text-pine">
                {newCodes.map((c) => (
                  <li key={c} className="rounded-sm bg-surface-white px-2 py-1 text-center">
                    {c}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </SectionCard>

        <SectionCard
          title="Session Enforcement Policy"
          description="Server-enforced session timing and authenticator lockout defaults."
        >
          <dl className="flex flex-col gap-2.5 font-sans text-sm">
            <div className="flex items-center justify-between border-b border-border-subtle pb-2">
              <dt className="text-text-secondary">Inactivity Lock</dt>
              <dd className="font-semibold text-pine">{data.policy.inactivityMinutes} minutes</dd>
            </div>
            <div className="flex items-center justify-between border-b border-border-subtle pb-2">
              <dt className="text-text-secondary">Absolute Session Expiry</dt>
              <dd className="font-semibold text-pine">{data.policy.absoluteExpiryHours} hours</dd>
            </div>
            <div className="flex items-center justify-between border-b border-border-subtle pb-2">
              <dt className="text-text-secondary">Routine Sensitive Re-Auth Window</dt>
              <dd className="font-semibold text-pine">
                {data.policy.routineFreshAuthMinutes} minutes
              </dd>
            </div>
            <div className="flex items-center justify-between border-b border-border-subtle pb-2">
              <dt className="text-text-secondary">Critical / Director / Policy Re-Auth</dt>
              <dd className="font-semibold text-pine">
                {data.policy.criticalFreshAuthMinutes} minutes
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-text-secondary">TOTP Lockout Threshold</dt>
              <dd className="font-semibold text-pine">
                {data.policy.totpMaxFailedAttempts} failed attempts (
                {data.policy.totpLockoutMinutes} min lockout)
              </dd>
            </div>
          </dl>
        </SectionCard>
      </div>

      <SectionCard
        title="Active Sessions"
        description="Session cookies are stored as SHA-256 hashes server-side."
        action={
          <Button
            type="button"
            variant="secondary"
            disabled={busy || data.sessions.length <= 1}
            onClick={() => void revokeOthers()}
          >
            Revoke other sessions
          </Button>
        }
      >
        <ResponsiveTable label="Active sessions">
          <table className="w-full min-w-[46rem] border-collapse text-left font-sans text-xs">
            <caption className="sr-only">Active user sessions</caption>
            <thead className="bg-tint text-pine">
              <tr>
                <th scope="col" className="px-3 py-2.5 font-semibold">
                  Session
                </th>
                <th scope="col" className="px-3 py-2.5 font-semibold">
                  Client / IP
                </th>
                <th scope="col" className="px-3 py-2.5 font-semibold">
                  Last Active (Local)
                </th>
                <th scope="col" className="px-3 py-2.5 font-semibold">
                  Expires (Local)
                </th>
                <th scope="col" className="px-3 py-2.5 font-semibold">
                  Action
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {data.sessions.map((s) => (
                <tr key={s.id} className="bg-surface-white">
                  <td className="px-3 py-2.5 font-mono text-[11px] text-pine">
                    {s.id.slice(0, 14)}… {s.isCurrent ? '(current)' : ''}
                  </td>
                  <td className="px-3 py-2.5 text-text-secondary">
                    {s.ipAddress ?? '—'} · {(s.userAgent ?? 'browser').slice(0, 36)}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap text-text-secondary tabular-nums">
                    <LocalTimestamp value={s.lastActiveAt} />
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap text-text-secondary tabular-nums">
                    <LocalTimestamp value={s.expiresAt} />
                  </td>
                  <td className="px-3 py-2.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        if (s.isCurrent) {
                          setCurrentSignOutId(s.id);
                        } else {
                          void revokeSession(s.id);
                        }
                      }}
                      className="font-semibold text-pine underline underline-offset-4 hover:text-sage"
                    >
                      {s.isCurrent ? 'Sign out' : 'Revoke'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ResponsiveTable>
      </SectionCard>

      <CriticalActionDialog
        open={showRegen}
        title="Regenerate MFA Recovery Codes"
        description="Invalidates all existing recovery codes and generates 10 fresh single-use codes."
        confirmLabel="Regenerate codes"
        requireReason={false}
        needsReauth={!data.isCriticalFresh}
        reauthWindowLabel={`${data.policy.criticalFreshAuthMinutes}-minute critical window`}
        onCancel={() => setShowRegen(false)}
        onConfirm={async ({ confirmationPhrase }) => {
          const res = await fetch('/api/admin/security', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'regenerate_recovery_codes', confirmationPhrase }),
          });
          const json = (await res.json()) as {
            ok?: boolean;
            data?: { recoveryCodes?: string[] };
            error?: { message?: string };
          };
          if (!res.ok || !json.ok || !json.data?.recoveryCodes) {
            throw new Error(json.error?.message ?? 'Unable to regenerate codes.');
          }
          setNewCodes(json.data.recoveryCodes);
          setShowRegen(false);
          setFeedback({ tone: 'success', text: 'Recovery codes regenerated securely.' });
          await refresh();
        }}
      />

      <SignOutDialog
        open={Boolean(currentSignOutId)}
        onCancel={() => setCurrentSignOutId(null)}
        onConfirm={async () => {
          if (currentSignOutId) {
            await revokeSession(currentSignOutId);
          }
        }}
      />
    </div>
  );
}
