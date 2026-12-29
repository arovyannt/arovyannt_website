'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@arovyannt/ui';
import { SignOutDialog } from './sign-out-dialog';
import { NoticeBanner } from './ui-helpers';

export interface MfaVerifyFormProps {
  /** Server-derived email from the authenticated MFA challenge session (never client-supplied). */
  email: string;
}

export function MfaVerifyForm({ email }: MfaVerifyFormProps) {
  const router = useRouter();
  const [mode, setMode] = useState<'totp' | 'recovery'>('totp');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [signOutOpen, setSignOutOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch('/api/auth/mfa/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: code.trim(), mode }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        data?: { nextStep?: string };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok) {
        setError(json.error?.message ?? 'Verification failed.');
        return;
      }
      router.push(json.data?.nextStep ?? '/');
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function performSignOut() {
    await fetch('/api/auth/signout', { method: 'POST' });
    setSignOutOpen(false);
    router.push('/sign-in');
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <label
          htmlFor="mfa-verifying-account"
          className="font-sans text-xs font-semibold text-pine"
        >
          Verifying account
        </label>
        <input
          id="mfa-verifying-account"
          type="text"
          readOnly
          value={email}
          className="w-full rounded-sm border border-border-subtle bg-tint px-3 py-2 font-sans text-sm font-medium text-pine"
        />
      </div>

      <div className="grid grid-cols-2 gap-1 rounded-sm bg-tint p-1" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'totp'}
          onClick={() => {
            setMode('totp');
            setCode('');
            setError(null);
          }}
          className={`rounded-sm px-3 py-1.5 font-sans text-xs font-semibold transition ${
            mode === 'totp' ? 'bg-surface-white text-pine shadow-xs' : 'text-text-secondary'
          }`}
        >
          Authenticator app
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'recovery'}
          onClick={() => {
            setMode('recovery');
            setCode('');
            setError(null);
          }}
          className={`rounded-sm px-3 py-1.5 font-sans text-xs font-semibold transition ${
            mode === 'recovery' ? 'bg-surface-white text-pine shadow-xs' : 'text-text-secondary'
          }`}
        >
          Recovery code
        </button>
      </div>

      {error ? <NoticeBanner tone="error">{error}</NoticeBanner> : null}

      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="mfa-verify-code" className="font-sans text-sm font-medium text-pine">
            {mode === 'totp' ? '6-digit TOTP code' : 'Single-use recovery code'}
          </label>
          <input
            id="mfa-verify-code"
            type="text"
            inputMode={mode === 'totp' ? 'numeric' : 'text'}
            autoComplete="one-time-code"
            required
            value={code}
            onChange={(e) =>
              setCode(
                mode === 'totp'
                  ? e.target.value.replace(/\D/g, '').slice(0, 6)
                  : e.target.value.toUpperCase().slice(0, 12),
              )
            }
            placeholder={mode === 'totp' ? '000000' : 'XXXX-XXXX'}
            className="w-full rounded-sm border border-border-subtle bg-alabaster px-3 py-2.5 text-center font-sans text-lg font-semibold tracking-[0.2em] text-pine tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
          />
        </div>

        <Button type="submit" variant="primary" disabled={busy} className="w-full justify-center">
          {busy ? 'Verifying…' : 'Verify & unlock console'}
        </Button>
      </form>

      <button
        type="button"
        onClick={() => setSignOutOpen(true)}
        className="font-sans text-xs font-medium text-text-secondary underline-offset-4 hover:text-pine hover:underline"
      >
        Sign out and switch account
      </button>

      <SignOutDialog
        open={signOutOpen}
        onCancel={() => setSignOutOpen(false)}
        onConfirm={performSignOut}
      />
    </div>
  );
}
