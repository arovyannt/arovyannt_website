'use client';

import { useEffect, useId, useRef } from 'react';
import { Button } from './button';

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Light-dismiss on backdrop click when supported (`closedby="any"` + pointer fallback). */
  allowLightDismiss?: boolean;
  /** Places initial focus on the safe cancel button for high-impact actions. */
  defaultFocus?: 'cancel' | 'confirm';
  onConfirm: () => void;
  onCancel: () => void;
}

function isPointerOutsideDialog(event: PointerEvent, dialog: HTMLDialogElement): boolean {
  const rect = dialog.getBoundingClientRect();
  return (
    event.clientX < rect.left ||
    event.clientX > rect.right ||
    event.clientY < rect.top ||
    event.clientY > rect.bottom
  );
}

/**
 * Branded modal confirmation dialog built on the native `<dialog>` element.
 * Replaces default browser `alert()` / `confirm()` / `prompt()` across AROVYANNT.
 * Does NOT add redundant `role="dialog"`, `aria-modal`, or root body scroll locks.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  allowLightDismiss = true,
  defaultFocus = 'cancel',
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pressedOutsideRef = useRef(false);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.returnValue = '';
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      const result = dialog.returnValue;
      dialog.returnValue = '';
      if (result === 'confirm') {
        onConfirm();
      } else {
        onCancel();
      }
    };

    dialog.addEventListener('close', handleClose);
    return () => {
      dialog.removeEventListener('close', handleClose);
    };
  }, [onConfirm, onCancel]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !allowLightDismiss) return;
    if ('closedBy' in HTMLDialogElement.prototype) return;

    const handlePointerDown = (event: PointerEvent) => {
      pressedOutsideRef.current = isPointerOutsideDialog(event, dialog);
    };
    const handlePointerUp = (event: PointerEvent) => {
      if (pressedOutsideRef.current && isPointerOutsideDialog(event, dialog)) {
        dialog.close('cancel');
      }
      pressedOutsideRef.current = false;
    };

    dialog.addEventListener('pointerdown', handlePointerDown);
    dialog.addEventListener('pointerup', handlePointerUp);
    return () => {
      dialog.removeEventListener('pointerdown', handlePointerDown);
      dialog.removeEventListener('pointerup', handlePointerUp);
    };
  }, [allowLightDismiss]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      className="ar-dialog m-auto w-[min(92vw,30rem)] rounded-lg border border-border-subtle bg-alabaster p-6 text-pine shadow-2xl open:flex open:flex-col open:gap-4"
      {...({ closedby: allowLightDismiss ? 'any' : 'closerequest' } as Record<string, string>)}
    >
      <div className="flex flex-col gap-2">
        <h2 id={titleId} className="font-sans text-xl font-semibold tracking-tight text-pine">
          {title}
        </h2>
        <p id={descriptionId} className="font-sans text-sm leading-relaxed text-text-secondary">
          {description}
        </p>
      </div>
      <form method="dialog" className="mt-2 flex flex-wrap justify-end gap-3">
        <Button
          type="submit"
          value="cancel"
          variant="secondary"
          autoFocus={defaultFocus === 'cancel'}
        >
          {cancelLabel}
        </Button>
        <Button
          type="submit"
          value="confirm"
          variant="primary"
          autoFocus={defaultFocus === 'confirm'}
        >
          {confirmLabel}
        </Button>
      </form>
    </dialog>
  );
}
