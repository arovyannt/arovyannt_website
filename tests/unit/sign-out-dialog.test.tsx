import { render, screen } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { SignOutDialog } from '../../apps/admin/src/components/sign-out-dialog';

beforeAll(() => {
  if (!HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = function showModal() {
      this.setAttribute('open', '');
    };
  }
  if (!HTMLDialogElement.prototype.close) {
    HTMLDialogElement.prototype.close = function close() {
      this.removeAttribute('open');
    };
  }
});

describe('SignOutDialog', () => {
  it('renders approved copy and calls Cancel / Sign out callbacks cleanly', async () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn().mockResolvedValue(undefined);

    render(<SignOutDialog open onCancel={onCancel} onConfirm={onConfirm} />);

    expect(screen.getByRole('heading', { name: 'Sign out?' })).toBeInTheDocument();
    expect(
      screen.getByText('Are you sure you want to sign out of the AROVYANNT Admin Console?'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('You will need to authenticate again to access the console.'),
    ).toBeInTheDocument();

    // No password, TOTP, or I CONFIRM requirement for ordinary sign-out.
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();

    screen.getByRole('button', { name: 'Cancel' }).click();
    expect(onCancel).toHaveBeenCalledTimes(1);

    screen.getByRole('button', { name: 'Sign out' }).click();
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
