'use client';

import { useCallback, useState } from 'react';
import { Button, ConfirmDialog } from '@arovyannt/ui';

export function AdminDialogCheck() {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const handleConfirm = useCallback(() => {
    setOpen(false);
    setStatus('Confirmed through branded admin dialog.');
  }, []);

  const handleCancel = useCallback(() => {
    setOpen(false);
    setStatus('Cancelled safely.');
  }, []);

  return (
    <div className="flex flex-wrap items-center gap-4">
      <Button variant="primary" onClick={() => setOpen(true)}>
        Test admin confirmation dialog
      </Button>
      {status ? (
        <p role="status" className="font-sans text-sm font-medium text-text-secondary">
          {status}
        </p>
      ) : null}
      <ConfirmDialog
        open={open}
        title="Verify governance dialog pattern"
        description="Admin confirmations must use branded, accessible modal dialogs and never browser-native alert, confirm, or prompt popups."
        confirmLabel="Confirm"
        cancelLabel="Cancel"
        defaultFocus="cancel"
        onConfirm={handleConfirm}
        onCancel={handleCancel}
      />
    </div>
  );
}
