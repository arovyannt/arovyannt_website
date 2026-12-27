import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmDialog } from '@arovyannt/ui';

describe('ConfirmDialog', () => {
  it('opens a native modal dialog and calls onConfirm / onCancel via close event', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();

    render(
      <ConfirmDialog
        open
        title="Confirm action"
        description="Are you sure you want to proceed?"
        confirmLabel="Yes, proceed"
        cancelLabel="Keep safe"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );

    const dialog = screen.getByRole('dialog', { name: 'Confirm action' }) as HTMLDialogElement;
    expect(dialog.open).toBe(true);
    expect(dialog).not.toHaveAttribute('role');
    expect(dialog).not.toHaveAttribute('aria-modal');

    dialog.returnValue = 'confirm';
    fireEvent(dialog, new Event('close'));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(dialog.returnValue).toBe('');

    dialog.returnValue = 'cancel';
    fireEvent(dialog, new Event('close'));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
