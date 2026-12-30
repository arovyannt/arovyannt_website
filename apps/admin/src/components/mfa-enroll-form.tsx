'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@arovyannt/ui';
import { NoticeBanner } from './ui-helpers';

export interface MfaEnrollFormProps {
  /** Server-derived email from the authenticated enrollment session (never client-supplied). */
  email: string;
}

export function MfaEnrollForm({ email }: MfaEnrollFormProps) {
  const router = useRouter();
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [secretBase32, setSecretBase32] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [savedConfirmed, setSavedConfirmed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [navigating, setNavigating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const navTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (navTimerRef.current) {
        clearTimeout(navTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/mfa/enroll')
      .then(async (res) => {
        const json = (await res.json()) as {
          ok?: boolean;
          data?: { qrDataUrl: string; secretBase32: string };
          error?: { message?: string };
        };
        if (!active) return;
        if (!res.ok || !json.ok || !json.data) {
          setError(json.error?.message ?? 'Please sign in before enrolling MFA.');
          return;
        }
        setQrDataUrl(json.data.qrDataUrl);
        setSecretBase32(json.data.secretBase32);
      })
      .catch(() => {
        if (active) setError('Unable to generate authenticator setup.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      const res = await fetch('/api/auth/mfa/enroll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: code.trim() }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        data?: { recoveryCodes?: string[] };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data?.recoveryCodes) {
        setError(json.error?.message ?? 'Invalid authenticator code.');
        return;
      }
      setRecoveryCodes(json.data.recoveryCodes);
    } catch {
      setError('Unable to reach verification service.');
    } finally {
      setBusy(false);
    }
  }

  function handleContinue() {
    if (!savedConfirmed || navigating) return;
    setNavigating(true);
    if (navTimerRef.current) {
      clearTimeout(navTimerRef.current);
    }
    navTimerRef.current = setTimeout(() => {
      navTimerRef.current = null;
      setNavigating(false);
    }, 10_000);
    router.push('/');
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <label
          htmlFor="mfa-enrolling-account"
          className="font-sans text-xs font-semibold text-pine"
        >
          Verifying account
        </label>
        <input
          id="mfa-enrolling-account"
          type="text"
          readOnly
          value={email}
          className="w-full rounded-sm border border-border-subtle bg-tint px-3 py-2 font-sans text-sm font-medium text-pine"
        />
      </div>

      {loading ? (
        <p className="font-sans text-sm text-text-secondary">Generating encrypted MFA setup…</p>
      ) : recoveryCodes ? (
        <div className="flex flex-col gap-4">
          <NoticeBanner tone="info">
            These 10 recovery codes can each be used once if you lose access to your authenticator.
            Save them now — they will not be shown again.
          </NoticeBanner>
          <ul
            aria-label="Single-use recovery codes"
            className="grid grid-cols-2 gap-2 rounded-sm border border-border-subtle bg-alabaster p-4 font-mono text-xs font-semibold text-pine"
          >
            {recoveryCodes.map((rc) => (
              <li key={rc} className="rounded-sm bg-surface-white px-2.5 py-1.5 text-center">
                {rc}
              </li>
            ))}
          </ul>
          <label className="flex items-start gap-2.5 font-sans text-xs text-pine">
            <input
              type="checkbox"
              checked={savedConfirmed}
              disabled={navigating}
              onChange={(e) => setSavedConfirmed(e.target.checked)}
              className="mt-0.5 size-4 accent-pine"
            />
            <span>I have stored these recovery codes in a secure password manager.</span>
          </label>
          <Button
            type="button"
            variant="primary"
            disabled={!savedConfirmed || navigating}
            aria-busy={navigating}
            onClick={handleContinue}
            className="w-full justify-center"
          >
            {navigating ? 'Opening console…' : 'Continue to Admin Console'}
          </Button>
        </div>
      ) : (
        <form onSubmit={handleVerify} aria-busy={busy} className="flex flex-col gap-4">
          {error ? <NoticeBanner tone="error">{error}</NoticeBanner> : null}

          {qrDataUrl ? (
            <div className="flex flex-col items-center gap-3 rounded-sm border border-border-subtle bg-alabaster p-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={qrDataUrl}
                alt="QR code for authenticator app setup"
                width={200}
                height={200}
                className="rounded-sm bg-surface-white p-2"
              />
              {secretBase32 ? (
                <div className="w-full text-center">
                  <p className="font-sans text-[11px] font-medium uppercase tracking-wide text-text-secondary">
                    Manual setup key
                  </p>
                  <p className="mt-1 break-all rounded-sm bg-surface-white px-2 py-1 font-mono text-xs font-semibold text-pine select-all">
                    {secretBase32}
                  </p>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="flex flex-col gap-1.5">
            <label htmlFor="mfa-enroll-code" className="font-sans text-sm font-medium text-pine">
              6-digit verification code
            </label>
            <input
              id="mfa-enroll-code"
              type="text"
              inputMode="numeric"
              pattern="\d{6}"
              maxLength={6}
              autoComplete="one-time-code"
              required
              readOnly={busy}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="000000"
              className="w-full rounded-sm border border-border-subtle bg-alabaster px-3 py-2.5 text-center font-sans text-lg font-semibold tracking-[0.3em] text-pine tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
            />
          </div>

          <Button
            type="submit"
            variant="primary"
            disabled={busy || !qrDataUrl}
            aria-busy={busy}
            className="w-full justify-center"
          >
            {busy ? 'Verifying…' : 'Verify & activate MFA'}
          </Button>
        </form>
      )}
    </div>
  );
}
