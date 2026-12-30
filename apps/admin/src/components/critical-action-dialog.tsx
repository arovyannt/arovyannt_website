'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { ShieldAlert, X } from 'lucide-react';
import { CRITICAL_CONFIRMATION_PHRASE } from '@arovyannt/contracts';
import { Button } from '@arovyannt/ui';

export interface CriticalActionPayload {
  confirmationPhrase: string;
  reason: string;
}

export interface CriticalActionDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  requireReason?: boolean;
  /** Prompt password + authenticator verification inside the dialog if session is not fresh. */
  needsReauth?: boolean;
  /** Optional label distinguishing critical (5m) vs routine (40m) re-authentication windows. */
  reauthWindowLabel?: string;
  busy?: boolean;
  errorMessage?: string | null;
  onConfirm: (payload: CriticalActionPayload) => Promise<void>;
  onCancel: () => void;
}

/**
 * Branded native `<dialog>` confirmation modal for critical governance, access, and policy actions.
 * Enforces typed `I CONFIRM` phrase, brief reason, and inline step-up re-authentication when stale.
 * Never uses browser-native `alert()`, `confirm()`, or `prompt()`.
 */
export function CriticalActionDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm critical action',
  requireReason = true,
  needsReauth = false,
  reauthWindowLabel,
  busy = false,
  errorMessage = null,
  onConfirm,
  onCancel,
}: CriticalActionDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();
  const phraseId = useId();
  const reasonId = useId();
  const passwordId = useId();
  const totpId = useId();

  const [phrase, setPhrase] = useState('');
  const [reason, setReason] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setPhrase('');
      setReason('');
      setPassword('');
      setTotpCode('');
      setLocalError(null);
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const handleCancel = (e: Event) => {
      e.preventDefault();
      if (!submitting && !busy) onCancel();
    };
    dialog.addEventListener('cancel', handleCancel);
    return () => dialog.removeEventListener('cancel', handleCancel);
  }, [busy, onCancel, submitting]);

  const isPhraseValid = phrase.trim() === CRITICAL_CONFIRMATION_PHRASE;
  const isReasonValid = !requireReason || reason.trim().length >= 5;
  const isPending = busy || submitting;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLocalError(null);
    if (!isPhraseValid) {
      setLocalError(`Type "${CRITICAL_CONFIRMATION_PHRASE}" exactly to proceed.`);
      return;
    }
    if (!isReasonValid) {
      setLocalError('Provide a brief reason (minimum 5 characters).');
      return;
    }

    setSubmitting(true);
    try {
      if (needsReauth) {
        if (!password || !/^\d{6}$/.test(totpCode.trim())) {
          setLocalError('Enter your password and 6-digit authenticator code to verify identity.');
          setSubmitting(false);
          return;
        }
        const reauthRes = await fetch('/api/auth/reauth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password, totpCode: totpCode.trim() }),
        });
        const reauthJson = (await reauthRes.json()) as {
          ok?: boolean;
          error?: { message?: string };
        };
        if (!reauthRes.ok || !reauthJson.ok) {
          setLocalError(reauthJson.error?.message ?? 'Re-authentication failed.');
          setSubmitting(false);
          return;
        }
      }

      await onConfirm({ confirmationPhrase: phrase.trim(), reason: reason.trim() });
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to complete action.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={descId}
      className="ar-dialog m-auto w-[min(94vw,34rem)] rounded-lg border border-border-gold bg-surface-white p-0 text-pine shadow-2xl"
    >
      <div className="flex items-start justify-between gap-4 border-b border-border-subtle bg-pine px-6 py-4 text-alabaster">
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 size-5 shrink-0 text-gold" aria-hidden="true" />
          <div>
            <h2 id={titleId} className="font-sans text-lg font-semibold text-alabaster">
              {title}
            </h2>
            <p id={descId} className="mt-1 font-sans text-xs leading-relaxed text-alabaster/90">
              {description}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onCancel}
          disabled={isPending}
          aria-label="Close confirmation dialog"
          className="rounded-sm p-1 text-alabaster transition hover:bg-pine-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-4 p-6">
        {requireReason ? (
          <div className="flex flex-col gap-1.5">
            <label htmlFor={reasonId} className="font-sans text-sm font-medium text-pine">
              Audit reason
            </label>
            <textarea
              id={reasonId}
              name="reason"
              rows={2}
              required
              minLength={5}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Briefly explain why this change is authorized..."
              className="w-full rounded-sm border border-border-subtle bg-alabaster px-3 py-2 font-sans text-sm text-pine placeholder:text-text-secondary/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
            />
          </div>
        ) : null}

        {needsReauth ? (
          <div className="grid gap-3 rounded-sm border border-border-gold bg-alabaster p-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <p className="font-sans text-xs font-semibold uppercase tracking-wide text-pine">
                {reauthWindowLabel
                  ? `Fresh re-authentication required (${reauthWindowLabel})`
                  : 'Fresh re-authentication required'}
              </p>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={passwordId} className="font-sans text-xs font-medium text-pine">
                Current password
              </label>
              <input
                id={passwordId}
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="rounded-sm border border-border-subtle bg-surface-white px-3 py-2 font-sans text-sm text-pine focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={totpId} className="font-sans text-xs font-medium text-pine">
                6-digit TOTP code
              </label>
              <input
                id={totpId}
                type="text"
                inputMode="numeric"
                pattern="\d{6}"
                maxLength={6}
                autoComplete="one-time-code"
                required
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                className="rounded-sm border border-border-subtle bg-surface-white px-3 py-2 font-sans text-sm tracking-widest text-pine tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
              />
            </div>
          </div>
        ) : null}

        <div className="flex flex-col gap-1.5">
          <label htmlFor={phraseId} className="font-sans text-sm font-medium text-pine">
            Type <span className="font-bold">{CRITICAL_CONFIRMATION_PHRASE}</span> to confirm
          </label>
          <input
            id={phraseId}
            type="text"
            autoComplete="off"
            required
            value={phrase}
            onChange={(e) => setPhrase(e.target.value)}
            placeholder={CRITICAL_CONFIRMATION_PHRASE}
            className="w-full rounded-sm border border-border-subtle bg-alabaster px-3 py-2 font-sans text-sm font-medium text-pine placeholder:text-text-secondary/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
          />
        </div>

        {localError || errorMessage ? (
          <p
            role="alert"
            className="rounded-sm border border-pine bg-tint px-3 py-2 font-sans text-sm font-medium text-pine"
          >
            {localError || errorMessage}
          </p>
        ) : null}

        <div className="mt-2 flex flex-wrap justify-end gap-3 border-t border-border-subtle pt-4">
          <Button type="button" variant="secondary" disabled={isPending} onClick={onCancel}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={isPending || !isPhraseValid || !isReasonValid}
          >
            {isPending ? 'Applying…' : confirmLabel}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
