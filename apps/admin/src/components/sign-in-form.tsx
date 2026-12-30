'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Button } from '@arovyannt/ui';
import { NoticeBanner } from './ui-helpers';

const GENERIC_AUTH_DENIED_MESSAGE =
  'Sign-in could not be completed. Access requires an active, invited, and authorized account.';
const GENERIC_OAUTH_PROVIDER_MESSAGE =
  'Sign-in could not be completed due to a provider or callback verification error. Please try again.';

const OAUTH_ERROR_MESSAGES: Record<string, string> = {
  // User cancelled or denied Google consent screen.
  access_denied: 'Google sign-in was cancelled. No session was created.',
  // Generic anti-enumeration response for unregistered, uninvited, unauthorized, suspended, or revoked accounts.
  signup_disabled: GENERIC_AUTH_DENIED_MESSAGE,
  oauth_not_authorized: GENERIC_AUTH_DENIED_MESSAGE,
  account_not_linked: GENERIC_AUTH_DENIED_MESSAGE,
  unable_to_link_account: GENERIC_AUTH_DENIED_MESSAGE,
  user_creation_failed: GENERIC_AUTH_DENIED_MESSAGE,
  email_not_found: GENERIC_AUTH_DENIED_MESSAGE,
  email_not_verified: GENERIC_AUTH_DENIED_MESSAGE,
  unable_to_create_session: GENERIC_AUTH_DENIED_MESSAGE,
  // Provider, state, or callback failures.
  state_mismatch: GENERIC_OAUTH_PROVIDER_MESSAGE,
  provider_mismatch: GENERIC_OAUTH_PROVIDER_MESSAGE,
  oauth_provider_not_found: GENERIC_OAUTH_PROVIDER_MESSAGE,
  payload_expired: GENERIC_OAUTH_PROVIDER_MESSAGE,
  no_code: GENERIC_OAUTH_PROVIDER_MESSAGE,
  invalid_code: GENERIC_OAUTH_PROVIDER_MESSAGE,
  internal_server_error: GENERIC_OAUTH_PROVIDER_MESSAGE,
  oauth_error: GENERIC_OAUTH_PROVIDER_MESSAGE,
};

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

