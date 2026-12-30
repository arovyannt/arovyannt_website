import fs from 'node:fs';
import path from 'node:path';
import { createHmac } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const ADMIN_URL = process.env.PLAYWRIGHT_ADMIN_URL ?? 'http://127.0.0.1:3101';
const SCREENSHOT_DIR = process.env.E2E_SCREENSHOT_DIR;
const TOTP_SECRET_FILE = process.env.E2E_TOTP_SECRET_FILE;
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

async function saveShot(page: Page, name: string) {
  if (!SCREENSHOT_DIR) return;
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, name), fullPage: true });
}

test.describe('M04 Admin Console end-to-end authenticated flow', () => {
  test.skip(
    !TOTP_SECRET_FILE || !SYNTHETIC_PASSWORD,
    'Requires isolated test-only PGlite seed environment (E2E_TOTP_SECRET_FILE & E2E_SYNTHETIC_PASSWORD).',
  );

  test('blocks unauthenticated access, completes password + TOTP sign-in, audits every view with axe, and signs out', async ({
    page,
    request,
    browserName,
  }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => consoleErrors.push(String(err)));

    // 1. Protected routes & APIs strictly deny unauthenticated requests.
    for (const apiPath of [
      '/api/admin/overview',
      '/api/admin/access',
      '/api/admin/governance',
      '/api/admin/audit',
      '/api/admin/notifications',
      '/api/admin/security',
    ]) {
      const r = await request.get(`${ADMIN_URL}${apiPath}`);
      expect(r.status()).toBe(401);
    }

    // Protected routes MUST return strict HTTP 307 redirects before any loading skeleton streams.
    for (const pagePath of [
      '/',
      '/access',
      '/governance',
      '/audit',
      '/notifications',
      '/security',
    ]) {
      const unauthRes = await request.get(`${ADMIN_URL}${pagePath}`, { maxRedirects: 0 });
      expect(unauthRes.status(), `expected HTTP 307 on ${pagePath}`).toBe(307);
      expect(unauthRes.headers().location).toMatch(/\/sign-in$/);
    }

    for (const pagePath of [
      '/access',
      '/governance',
      '/audit',
      '/notifications',
      '/security',
      '/session-locked',
      '/mfa/verify',
      '/mfa/enroll',
    ]) {
      await page.goto(`${ADMIN_URL}${pagePath}`);
      await expect(page).toHaveURL(/\/sign-in$/);
    }

    const reauthGoogleUnauth = await request.post(`${ADMIN_URL}/api/auth/reauth/google`);
    expect(reauthGoogleUnauth.status()).toBe(401);

    // Branded OAuth error handling: never render default Better Auth HTML error page or raw error_description.
    const baErrRes = await request.get(`${ADMIN_URL}/api/auth/error?error=access_denied`, {
      maxRedirects: 0,
    });
    expect(baErrRes.status()).toBe(302);
    expect(baErrRes.headers().location).toMatch(/\/sign-in\?error=access_denied$/);

    await page.goto(`${ADMIN_URL}/sign-in?error=access_denied`);
    await expect(
      page.getByText('Google sign-in was cancelled. No session was created.'),
    ).toBeVisible();

    await page.goto(`${ADMIN_URL}/sign-in?error=signup_disabled&error_description=internal_leak`);
    await expect(
      page.getByText(
        'Sign-in could not be completed. Access requires an active, invited, and authorized account.',
      ),
    ).toBeVisible();
    await expect(page.getByText('internal_leak')).toHaveCount(0);
    await expect(page.getByText('signup_disabled')).toHaveCount(0);

    await page.goto(`${ADMIN_URL}/sign-in?error=unable_to_create_session`);
    await expect(
      page.getByText(
        'Sign-in could not be completed. Access requires an active, invited, and authorized account.',
      ),
    ).toBeVisible();
    await expect(page.getByText('unable_to_create_session')).toHaveCount(0);
    await expect(page.getByText('suspended')).toHaveCount(0);

    await page.goto(`${ADMIN_URL}/sign-in?error=state_mismatch&error_description=phishing_text`);
    await expect(
      page.getByText(
        'Sign-in could not be completed due to a provider or callback verification error. Please try again.',
      ),
    ).toBeVisible();
    await expect(page.getByText('phishing_text')).toHaveCount(0);

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${ADMIN_URL}/sign-in`);
    await page.waitForTimeout(350);
    if (browserName === 'chromium') {
      await saveShot(page, 'admin-m04-sign-in-desktop.png');
    }

    // Verify static glowing emblem artwork renders at full opacity with zero CSS animations alongside wordmark.
    const emblem = page.getByAltText('AROVYANNT emblem');
    await expect(emblem).toBeVisible();
    const emblemMetrics = await emblem.evaluate((el) => {
      const img = el as HTMLImageElement;
      const cs = getComputedStyle(img);
      return {
        complete: img.complete,
        naturalWidth: img.naturalWidth,
        opacity: cs.opacity,
        animationName: cs.animationName,
        boxShadow: cs.boxShadow,
        filter: cs.filter,
      };
    });
    expect(emblemMetrics.complete).toBe(true);
    expect(emblemMetrics.naturalWidth).toBeGreaterThan(0);
    expect(emblemMetrics.opacity).toBe('1');
    expect(emblemMetrics.animationName).toBe('none');
    expect(emblemMetrics.boxShadow).toBe('none');
    expect(emblemMetrics.filter).toBe('none');
    await expect(page.getByAltText('AROVYANNT', { exact: true })).toBeVisible();

    // 2. Real sign-in with synthetic director -> mandatory TOTP challenge.
    await page.getByLabel('Authorized email').fill('director-1@test.arovyannt.invalid');
    await page.getByLabel('Password').fill(SYNTHETIC_PASSWORD!);
    await page.getByRole('button', { name: 'Continue to MFA verification' }).click();
    await expect(page).toHaveURL(/\/mfa\/verify$/);
    await expect(page.getByLabel('Verifying account')).toHaveValue(
      'director-1@test.arovyannt.invalid',
    );
    await expect(page.getByLabel('Verifying account')).toHaveAttribute('readonly', '');
    await expect(page.getByText(/User ID:/i)).toHaveCount(0);
    await page.waitForTimeout(350);
    if (browserName === 'chromium') {
      await saveShot(page, 'admin-m04-mfa-verify-desktop.png');
    }

    const secret = fs.readFileSync(TOTP_SECRET_FILE!, 'utf8').trim();
    const step = Math.floor(Date.now() / 30_000) + 1;
    await page.getByLabel('6-digit TOTP code').fill(totpForStep(secret, step));
    await page.getByRole('button', { name: 'Verify & unlock console' }).click();
    await expect(page).toHaveURL(`${ADMIN_URL}/`);

    // 3. Visit every protected Admin Console route, check axe WCAG 2.2 AA & capture desktop shots.
    const views = [
      { path: '/', heading: 'Console Overview', shot: 'admin-m04-overview-desktop.png' },
      { path: '/access', heading: 'Access Control', shot: 'admin-m04-access-desktop.png' },
      {
        path: '/governance',
        heading: 'Director Governance',
        shot: 'admin-m04-governance-desktop.png',
      },
      { path: '/audit', heading: 'Audit Trail', shot: 'admin-m04-audit-desktop.png' },
      {
        path: '/notifications',
        heading: 'Notifications',
        shot: 'admin-m04-notifications-desktop.png',
      },
      { path: '/security', heading: 'Security & Sessions', shot: 'admin-m04-security-desktop.png' },
    ];

    for (const v of views) {
      await page.goto(`${ADMIN_URL}${v.path}`);
      await expect(page.getByRole('heading', { level: 1, name: v.heading })).toBeVisible();
      const font = await page.locator('h1').evaluate((el) => getComputedStyle(el).fontFamily);
      expect(font.toLowerCase()).toContain('manrope');
      expect(font.toLowerCase()).not.toContain('philosopher');
      // Wait for subtle enter transition (260ms) to settle before computing contrast ratios.
      await page.waitForTimeout(350);

      const axe = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      expect(axe.violations).toEqual([]);

      if (browserName === 'chromium') {
        await saveShot(page, v.shot);
      }
    }

    // 4. Verify pure Director sees read-only policy state & NO account-suspension/override/allowlist controls.
    await page.goto(`${ADMIN_URL}/access`);
    await expect(page.getByRole('button', { name: 'Review & authorize email' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Create invitation' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Suspend' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Review override' })).toHaveCount(0);

    await page.goto(`${ADMIN_URL}/governance`);
    await expect(page.getByRole('button', { name: 'Disable policy…' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Enable formal mode' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Configure quorum…' })).toHaveCount(0);

    // Inline requester revision workflow: create request -> Revise request -> Rev 2 & quorum reset.
    const revTitle = `E2E Revision Check ${browserName}`;
    await page.getByLabel('Title').fill(revTitle);
    await page.getByLabel('Summary').fill('Initial governance request summary for revision test.');
    await page.getByRole('button', { name: 'Create approval request' }).click();
    await expect(page.getByText(revTitle)).toBeVisible();
    const revCard = page.locator('article').filter({ hasText: revTitle });
    await revCard.getByRole('button', { name: 'Revise request' }).click();
    await revCard
      .getByLabel('Updated summary')
      .fill('Updated material governance summary requiring fresh approval.');
    await revCard.getByLabel('Revision note').fill('Clarified scope for peer review');
    await revCard.getByRole('button', { name: 'Save revision & reset approvals' }).click();
    await expect(revCard.getByText(/Rev 2 · Quorum 0\/1/)).toBeVisible();
    await revCard.getByRole('button', { name: 'Cancel request' }).click();
    await expect(revCard.getByText('Cancelled', { exact: true })).toBeVisible();

    await page.goto(`${ADMIN_URL}/security`);
    // D-35 tiered re-authentication policy values must render accurately.
    await expect(page.getByText('Routine Sensitive Re-Auth Window')).toBeVisible();
    await expect(page.getByText('40 minutes', { exact: true })).toBeVisible();
    await expect(page.getByText('Critical / Director / Policy Re-Auth')).toBeVisible();
    await expect(page.getByText('5 minutes', { exact: true })).toBeVisible();
    await expect(page.getByText('15 minutes', { exact: true })).toBeVisible();
    await expect(page.getByText('12 hours', { exact: true })).toBeVisible();
    await expect(page.getByText('5 failed attempts (15 min lockout)')).toBeVisible();
    // Verify API responses expose consistent tiered freshness metadata.
    const secApi = await page.request.get(`${ADMIN_URL}/api/admin/security`);
    expect(secApi.status()).toBe(200);
    const secJson = (await secApi.json()) as {
      data?: {
        isRoutineFresh?: boolean;
        isCriticalFresh?: boolean;
        policy?: { routineFreshAuthMinutes?: number; criticalFreshAuthMinutes?: number };
      };
    };
    expect(secJson.data?.isRoutineFresh).toBe(true);
    expect(secJson.data?.isCriticalFresh).toBe(true);
    expect(secJson.data?.policy?.routineFreshAuthMinutes).toBe(40);
    expect(secJson.data?.policy?.criticalFreshAuthMinutes).toBe(5);
    await page.getByRole('button', { name: 'Regenerate recovery codes…' }).click();
    const dlg = page.getByRole('dialog');
    await expect(dlg).toBeVisible();
    // Session is fresh immediately after MFA login (<5m), so inline re-auth prompt is hidden.
    await expect(dlg.getByText(/Fresh re-authentication required/i)).toHaveCount(0);
    await expect(dlg.getByRole('button', { name: 'Regenerate codes' })).toBeDisabled();
    if (browserName === 'chromium') {
      await saveShot(page, 'admin-m04-critical-dialog-desktop.png');
    }
    await dlg.getByRole('button', { name: 'Cancel' }).click();
    await expect(dlg).not.toBeVisible();

    // 5. Capture mobile layout screenshots (390x844) and check no horizontal overflow.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${ADMIN_URL}/`);
    await page.waitForTimeout(350);
    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(hasOverflow).toBe(false);
    if (browserName === 'chromium') {
      await saveShot(page, 'admin-m04-overview-mobile.png');
      await page.goto(`${ADMIN_URL}/governance`);
      await page.waitForTimeout(350);
      await saveShot(page, 'admin-m04-governance-mobile.png');
    }

    // 6. Branded Sign out confirmation dialog: Cancel preserves session, Confirm logs out.
    await page.goto(`${ADMIN_URL}/`);
    await page.getByRole('button', { name: 'Open navigation menu' }).click();
    await page.getByRole('button', { name: 'Sign out' }).click();
    const signOutDlg = page.getByRole('dialog');
    await expect(signOutDlg.getByRole('heading', { name: 'Sign out?' })).toBeVisible();
    await expect(
      signOutDlg.getByText('Are you sure you want to sign out of the AROVYANNT Admin Console?'),
    ).toBeVisible();
    await signOutDlg.getByRole('button', { name: 'Cancel' }).click();
    await expect(signOutDlg).not.toBeVisible();
    await expect(page).toHaveURL(`${ADMIN_URL}/`);

    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    if (browserName === 'chromium') {
      await saveShot(page, 'admin-m04-signout-dialog-mobile.png');
    }
    await page.getByRole('dialog').getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(page).toHaveURL(/\/sign-in$/);
    const postLogout = await page.request.get(`${ADMIN_URL}/api/admin/overview`);
    expect(postLogout.status()).toBe(401);

    expect(consoleErrors).toEqual([]);
  });
});
