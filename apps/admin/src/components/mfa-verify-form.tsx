'use client';

import { useEffect, useRef, useState } from 'react';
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
  const [navStalledHref, setNavStalledHref] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const navTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (navTimerRef.current) {
        clearTimeout(navTimerRef.current);
      }
    };
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setNavStalledHref(null);
    setBusy(true);
    let navigating = false;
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
      const nextStep = json.data?.nextStep ?? '/';
      navigating = true;
      if (navTimerRef.current) {
        clearTimeout(navTimerRef.current);
      }
      // Keep verification controls permanently locked after 200 success so stalled client routing
      // cannot resubmit a consumed single-use TOTP step or recovery code (replay/lockout risk).
      navTimerRef.current = setTimeout(() => {
        navTimerRef.current = null;
        setNavStalledHref(nextStep);
      }, 10_000);
      router.push(nextStep);
      router.refresh();
    } catch {
      setError('Unable to reach verification service.');
    } finally {
      if (!navigating) {
        setBusy(false);
      }
    }
  }

  async function performSignOut() {
    if (busy) return;
    setBusy(true);
    setNavStalledHref(null);
    try {
      await fetch('/api/auth/signout', { method: 'POST' });
    } finally {
      setSignOutOpen(false);
      if (navTimerRef.current) {
        clearTimeout(navTimerRef.current);
      }
      // Keep controls locked after sign-out; surface a safe navigation link if routing stalls.
      navTimerRef.current = setTimeout(() => {
        navTimerRef.current = null;
        setNavStalledHref('/sign-in');
      }, 10_000);
      router.push('/sign-in');
      router.refresh();
    }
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
          disabled={busy}
          aria-selected={mode === 'totp'}
          onClick={() => {
            setMode('totp');
            setCode('');
            setError(null);
          }}
          className={`rounded-sm px-3 py-1.5 font-sans text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${
            mode === 'totp' ? 'bg-surface-white text-pine shadow-xs' : 'text-text-secondary'
          }`}
        >
          Authenticator app
        </button>
        <button
          type="button"
          role="tab"
          disabled={busy}
          aria-selected={mode === 'recovery'}
          onClick={() => {
            setMode('recovery');
            setCode('');
            setError(null);
          }}
          className={`rounded-sm px-3 py-1.5 font-sans text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${
            mode === 'recovery' ? 'bg-surface-white text-pine shadow-xs' : 'text-text-secondary'
          }`}
        >
          Recovery code
        </button>
      </div>

      {error ? <NoticeBanner tone="error">{error}</NoticeBanner> : null}
      {navStalledHref ? (
        <NoticeBanner tone="info">
          Action completed, but automatic navigation took longer than expected.{' '}
          <a
            href={navStalledHref}
            className="font-semibold underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
          >
            Continue
          </a>
        </NoticeBanner>
      ) : null}

      <form onSubmit={handleSubmit} aria-busy={busy} className="flex flex-col gap-4">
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
            readOnly={busy}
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

        <Button
          type="submit"
          variant="primary"
          disabled={busy}
          aria-busy={busy}
          className="w-full justify-center"
        >
          {busy ? 'Verifying…' : 'Verify & unlock console'}
        </Button>
      </form>

      <button
        type="button"
        disabled={busy}
        onClick={() => setSignOutOpen(true)}
        className="font-sans text-xs font-medium text-text-secondary underline-offset-4 hover:text-pine hover:underline disabled:cursor-not-allowed disabled:opacity-50"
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