export function SignInForm({ googleConfigured }: { googleConfigured: boolean }) {
  const router = useRouter();
  const params = useSearchParams();
  const oauthError = params.get('error');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [navStalledHref, setNavStalledHref] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(
    oauthError ? (OAUTH_ERROR_MESSAGES[oauthError] ?? GENERIC_OAUTH_PROVIDER_MESSAGE) : null,
  );

  const isAnyBusy = busy || googleBusy;
  const navTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (navTimerRef.current) {
        clearTimeout(navTimerRef.current);
      }
    };
  }, []);

  function scheduleGoogleRetryRecovery(message: string) {
    if (navTimerRef.current) {
      clearTimeout(navTimerRef.current);
    }
    navTimerRef.current = setTimeout(() => {
      navTimerRef.current = null;
      setGoogleBusy(false);
      setError(message);
    }, 10_000);
  }

  function schedulePostAuthStallNotice(nextStep: string) {
    if (navTimerRef.current) {
      clearTimeout(navTimerRef.current);
    }
    // Keep form locked after a 200 session-creation response so stalled client routing
    // can never trigger a duplicate POST /api/auth/signin or parallel OAuth flow.
    navTimerRef.current = setTimeout(() => {
      navTimerRef.current = null;
      setNavStalledHref(nextStep);
    }, 10_000);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isAnyBusy) return;
    setError(null);
    setNavStalledHref(null);
    setBusy(true);
    let navigating = false;
    try {
      const res = await fetch('/api/auth/signin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        data?: { nextStep?: string };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data?.nextStep) {
        setError(json.error?.message ?? 'Invalid email or password.');
        return;
      }
      navigating = true;
      schedulePostAuthStallNotice(json.data.nextStep);
      router.push(json.data.nextStep);
      router.refresh();
    } catch {
      setError('Unable to reach authentication service.');
    } finally {
      if (!navigating) {
        setBusy(false);
      }
    }
  }

  async function handleGoogleSignIn() {
    if (isAnyBusy) return;
    setError(null);
    setNavStalledHref(null);
    setGoogleBusy(true);
    try {
      const res = await fetch('/api/auth/sign-in/social', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: 'google',
          callbackURL: '/api/auth/oauth/complete',
          errorCallbackURL: '/sign-in',
        }),
      });
      const json = (await res.json()) as { url?: string };
      if (!res.ok || !json.url) {
        setError(
          'Google sign-in is currently unavailable. Try password sign-in or contact support.',
        );
        setGoogleBusy(false);
        return;
      }
      scheduleGoogleRetryRecovery(
        'Redirect to Google took longer than expected. Please try again.',
      );
      window.location.href = json.url;
    } catch {
      setError('Unable to initiate Google sign-in.');
      setGoogleBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      {error ? <NoticeBanner tone="error">{error}</NoticeBanner> : null}
      {navStalledHref ? (
        <NoticeBanner tone="info">
          Sign-in succeeded, but automatic navigation took longer than expected.{' '}
          <a
            href={navStalledHref}
            className="font-semibold underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
          >
            Continue to verification
          </a>
        </NoticeBanner>
      ) : null}

      <form onSubmit={handleSubmit} aria-busy={isAnyBusy} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="signin-email" className="font-sans text-sm font-medium text-pine">
            Authorized email
          </label>
          <input
            id="signin-email"
            name="email"
            type="email"
            autoComplete="username"
            required
            value={email}
            readOnly={isAnyBusy}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@arovyannt.in"
            className="w-full rounded-sm border border-border-subtle bg-alabaster px-3 py-2.5 font-sans text-sm text-pine placeholder:text-text-secondary/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="signin-password" className="font-sans text-sm font-medium text-pine">
              Password
            </label>
            <Link
              href="/reset-password"
              className="font-sans text-xs font-medium text-text-secondary underline-offset-4 hover:text-pine hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
            >
              Reset password
            </Link>
          </div>
          <input
            id="signin-password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            readOnly={isAnyBusy}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full rounded-sm border border-border-subtle bg-alabaster px-3 py-2.5 font-sans text-sm text-pine focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
          />
        </div>

        <Button
          type="submit"
          variant="primary"
          disabled={isAnyBusy}
          aria-busy={busy}
          className="w-full justify-center"
        >
          {busy ? 'Verifying…' : 'Continue to MFA verification'}
        </Button>
      </form>

      {googleConfigured ? (
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-3">
            <div className="h-px flex-1 bg-border-subtle" aria-hidden="true" />
            <span className="font-sans text-xs text-text-secondary">or</span>
            <div className="h-px flex-1 bg-border-subtle" aria-hidden="true" />
          </div>
          <button
            type="button"
            disabled={isAnyBusy}
            aria-busy={googleBusy}
            onClick={() => void handleGoogleSignIn()}
            className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-3 rounded-pill border border-border-subtle bg-surface-white px-5 py-2.5 font-sans text-sm font-semibold text-pine shadow-xs transition hover:bg-alabaster focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine disabled:cursor-not-allowed disabled:opacity-50"
          >
            <GoogleMark />
            <span>{googleBusy ? 'Redirecting to Google…' : 'Sign in with Google'}</span>
          </button>
          <p className="text-center font-sans text-[11px] text-text-secondary">
            Requires an active allowlisted account and application TOTP verification.
          </p>
        </div>
      ) : null}

      <p className="border-t border-border-subtle pt-4 text-center font-sans text-xs text-text-secondary">
        Invited to the console?{' '}
        <Link
          href="/accept-invite"
          className="font-semibold text-pine underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
        >
          Accept invitation
        </Link>
      </p>
    </div>
  );
}
