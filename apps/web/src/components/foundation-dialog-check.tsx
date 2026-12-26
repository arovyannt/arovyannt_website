'use client';

import { useCallback, useState } from 'react';
import { Button, ConfirmDialog } from '@arovyannt/ui';

export function FoundationDialogCheck() {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const handleConfirm = useCallback(() => {
    setOpen(false);
    setStatus('Action confirmed via branded native dialog.');
  }, []);

  const handleCancel = useCallback(() => {
    setOpen(false);
    setStatus('Action cancelled without changing state.');
  }, []);

  return (
    <div className="flex flex-wrap items-center gap-4">
      <Button variant="primary" onClick={() => setOpen(true)}>
        Preview branded confirmation
      </Button>
      {status ? (
        <p role="status" className="font-sans text-sm font-medium text-text-secondary">
          {status}
        </p>
      ) : null}
      <ConfirmDialog
        open={open}
        title="Confirm foundation preview"
        description="AROVYANNT uses accessible, branded dialogs rather than default browser alerts or confirmation popups."
        confirmLabel="Acknowledge"
        cancelLabel="Cancel"
        onConfirm={handleConfirm}
        onCancel={handleCancel}
      />
    </div>
  );
}
