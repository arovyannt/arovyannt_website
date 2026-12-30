import 'server-only';
import { getServerEnv } from '@arovyannt/db';
import { renderBrandedEmailHtml } from './email-templates';

export interface OutgoingEmail {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface EmailSendResult {
  status: 'sent' | 'failed' | 'suppressed';
  provider: 'local_test' | 'resend';
  externalMessageId?: string;
  errorSummary?: string;
}

export interface EmailProvider {
  readonly name: 'local_test' | 'resend';
  send: (email: OutgoingEmail) => Promise<EmailSendResult>;
}

/**
 * Local/test adapter — records simulated delivery cleanly without sending real emails
 * or leaking confidential URLs/tokens to stdout.
 */
export function createLocalTestEmailProvider(): EmailProvider {
  return {
    name: 'local_test',
    async send() {
      return {
        status: 'sent',
        provider: 'local_test',
        externalMessageId: `sim_${crypto.randomUUID().slice(0, 12)}`,
      };
    },
  };
}

/**
 * Resend adapter (free tier verified: 3,000/mo, 100/day, 3 verified domains).
 * Uses native fetch — zero extra SDK dependency.
 * Note: HTTP 200 means accepted by provider (NOT confirmed inbox delivery).
 * Open/click tracking must be disabled at the Resend domain level so auth links are not rewritten.
 */
export function createResendEmailProvider(apiKey: string, from: string): EmailProvider {
  return {
    name: 'resend',
    async send(email) {
      try {
        const res = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from,
            to: [email.to],
            subject: email.subject,
            text: email.text,
            ...(email.html ? { html: email.html } : {}),
          }),
        });
        if (!res.ok) {
          let detail = '';
          try {
            const payload = (await res.json()) as { name?: unknown; message?: unknown };
            const name =
              typeof payload.name === 'string'
                ? payload.name.replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 48)
                : '';
            const rawMsg = typeof payload.message === 'string' ? payload.message : '';
            const safeMsg = rawMsg
              .replace(/https?:\/\/\S+/g, '[url]')
              .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
              .replace(/re_[A-Za-z0-9_]+/g, '[redacted]')
              .replace(/\s+/g, ' ')
              .trim()
              .slice(0, 140);
            if (name && safeMsg) detail = ` (${name}): ${safeMsg}`;
            else if (name) detail = ` (${name})`;
            else if (safeMsg) detail = `: ${safeMsg}`;
          } catch {
            // Leave status-only summary if error response is non-JSON.
          }
          return {
            status: 'failed',
            provider: 'resend',
            errorSummary: `Resend HTTP ${res.status}${detail}`,
          };
        }
        const data = (await res.json()) as { id?: string };
        return {
          status: 'sent',
          provider: 'resend',
          externalMessageId: data.id,
        };
      } catch (err) {
        return {
          status: 'failed',
          provider: 'resend',
          errorSummary: err instanceof Error ? err.message.slice(0, 160) : 'Network failure',
        };
      }
    },
  };
}

/**
 * Resolves the configured email provider.
 * Fails closed when EMAIL_PROVIDER=resend is explicitly configured without required credentials
 * (never silently falls back to simulated local delivery).
 */
export function getEmailProvider(): EmailProvider {
  const env = getServerEnv();
  if (env.EMAIL_PROVIDER === 'resend') {
    if (!env.RESEND_API_KEY || !env.EMAIL_FROM) {
      throw new Error(
        'EMAIL_PROVIDER is set to "resend" but RESEND_API_KEY or EMAIL_FROM is missing. Refusing silent fallback to simulated delivery.',
      );
    }
    return createResendEmailProvider(env.RESEND_API_KEY, env.EMAIL_FROM);
  }
  return createLocalTestEmailProvider();
}

/**
 * Prepares a Resend-ready invitation email containing the single-use acceptance URL.
 * Sent strictly to the configured email transport and NEVER stored in DB outbox rows or logs.
 */
export function buildInvitationEmailContent(params: {
  baseUrl: string;
  rawToken: string;
  roleLabel: string;
  expiresAt: Date;
}): { subject: string; text: string; html: string; acceptUrl: string } {
  const base = params.baseUrl.replace(/\/+$/, '');
  const acceptUrl = `${base}/accept-invite?token=${encodeURIComponent(params.rawToken)}`;
  const expiryUtc = `${params.expiresAt.toISOString().replace('T', ' ').slice(0, 19)} UTC`;
  const text = [
    'You have been invited to join the AROVYANNT Admin Console.',
    '',
    `Assigned role: ${params.roleLabel}`,
    `Link expires: ${expiryUtc}`,
    '',
    `Accept your single-use invitation: ${acceptUrl}`,
    '',
    'Mandatory TOTP multi-factor authentication enrollment is required on first sign-in.',
    'Opening the link does not activate an account automatically — explicit submission is required.',
    'If you were not expecting this invitation, ignore this message.',
  ].join('\n');

  const html = renderBrandedEmailHtml({
    eyebrow: 'Protected Admin Invitation',
    heading: 'You are invited to the AROVYANNT Admin Console',
    introLines: [
      `An authorized administrator has issued a single-use invitation for your email with the role ${params.roleLabel}.`,
      'Opening the link below will not consume your token or activate an account automatically. You must complete the form and enroll mandatory TOTP multi-factor authentication on first sign-in.',
    ],
    actionLabel: 'Accept invitation',
    actionUrl: acceptUrl,
    expiryNote: `This single-use invitation expires on ${expiryUtc}.`,
    securityNote:
      'If you were not expecting this invitation, you can safely ignore this message. Do not forward this email.',
  });

  return { subject: 'AROVYANNT Admin Console Invitation', text, html, acceptUrl };
}

/**
 * Prepares a Resend-ready password reset email containing the single-use reset URL.
 * Never persisted in database notification/audit rows or written to logs.
 */
export function buildPasswordResetEmailContent(params: {
  baseUrl: string;
  rawToken: string;
  expiresAt: Date;
}): { subject: string; text: string; html: string; resetUrl: string } {
  const base = params.baseUrl.replace(/\/+$/, '');
  const resetUrl = `${base}/reset-password?token=${encodeURIComponent(params.rawToken)}`;
  const expiryUtc = `${params.expiresAt.toISOString().replace('T', ' ').slice(0, 19)} UTC`;
  const text = [
    'A password reset was requested for your AROVYANNT Admin Console account.',
    '',
    `Link expires: ${expiryUtc}`,
    '',
    `Set a new password: ${resetUrl}`,
    '',
    'Opening the link does not change your password automatically. Completing the reset revokes all active sessions; multi-factor authentication remains required.',
    'If you did not request this reset, you can safely ignore this email.',
  ].join('\n');

  const html = renderBrandedEmailHtml({
    eyebrow: 'Security Notice',
    heading: 'Reset your Admin Console password',
    introLines: [
      'A password reset was requested for your AROVYANNT Admin Console account.',
      'Opening this link will not consume the token or change your password automatically. Completing the reset immediately revokes all active sessions and preserves mandatory MFA.',
    ],
    actionLabel: 'Reset password',
    actionUrl: resetUrl,
    expiryNote: `This single-use link expires on ${expiryUtc}.`,
    securityNote:
      'If you did not request this password reset, ignore this email — your password remains unchanged.',
  });

  return { subject: 'AROVYANNT Admin Password Reset', text, html, resetUrl };
}
