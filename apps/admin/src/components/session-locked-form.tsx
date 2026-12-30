'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Lock } from 'lucide-react';
import { Button } from '@arovyannt/ui';
import { SignOutDialog } from './sign-out-dialog';
import { NoticeBanner } from './ui-helpers';

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

const REAUTH_ERROR_MESSAGES: Record<string, string> = {
  identity_mismatch:
    'Re-authentication must match the locked account above. Account switching is blocked.',
  access_denied: 'Google verification was cancelled. Your session remains locked.',
  state_mismatch: 'Verification session expired or could not be validated. Please try again.',
  unable_to_create_session:
    'Re-authentication could not be completed. Access requires an active, authorized account.',
  oauth_error: 'Google verification could not be completed. Your session remains locked.',
};
export interface SessionLockedFormProps {
  email: string;
  hasPassword: boolean;
  hasGoogle: boolean;
  googleConfigured: boolean;
}

export function SessionLockedForm({
  email,
  hasPassword,
  hasGoogle,
  googleConfigured,
}: SessionLockedFormProps) {
  const router = useRouter();
  const params = useSearchParams();
  const urlError = params.get('error');

  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [signOutOpen, setSignOutOpen] = useState(false);
  const [navStalledHref, setNavStalledHref] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(
    urlError ? (REAUTH_ERROR_MESSAGES[urlError] ?? REAUTH_ERROR_MESSAGES.oauth_error!) : null,
  );

  const isAnyBusy = busy || googleBusy;
  const canUseGoogleReauth = hasGoogle && googleConfigured;
  const navTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (navTimerRef.current) {
        clearTimeout(navTimerRef.current);
      }
    };
  }, []);

  function schedulePostActionStallNotice(targetHref: string) {
    if (navTimerRef.current) {
      clearTimeout(navTimerRef.current);
    }
    // Keep controls permanently locked after a confirmed unlock or sign-out so stalled client
    // routing cannot resubmit a consumed single-use TOTP code or repeat the mutation.
    navTimerRef.current = setTimeout(() => {
      navTimerRef.current = null;
      setNavStalledHref(targetHref);
    }, 10_000);
  }

  async function handleUnlock(e: React.FormEvent) {
    e.preventDefault();
    if (isAnyBusy) return;
    setError(null);
    setNavStalledHref(null);
    setBusy(true);
    let navigating = false;
    try {
      const res = await fetch('/api/auth/reauth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password, totpCode: totpCode.trim() }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: { message?: string } };
      if (!res.ok || !json.ok) {
        setError(json.error?.message ?? 'Re-authentication failed.');
        return;
      }
      navigating = true;
      schedulePostActionStallNotice('/');
      router.push('/');
      router.refresh();
    } catch {
      setError('Unable to reach authentication service.');
    } finally {
      if (!navigating) {
        setBusy(false);
      }
    }
  }

  async function handleGoogleReauth() {
    if (isAnyBusy) return;
    setError(null);
    setNavStalledHref(null);
    setGoogleBusy(true);
    try {
      const prep = await fetch('/api/auth/reauth/google', { method: 'POST' });
      const prepJson = (await prep.json()) as { ok?: boolean; error?: { message?: string } };
      if (!prep.ok || !prepJson.ok) {
        setError(prepJson.error?.message ?? 'Unable to prepare Google re-authentication.');
        setGoogleBusy(false);
        return;
      }
      const res = await fetch('/api/auth/sign-in/social', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: 'google',
          callbackURL: '/api/auth/oauth/complete?intent=reauth',
          errorCallbackURL: '/session-locked',
        }),
      });
      const json = (await res.json()) as { url?: string };
      if (!res.ok || !json.url) {
        setError('Unable to start Google re-authentication.');
        setGoogleBusy(false);
        return;
      }
      if (navTimerRef.current) {
        clearTimeout(navTimerRef.current);
      }
      navTimerRef.current = setTimeout(() => {
        navTimerRef.current = null;
        setGoogleBusy(false);
        setError('Redirect to Google took longer than expected. Please try again.');
      }, 10_000);
      window.location.href = json.url;
    } catch {
      setError('Unable to reach authentication service.');
      setGoogleBusy(false);
    }
  }

  async function performSignOut() {
    if (isAnyBusy) return;
    setBusy(true);
    setNavStalledHref(null);
    try {
      await fetch('/api/auth/signout', { method: 'POST' });
    } finally {
      setSignOutOpen(false);
      schedulePostActionStallNotice('/sign-in');
      router.push('/sign-in');
      router.refresh();
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2 rounded-sm border border-border-gold bg-alabaster px-3 py-2 font-sans text-xs font-medium text-pine">
        <Lock className="size-4 shrink-0 text-sage" aria-hidden="true" />
        <span>
          Protected admin routes stay blocked until server-side re-authentication succeeds.
        </span>
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor="locked-account-email" className="font-sans text-xs font-semibold text-pine">
          Locked account
        </label>
        <input
          id="locked-account-email"
          type="text"
          readOnly
          value={email}
          className="w-full rounded-sm border border-border-subtle bg-tint px-3 py-2 font-sans text-sm font-medium text-pine"
        />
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

      {hasPassword ? (
        <form onSubmit={handleUnlock} aria-busy={isAnyBusy} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="unlock-password" className="font-sans text-sm font-medium text-pine">
              Password
            </label>
            <input
              id="unlock-password"
              type="password"
              autoComplete="current-password"
              required
              readOnly={isAnyBusy}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-sm border border-border-subtle bg-alabaster px-3 py-2.5 font-sans text-sm text-pine focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="unlock-totp" className="font-sans text-sm font-medium text-pine">
              6-digit authenticator code
            </label>
            <input
              id="unlock-totp"
              type="text"
              inputMode="numeric"
              pattern="\d{6}"
              maxLength={6}
              autoComplete="one-time-code"
              required
              readOnly={isAnyBusy}
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              className="w-full rounded-sm border border-border-subtle bg-alabaster px-3 py-2.5 font-sans text-sm tracking-[0.25em] text-pine tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
            />
          </div>

          <Button
            type="submit"
            variant="primary"
            disabled={isAnyBusy}
            aria-busy={busy}
            className="w-full justify-center"
          >
            {busy ? 'Verifying…' : 'Unlock session'}
          </Button>
        </form>
      ) : null}

      {canUseGoogleReauth ? (
        <div className="flex flex-col gap-2">
          {hasPassword ? (
            <div className="flex items-center gap-3">
              <div className="h-px flex-1 bg-border-subtle" aria-hidden="true" />
              <span className="font-sans text-xs text-text-secondary">or</span>
              <div className="h-px flex-1 bg-border-subtle" aria-hidden="true" />
            </div>
          ) : null}
          <button
            type="button"
            disabled={isAnyBusy}
            aria-busy={googleBusy}
            onClick={() => void handleGoogleReauth()}
            className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-3 rounded-pill border border-border-subtle bg-surface-white px-5 py-2.5 font-sans text-sm font-semibold text-pine shadow-xs transition hover:bg-alabaster focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine disabled:cursor-not-allowed disabled:opacity-50"
          >
            <GoogleMark />
            <span>{googleBusy ? 'Redirecting to Google…' : 'Verify with Google'}</span>
          </button>
          <p className="text-center font-sans text-[11px] text-text-secondary">
            Must match the locked account above. Mandatory TOTP verification follows.
          </p>
        </div>
      ) : null}

      <button
        type="button"
        disabled={isAnyBusy}
        onClick={() => setSignOutOpen(true)}
        className="font-sans text-xs font-medium text-text-secondary underline-offset-4 hover:text-pine hover:underline disabled:cursor-not-allowed disabled:opacity-50"
      >
        Sign out completely
      </button>

      <SignOutDialog
        open={signOutOpen}
        onCancel={() => setSignOutOpen(false)}
        onConfirm={performSignOut}
      />
    </div>
  );
}
