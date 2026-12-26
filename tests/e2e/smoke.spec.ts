import { expect, test } from '@playwright/test';

const WEB_URL = 'http://127.0.0.1:3000';
const ADMIN_URL = 'http://127.0.0.1:3001';

test.describe('Foundation smoke tests', () => {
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

  test('public web shell loads Philosopher heading, Manrope body, and branded dialog', async ({
    page,
  }) => {
    await page.goto(WEB_URL);
    await expect(page.getByRole('heading', { level: 1, name: 'AROVYANNT' })).toBeVisible();

    const headingFont = await page.locator('h1').evaluate((el) => getComputedStyle(el).fontFamily);
    const bodyFont = await page.locator('body').evaluate((el) => getComputedStyle(el).fontFamily);
    expect(headingFont.toLowerCase()).toContain('philosopher');
    expect(bodyFont.toLowerCase()).toContain('manrope');

    await page.getByRole('button', { name: 'Preview branded confirmation' }).click();
    const dialog = page.getByRole('dialog', { name: 'Confirm foundation preview' });
    await expect(dialog).toBeVisible();
    await page.getByRole('button', { name: 'Acknowledge' }).click();
    await expect(dialog).not.toBeVisible();
    await expect(page.getByRole('status')).toContainText('Action confirmed');
  });

  test('admin shell uses Manrope exclusively and supports Esc dismissal on dialog', async ({
    page,
  }) => {
    await page.goto(ADMIN_URL);
    await expect(
      page.getByRole('heading', { level: 1, name: 'AROVYANNT Admin Console' }),
    ).toBeVisible();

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
