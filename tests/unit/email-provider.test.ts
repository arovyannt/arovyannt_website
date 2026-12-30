import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildInvitationEmailContent,
  buildPasswordResetEmailContent,
  createResendEmailProvider,
  getEmailProvider,
  renderBrandedEmailHtml,
} from '@arovyannt/auth';
import { resetServerEnvCache } from '@arovyannt/db';

const originalEnv = { ...process.env };

afterEach(() => {
  process.env = { ...originalEnv };
  resetServerEnvCache();
  vi.restoreAllMocks();
});

describe('Batch B transactional email templates & Resend safeguards', () => {
  it('refuses silent fallback to simulated local delivery when EMAIL_PROVIDER=resend lacks credentials', () => {
    process.env.EMAIL_PROVIDER = 'resend';
    delete process.env.RESEND_API_KEY;
    delete process.env.EMAIL_FROM;
    resetServerEnvCache();

    expect(() => getEmailProvider()).toThrow(/refusing silent fallback/i);
  });

  it('builds branded invitation and password-reset emails with HTML escaping and plain-text alternatives', () => {
    const expiry = new Date('2026-12-31T12:00:00.000Z');
    const inv = buildInvitationEmailContent({
      baseUrl: 'http://localhost:3001/',
      rawToken: 'tok_test_example_1234567890',
      roleLabel: 'Viewer <test>',
      expiresAt: expiry,
    });
    expect(inv.acceptUrl).toBe(
      'http://localhost:3001/accept-invite?token=tok_test_example_1234567890',
    );
    expect(inv.text).toContain('explicit submission is required');
    expect(inv.html).toContain('AROVYANNT');
    expect(inv.html).toContain('Viewer &lt;test&gt;');
    expect(inv.html).not.toContain('Viewer <test>');

    const reset = buildPasswordResetEmailContent({
      baseUrl: 'http://localhost:3001',
      rawToken: 'pw_tok_example_1234567890',
      expiresAt: expiry,
    });
    expect(reset.resetUrl).toBe(
      'http://localhost:3001/reset-password?token=pw_tok_example_1234567890',
    );
    expect(reset.text).toContain('multi-factor authentication remains required');
    expect(reset.html).toContain('#0B2E1E');
    expect(reset.html).toContain('#C9A961');

    const generic = renderBrandedEmailHtml({
      eyebrow: 'Notice',
      heading: 'Test Heading',
      introLines: ['Line one'],
      securityNote: 'Security note',
    });
    expect(generic).toContain('AROVYANNT Pvt. Ltd.');
  });

  it('reports accepted status on HTTP 200 and safe failure summary without leaking API key or emails on HTTP 403', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: 're_msg_123' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            name: 'validation_error',
            message:
              'You can only send testing emails to your own email address (owner@example.com).',
          }),
          { status: 403, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    const provider = createResendEmailProvider('re_fake_key_never_logged', 'onboarding@resend.dev');
    const okRes = await provider.send({
      to: 'owner@example.invalid',
      subject: 'Test',
      text: 'Plain text',
      html: '<p>HTML</p>',
    });
    expect(okRes).toMatchObject({
      status: 'sent',
      provider: 'resend',
      externalMessageId: 're_msg_123',
    });

    const failRes = await provider.send({
      to: 'owner@example.invalid',
      subject: 'Test',
      text: 'Plain text',
    });
    expect(failRes.status).toBe('failed');
    expect(failRes.errorSummary).toContain('Resend HTTP 403 (validation_error):');
    expect(failRes.errorSummary).toContain('[email]');
    expect(failRes.errorSummary).not.toContain('owner@example.com');
    expect(JSON.stringify(failRes)).not.toContain('re_fake_key_never_logged');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
