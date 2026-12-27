import { expect, test } from '@playwright/test';

const WEB_URL = process.env.PLAYWRIGHT_WEB_URL ?? 'http://127.0.0.1:3100';
const ADMIN_URL = process.env.PLAYWRIGHT_ADMIN_URL ?? 'http://127.0.0.1:3101';

test.describe('Foundation & shell smoke tests', () => {
  test('public web /api/health returns valid typed payload and security headers', async ({
    request,
  }) => {
    const res = await request.get(`${WEB_URL}/api/health`);
    expect(res.status()).toBe(200);
    expect(res.headers()['x-content-type-options']).toBe('nosniff');
    expect(res.headers()['x-frame-options']).toBe('DENY');
    expect(res.headers()['x-powered-by']).toBeUndefined();

    const body = await res.json();
    expect(body.status).toBe('ok');
    expect(body.service).toBe('web');
    expect(body.checks.app).toBe('ok');
    expect(body.checks.database).toBe('not_configured');
    expect(typeof body.timestamp).toBe('string');
  });

  test('admin /api/health returns valid payload and blocks search indexing', async ({
    request,
  }) => {
    const res = await request.get(`${ADMIN_URL}/api/health`);
    expect(res.status()).toBe(200);
    expect(res.headers()['x-robots-tag']).toContain('noindex');
    expect(res.headers()['x-powered-by']).toBeUndefined();

    const body = await res.json();
    expect(body.status).toBe('ok');
    expect(body.service).toBe('admin');
    expect(body.checks.database).toBe('not_configured');

    const robots = await request.get(`${ADMIN_URL}/robots.txt`);
    expect(robots.status()).toBe(200);
    expect(await robots.text()).toContain('Disallow: /');
  });

  test('public web hides header at top, renders Pine footer with Alabaster wordmark, and loads local fonts only', async ({
    page,
  }) => {
    const externalFontRequests: string[] = [];
    page.on('request', (req) => {
      const url = req.url();
      if (url.includes('fonts.googleapis.com') || url.includes('fonts.gstatic.com')) {
        externalFontRequests.push(url);
      }
    });

    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => consoleErrors.push(String(err)));

    await page.goto(WEB_URL);
    await expect(page.locator('header')).toHaveAttribute('data-header-visible', 'false');
    await expect(page.locator('header')).toHaveAttribute('inert', '');

    // Clean extension-free browser must have no ColorZilla attribute or hydration errors.
    expect(await page.evaluate(() => document.body.hasAttribute('cz-shortcut-listen'))).toBe(false);

    // Visible interaction hint must be removed (natural discovery).
    await expect(page.getByText('Move your pointer to discover')).toHaveCount(0);

    const footer = page.locator('footer');
    await expect(footer).toBeVisible();
    await expect(footer).toContainText('Limitless by Nature');
    await expect(footer).toContainText('Innovating Today.');
    await expect(footer).toContainText('Enriching Tomorrow.');
    await expect(footer.locator('br')).toHaveCount(1);
    await expect(footer.locator('a[href="tel:+917048963946"]')).toBeVisible();
    await expect(footer.locator('a[href="mailto:contact@arovyannt.in"]')).toBeVisible();
    await expect(footer).not.toContainText('Grandthum');
    await expect(footer).not.toContainText('https://arovyannt.in');
    await expect(footer).not.toContainText('pending launch');
    await expect(footer.locator('img[src*="arovyannt-wordmark-alabaster.webp"]')).toBeVisible();

    // Plain non-interactive legal placeholder text (no links or empty hrefs until M10).
    await expect(footer).toContainText('Privacy Policy · Terms & Conditions');
    await expect(footer.getByRole('link', { name: /Privacy Policy|Terms/i })).toHaveCount(0);
    await expect(footer.locator('a[href=""], a[href="#"]')).toHaveCount(0);

    expect(externalFontRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
    const bodyFont = await page.locator('body').evaluate((el) => getComputedStyle(el).fontFamily);
    expect(bodyFont.toLowerCase()).toContain('manrope');
  });

  test('admin shell uses Manrope exclusively and supports Esc dismissal on dialog', async ({
    page,
  }) => {
    const externalFontRequests: string[] = [];
    page.on('request', (req) => {
      const url = req.url();
      if (url.includes('fonts.googleapis.com') || url.includes('fonts.gstatic.com')) {
        externalFontRequests.push(url);
      }
    });

    await page.goto(ADMIN_URL);
    await expect(
      page.getByRole('heading', { level: 1, name: 'AROVYANNT Admin Console' }),
    ).toBeVisible();
    expect(externalFontRequests).toEqual([]);

    const headingFont = await page.locator('h1').evaluate((el) => getComputedStyle(el).fontFamily);
    expect(headingFont.toLowerCase()).toContain('manrope');
    expect(headingFont.toLowerCase()).not.toContain('philosopher');

    await page.getByRole('button', { name: 'Test admin confirmation dialog' }).click();
    const dialog = page.getByRole('dialog', { name: 'Verify governance dialog pattern' });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    await expect(page.getByRole('status')).toContainText('Cancelled safely');
  });
});
