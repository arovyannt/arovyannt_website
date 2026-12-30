'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { LogOut, X } from 'lucide-react';
import { Button } from '@arovyannt/ui';

export interface SignOutDialogProps {
  open: boolean;
  onConfirm: () => Promise<void>;
  onCancel: () => void;
}

/**
 * Accessible branded native `<dialog>` confirmation modal for explicit user-initiated sign-out.
 * No password, TOTP, or typed phrase required for ordinary sign-out.
 * Automatic expiry redirects bypass this dialog.
 */
export function SignOutDialog({ open, onConfirm, onCancel }: SignOutDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setSubmitting(false);
      dialog.showModal();
      const cancelBtn = dialog.querySelector<HTMLButtonElement>('[data-signout-cancel="true"]');
      cancelBtn?.focus();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const handleCancel = (e: Event) => {
      e.preventDefault();
      if (!submitting) onCancel();
    };
    dialog.addEventListener('cancel', handleCancel);
    return () => dialog.removeEventListener('cancel', handleCancel);
  }, [onCancel, submitting]);

  async function handleConfirm() {
    if (submitting) return;
    setSubmitting(true);
    try {
      await onConfirm();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={descId}
      className="ar-dialog m-auto w-[min(92vw,26rem)] rounded-lg border border-border-gold bg-surface-white p-0 text-pine shadow-2xl"
    >
      <div className="flex items-start justify-between gap-4 border-b border-border-subtle bg-pine px-6 py-4 text-alabaster">
        <div className="flex items-center gap-3">
          <LogOut className="size-5 shrink-0 text-gold" aria-hidden="true" />
          <h2 id={titleId} className="font-sans text-lg font-semibold text-alabaster">
            Sign out?
          </h2>
        </div>
        <button
          type="button"
          onClick={onCancel}
          disabled={submitting}
          aria-label="Close sign out dialog"
          className="rounded-sm p-1 text-alabaster transition hover:bg-pine-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold disabled:opacity-60"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>

      <div className="flex flex-col gap-3 p-6">
        <p id={descId} className="font-sans text-sm font-medium text-pine">
          Are you sure you want to sign out of the AROVYANNT Admin Console?
        </p>
        <p className="font-sans text-xs leading-relaxed text-text-secondary">
          You will need to authenticate again to access the console.
        </p>

        <div className="mt-3 flex flex-wrap justify-end gap-3 border-t border-border-subtle pt-4">
          <Button
            type="button"
            variant="secondary"
            data-signout-cancel="true"
            disabled={submitting}
            onClick={onCancel}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            disabled={submitting}
            onClick={() => void handleConfirm()}
          >
            {submitting ? 'Signing out…' : 'Sign out'}
          </Button>
        </div>
      </div>
    </dialog>
  );
}
