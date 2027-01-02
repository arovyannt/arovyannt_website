import fs from 'node:fs';
import { createHmac } from 'node:crypto';
import { expect, test } from '@playwright/test';

const ADMIN_URL = process.env.PLAYWRIGHT_ADMIN_URL ?? 'http://127.0.0.1:3101';
const VIEWER_TOTP_SECRET_FILE = process.env.E2E_VIEWER_TOTP_SECRET_FILE;
const SYNTHETIC_PASSWORD = process.env.E2E_SYNTHETIC_PASSWORD;

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function decodeBase32(encoded: string): Buffer {
  const clean = encoded.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

function totpForStep(secretBase32: string, step: number): string {
  const key = decodeBase32(secretBase32);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hmac = createHmac('sha1', key).update(counter).digest();
  const offset = (hmac[hmac.length - 1] ?? 0) & 0x0f;
  const binCode =
    (((hmac[offset] ?? 0) & 0x7f) << 24) |
    (((hmac[offset + 1] ?? 0) & 0xff) << 16) |
    (((hmac[offset + 2] ?? 0) & 0xff) << 8) |
    ((hmac[offset + 3] ?? 0) & 0xff);
  return String(binCode % 1_000_000).padStart(6, '0');
}

test.describe('Stage 3 Viewer RBAC navigation and API denials', () => {
  test('restricts sidebar items, redirects direct restricted routes, and denies restricted APIs', async ({
    page,
  }) => {
    if (!VIEWER_TOTP_SECRET_FILE || !SYNTHETIC_PASSWORD) {
      test.skip(true, 'E2E_VIEWER_TOTP_SECRET_FILE and E2E_SYNTHETIC_PASSWORD required.');
      return;
    }

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${ADMIN_URL}/sign-in`);
    await page.getByLabel('Authorized email').fill('viewer-e2e@test.arovyannt.invalid');
    await page.getByLabel('Password').fill(SYNTHETIC_PASSWORD);
    await page.getByRole('button', { name: 'Continue to MFA verification' }).click();
    await expect(page).toHaveURL(/\/mfa\/verify$/);

    const secret = fs.readFileSync(VIEWER_TOTP_SECRET_FILE, 'utf8').trim();
    const step = Math.floor(Date.now() / 30_000) + 1;
    await page.getByLabel('6-digit TOTP code').fill(totpForStep(secret, step));
    await page.getByRole('button', { name: 'Verify & unlock console' }).click();
    await expect(page).toHaveURL(`${ADMIN_URL}/`);

    // Sidebar MUST show ONLY Overview, Notifications, and Security & Sessions.
    const nav = page.getByRole('navigation', { name: 'Primary navigation' });
    await expect(nav.getByRole('link', { name: 'Overview' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Notifications' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Security & Sessions' })).toBeVisible();
    for (const forbidden of [
      'Content',
      'Media Library',
      'Access Control',
      'Governance',
      'Audit Trail',
    ]) {
      await expect(nav.getByRole('link', { name: forbidden })).toHaveCount(0);
    }

    // Direct navigation to restricted pages MUST redirect to /?denied=1.
    for (const restrictedRoute of ['/content', '/media', '/governance', '/access', '/audit']) {
      await page.goto(`${ADMIN_URL}${restrictedRoute}`);
      await expect(page).toHaveURL(/\/\?denied=1/);
    }

    // Direct API calls to restricted endpoints MUST return 403.
    for (const restrictedApi of [
      '/api/admin/content',
      '/api/admin/media',
      '/api/admin/governance',
      '/api/admin/access',
      '/api/admin/audit',
    ]) {
      const res = await page.request.get(`${ADMIN_URL}${restrictedApi}`);
      expect(res.status(), `Viewer must receive 403 on ${restrictedApi}`).toBe(403);
    }

    // Allowed Viewer views load cleanly.
    await page.goto(`${ADMIN_URL}/notifications`);
    await expect(page.getByRole('heading', { level: 1, name: 'Notifications' })).toBeVisible();
    await page.goto(`${ADMIN_URL}/security`);
    await expect(page.getByRole('heading', { level: 1, name: /security/i })).toBeVisible();
  });
});
