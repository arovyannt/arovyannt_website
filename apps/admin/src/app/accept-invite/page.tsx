'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Button } from '@arovyannt/ui';
import { AdminAuthFrame } from '../../components/admin-auth-frame';
import { NoticeBanner } from '../../components/ui-helpers';

function AcceptInviteForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [token, setToken] = useState(params.get('token') ?? '');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch('/api/auth/invite/accept', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: token.trim(), name, password }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        data?: { nextStep?: string };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok) {
        setError(json.error?.message ?? 'Unable to accept invitation.');
        return;
      }
      router.push(json.data?.nextStep ?? '/mfa/enroll');
      router.refresh();
    } catch {
      setError('Unable to reach authentication service.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      {error ? <NoticeBanner tone="error">{error}</NoticeBanner> : null}

      <div className="flex flex-col gap-1.5">
        <label htmlFor="inv-token" className="font-sans text-sm font-medium text-pine">
          Invitation token
        </label>
        <input
          id="inv-token"
          type="text"
          required
          minLength={20}
          value={token}
          onChange={(e) => setToken(e.target.value)}
          className="w-full rounded-sm border border-border-subtle bg-alabaster px-3 py-2.5 font-sans text-sm text-pine focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="inv-name" className="font-sans text-sm font-medium text-pine">
          Full name
        </label>
        <input
          id="inv-name"
          type="text"
          required
          minLength={2}
          autoComplete="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="w-full rounded-sm border border-border-subtle bg-alabaster px-3 py-2.5 font-sans text-sm text-pine focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="inv-password" className="font-sans text-sm font-medium text-pine">
          Create password
        </label>
        <input
          id="inv-password"
          type="password"
          required
          minLength={12}
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="w-full rounded-sm border border-border-subtle bg-alabaster px-3 py-2.5 font-sans text-sm text-pine focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
        />
        <p className="font-sans text-xs text-text-secondary">
          Minimum 12 characters with uppercase, lowercase, and numeric characters.
        </p>
      </div>

      <Button type="submit" variant="primary" disabled={busy} className="w-full justify-center">
        {busy ? 'Activating account…' : 'Activate & enroll MFA'}
      </Button>

      <p className="text-center font-sans text-xs text-text-secondary">
        <Link href="/sign-in" className="font-semibold text-pine underline underline-offset-4">
          Back to sign in
        </Link>
      </p>
    </form>
  );
}

export default function AcceptInvitePage() {
  return (
    <AdminAuthFrame
      title="Accept invitation"
      subtitle="Redeem your expiring single-use invitation. You will enroll TOTP MFA immediately after activation."
    >
      <Suspense fallback={<p className="font-sans text-sm text-text-secondary">Loading…</p>}>
        <AcceptInviteForm />
      </Suspense>
    </AdminAuthFrame>
  );
}
