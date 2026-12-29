/**
 * Reusable branded transactional email templates (table-based, email-client safe).
 * Uses AROVYANNT Pine (#0B2E1E), Alabaster (#F6F5F0), Gold (#C9A961), and safe system sans fallbacks.
 * Zero marketing content, zero external font fetches, zero sensitive internal payloads.
 */

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface BrandedEmailOptions {
  eyebrow: string;
  heading: string;
  introLines: string[];
  actionLabel?: string;
  actionUrl?: string;
  expiryNote?: string;
  securityNote: string;
}

export function renderBrandedEmailHtml(opts: BrandedEmailOptions): string {
  const safeEyebrow = escapeHtml(opts.eyebrow);
  const safeHeading = escapeHtml(opts.heading);
  const safeSecurity = escapeHtml(opts.securityNote);
  const safeExpiry = opts.expiryNote ? escapeHtml(opts.expiryNote) : null;
  const paragraphs = opts.introLines
    .map(
      (line) =>
        `<p style="margin:0 0 12px 0;font-size:15px;line-height:1.6;color:#0B2E1E;">${escapeHtml(line)}</p>`,
    )
    .join('');

  const buttonBlock =
    opts.actionLabel && opts.actionUrl
      ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 16px 0;">
          <tr>
            <td bgcolor="#0B2E1E" style="border-radius:999px;">
              <a href="${escapeHtml(opts.actionUrl)}" style="display:inline-block;padding:12px 26px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:14px;font-weight:600;color:#F6F5F0;text-decoration:none;border-radius:999px;">
                ${escapeHtml(opts.actionLabel)}
              </a>
            </td>
          </tr>
        </table>
        <p style="margin:0 0 16px 0;font-size:12px;line-height:1.5;color:#3D5247;word-break:break-all;">
          If the button does not open, paste this link into your browser:<br />
          <a href="${escapeHtml(opts.actionUrl)}" style="color:#0B2E1E;text-decoration:underline;">${escapeHtml(opts.actionUrl)}</a>
        </p>`
      : '';

  const expiryBlock = safeExpiry
    ? `<p style="margin:0 0 14px 0;padding:10px 14px;background-color:#ECEAE2;border-left:3px solid #C9A961;font-size:13px;line-height:1.5;color:#0B2E1E;">${safeExpiry}</p>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1.0" />
    <title>${safeHeading}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#F6F5F0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#F6F5F0;padding:24px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background-color:#FFFFFF;border:1px solid rgba(11,46,30,0.12);border-radius:8px;overflow:hidden;">
            <tr>
              <td bgcolor="#0B2E1E" style="padding:22px 28px;border-bottom:2px solid #C9A961;">
                <p style="margin:0;font-size:18px;font-weight:700;letter-spacing:0.18em;color:#F6F5F0;">AROVYANNT</p>
                <p style="margin:4px 0 0 0;font-size:11px;font-weight:600;letter-spacing:0.14em;text-transform:uppercase;color:#C9A961;">${safeEyebrow}</p>
              </td>
            </tr>
            <tr>
              <td style="padding:28px;">
                <h1 style="margin:0 0 16px 0;font-size:21px;line-height:1.3;font-weight:700;color:#0B2E1E;">${safeHeading}</h1>
                ${paragraphs}
                ${buttonBlock}
                ${expiryBlock}
                <p style="margin:18px 0 0 0;padding-top:16px;border-top:1px solid rgba(11,46,30,0.12);font-size:12px;line-height:1.6;color:#3D5247;">
                  ${safeSecurity}
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:14px 28px;background-color:#ECEAE2;">
                <p style="margin:0;font-size:11px;color:#3D5247;">AROVYANNT Pvt. Ltd. · Innovating Today. Enriching Tomorrow.</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}
