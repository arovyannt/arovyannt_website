'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Button } from '@arovyannt/ui';
import { AdminAuthFrame } from '../../components/admin-auth-frame';
import { NoticeBanner } from '../../components/ui-helpers';

function ResetPasswordInner() {
  const params = useSearchParams();
  const initialToken = params.get('token') ?? '';

  const [mode, setMode] = useState<'request' | 'complete'>(initialToken ? 'complete' : 'request');
  const [email, setEmail] = useState('');
  const [token, setToken] = useState(initialToken);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  async function handleRequest(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    setBusy(true);
    try {
      const res = await fetch('/api/auth/password-reset/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      if (res.ok) {
        setMessage({
          tone: 'success',
          text: 'If the address belongs to an active authorized account, a 30-minute single-use reset link has been queued.',
        });
      } else {
        setMessage({ tone: 'error', text: 'Unable to process reset request right now.' });
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleComplete(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    setBusy(true);
    try {
      const res = await fetch('/api/auth/password-reset/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: token.trim(), password }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: { message?: string } };
      if (!res.ok || !json.ok) {
        setMessage({
          tone: 'error',
          text: json.error?.message ?? 'Invalid or expired reset token.',
        });
        return;
      }
      setMessage({
        tone: 'success',
        text: 'Password updated and existing sessions revoked. You may now sign in.',
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-1 rounded-sm bg-tint p-1" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'request'}
          onClick={() => {
            setMode('request');
            setMessage(null);
          }}
          className={`rounded-sm px-3 py-1.5 font-sans text-xs font-semibold transition ${
            mode === 'request' ? 'bg-surface-white text-pine shadow-xs' : 'text-text-secondary'
          }`}
        >
          Request token
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'complete'}
          onClick={() => {
            setMode('complete');
            setMessage(null);
          }}
          className={`rounded-sm px-3 py-1.5 font-sans text-xs font-semibold transition ${
            mode === 'complete' ? 'bg-surface-white text-pine shadow-xs' : 'text-text-secondary'
          }`}
        >
          Set new password
        </button>
      </div>

      {message ? <NoticeBanner tone={message.tone}>{message.text}</NoticeBanner> : null}

      {mode === 'request' ? (
        <form onSubmit={handleRequest} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="reset-email" className="font-sans text-sm font-medium text-pine">
              Authorized email
            </label>
            <input
              id="reset-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-sm border border-border-subtle bg-alabaster px-3 py-2.5 font-sans text-sm text-pine focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
            />
          </div>
          <Button type="submit" variant="primary" disabled={busy} className="w-full justify-center">
            {busy ? 'Submitting…' : 'Send reset instructions'}
          </Button>
        </form>
      ) : (
        <form onSubmit={handleComplete} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="reset-token" className="font-sans text-sm font-medium text-pine">
              Single-use reset token
            </label>
            <input
              id="reset-token"
              type="text"
              required
              minLength={20}
              value={token}
              onChange={(e) => setToken(e.target.value)}
              className="w-full rounded-sm border border-border-subtle bg-alabaster px-3 py-2.5 font-sans text-sm text-pine focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="reset-password" className="font-sans text-sm font-medium text-pine">
              New password
            </label>
            <input
              id="reset-password"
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
            {busy ? 'Updating…' : 'Reset password'}
          </Button>
        </form>
      )}

      <p className="text-center font-sans text-xs text-text-secondary">
        <Link href="/sign-in" className="font-semibold text-pine underline underline-offset-4">
          Return to sign in
        </Link>
      </p>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <AdminAuthFrame
      title="Password reset"
      subtitle="Completing a password reset consumes the single-use token and revokes all active sessions."
    >
      <Suspense fallback={<p className="font-sans text-sm text-text-secondary">Loading…</p>}>
        <ResetPasswordInner />
      </Suspense>
    </AdminAuthFrame>
  );
}
