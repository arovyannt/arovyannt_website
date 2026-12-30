import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const pushMock = vi.fn();
const refreshMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock, refresh: refreshMock }),
  useSearchParams: () => new URLSearchParams(),
}));

import { MfaVerifyForm } from '../../apps/admin/src/components/mfa-verify-form';
import { SessionLockedForm } from '../../apps/admin/src/components/session-locked-form';
import { SignInForm } from '../../apps/admin/src/components/sign-in-form';

describe('Auth forms duplicate-submission prevention & navigation-pending lock', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    pushMock.mockReset();
    refreshMock.mockReset();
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

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('keeps SignInForm disabled across pending fetch and navigation, blocks double-submit, and recovers after timeout', async () => {
    let resolveFetch!: (value: Response) => void;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );

    render(<SignInForm googleConfigured />);
    fireEvent.change(screen.getByLabelText('Authorized email'), {
      target: { value: 'director@test.arovyannt.invalid' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'ValidPassword123!' },
    });

    const submitBtn = screen.getByRole('button', { name: 'Continue to MFA verification' });
    const googleBtn = screen.getByRole('button', { name: 'Sign in with Google' });

    fireEvent.click(submitBtn);
    fireEvent.click(submitBtn);
    fireEvent.submit(submitBtn.closest('form')!);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(submitBtn).toBeDisabled();
    expect(googleBtn).toBeDisabled();

    await act(async () => {
      resolveFetch(
        new Response(JSON.stringify({ ok: true, data: { nextStep: '/mfa/verify' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
      await Promise.resolve();
    });

    // Must remain busy until navigation completes.
    expect(pushMock).toHaveBeenCalledWith('/mfa/verify');
    expect(refreshMock).toHaveBeenCalledTimes(1);
    expect(submitBtn).toBeDisabled();
    expect(googleBtn).toBeDisabled();

    // Stalled navigation MUST keep controls locked so duplicate POST /api/auth/signin cannot fire;
    // instead, surface a safe non-mutating link to continue navigation.
    await act(async () => {
      vi.advanceTimersByTime(10_000);
    });
    expect(submitBtn).toBeDisabled();
    expect(googleBtn).toBeDisabled();
    expect(screen.getByRole('link', { name: 'Continue to verification' })).toHaveAttribute(
      'href',
      '/mfa/verify',
    );
    fireEvent.click(submitBtn);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('re-enables SignInForm immediately on authentication failure', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: false, error: { message: 'Invalid credentials.' } }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    render(<SignInForm googleConfigured />);
    fireEvent.change(screen.getByLabelText('Authorized email'), {
      target: { value: 'director@test.arovyannt.invalid' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'WrongPassword123!' },
    });
    const submitBtn = screen.getByRole('button', { name: 'Continue to MFA verification' });
    await act(async () => {
      fireEvent.click(submitBtn);
      await Promise.resolve();
    });

    expect(submitBtn).not.toBeDisabled();
    expect(screen.getByText('Invalid credentials.')).toBeInTheDocument();
  });

  it('keeps MfaVerifyForm tabs, submit, and sign-out disabled while verifying & redirecting', async () => {
    let resolveFetch!: (value: Response) => void;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );

    render(<MfaVerifyForm email="director@test.arovyannt.invalid" />);
    const input = screen.getByLabelText('6-digit TOTP code');
    const submitBtn = screen.getByRole('button', { name: 'Verify & unlock console' });
    const totpTab = screen.getByRole('tab', { name: 'Authenticator app' });
    const recoveryTab = screen.getByRole('tab', { name: 'Recovery code' });
    const signOutBtn = screen.getByRole('button', { name: 'Sign out and switch account' });

    fireEvent.change(input, { target: { value: '123456' } });
    fireEvent.click(submitBtn);
    fireEvent.click(submitBtn);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(submitBtn).toBeDisabled();
    expect(totpTab).toBeDisabled();
    expect(recoveryTab).toBeDisabled();
    expect(signOutBtn).toBeDisabled();

    await act(async () => {
      resolveFetch(
        new Response(JSON.stringify({ ok: true, data: { nextStep: '/' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
      await Promise.resolve();
    });

    expect(pushMock).toHaveBeenCalledWith('/');
    expect(submitBtn).toBeDisabled();
    expect(totpTab).toBeDisabled();
    expect(recoveryTab).toBeDisabled();
    expect(signOutBtn).toBeDisabled();

    // Stalled navigation after MFA success MUST stay locked (prevents consumed TOTP/recovery replay)
    // and offer a non-mutating Continue link.
    await act(async () => {
      vi.advanceTimersByTime(10_000);
    });
    expect(submitBtn).toBeDisabled();
    expect(totpTab).toBeDisabled();
    expect(recoveryTab).toBeDisabled();
    expect(signOutBtn).toBeDisabled();
    expect(screen.getByRole('link', { name: 'Continue' })).toHaveAttribute('href', '/');
    fireEvent.click(submitBtn);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('keeps SessionLockedForm locked after successful unlock across stalled navigation and blocks double-submit', async () => {
    let resolveFetch!: (value: Response) => void;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );

    render(
      <SessionLockedForm
        email="director@test.arovyannt.invalid"
        hasPassword
        hasGoogle
        googleConfigured
      />,
    );
    const pwInput = screen.getByLabelText('Password');
    const totpInput = screen.getByLabelText('6-digit authenticator code');
    const unlockBtn = screen.getByRole('button', { name: 'Unlock session' });
    const googleBtn = screen.getByRole('button', { name: 'Verify with Google' });
    const signOutBtn = screen.getByRole('button', { name: 'Sign out completely' });

    fireEvent.change(pwInput, { target: { value: 'ValidPassword123!' } });
    fireEvent.change(totpInput, { target: { value: '654321' } });
    fireEvent.click(unlockBtn);
    fireEvent.click(unlockBtn);
    fireEvent.submit(unlockBtn.closest('form')!);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(unlockBtn).toBeDisabled();
    expect(googleBtn).toBeDisabled();
    expect(signOutBtn).toBeDisabled();
    expect(pwInput).toHaveAttribute('readonly');
    expect(totpInput).toHaveAttribute('readonly');

    await act(async () => {
      resolveFetch(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
      await Promise.resolve();
    });

    expect(pushMock).toHaveBeenCalledWith('/');
    expect(refreshMock).toHaveBeenCalledTimes(1);
    expect(unlockBtn).toBeDisabled();
    expect(googleBtn).toBeDisabled();
    expect(signOutBtn).toBeDisabled();

    // Even after 10s stalled routing, controls MUST remain locked with a non-mutating Continue link.
    await act(async () => {
      vi.advanceTimersByTime(10_000);
    });
    expect(unlockBtn).toBeDisabled();
    expect(googleBtn).toBeDisabled();
    expect(signOutBtn).toBeDisabled();
    expect(screen.getByRole('link', { name: 'Continue' })).toHaveAttribute('href', '/');
    fireEvent.click(unlockBtn);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('re-enables SessionLockedForm immediately on failed re-authentication', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: false, error: { message: 'Invalid TOTP code.' } }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    render(
      <SessionLockedForm
        email="director@test.arovyannt.invalid"
        hasPassword
        hasGoogle={false}
        googleConfigured={false}
      />,
    );
    const unlockBtn = screen.getByRole('button', { name: 'Unlock session' });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'ValidPassword123!' },
    });
    fireEvent.change(screen.getByLabelText('6-digit authenticator code'), {
      target: { value: '000000' },
    });

    await act(async () => {
      fireEvent.click(unlockBtn);
      await Promise.resolve();
    });

    expect(unlockBtn).not.toBeDisabled();
    expect(screen.getByText('Invalid TOTP code.')).toBeInTheDocument();
  });

  it('keeps SessionLockedForm locked after sign-out across stalled navigation', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    render(
      <SessionLockedForm
        email="director@test.arovyannt.invalid"
        hasPassword
        hasGoogle={false}
        googleConfigured={false}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Sign out completely' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
      await Promise.resolve();
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(pushMock).toHaveBeenCalledWith('/sign-in');
    await act(async () => {
      vi.advanceTimersByTime(10_000);
    });
    expect(screen.getByRole('button', { name: 'Sign out completely' })).toBeDisabled();
    expect(screen.getByRole('link', { name: 'Continue' })).toHaveAttribute('href', '/sign-in');
  });
});
