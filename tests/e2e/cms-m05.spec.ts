import fs from 'node:fs';
import path from 'node:path';
import { createHmac } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const ADMIN_URL = process.env.PLAYWRIGHT_ADMIN_URL ?? 'http://127.0.0.1:3101';
const WEB_URL = process.env.PLAYWRIGHT_WEB_URL ?? 'http://127.0.0.1:3100';
const SCREENSHOT_DIR = process.env.E2E_CMS_SCREENSHOT_DIR;
const CONTENT_TOTP_SECRET_FILE = process.env.E2E_CONTENT_TOTP_SECRET_FILE;
const SYNTHETIC_PASSWORD = process.env.E2E_SYNTHETIC_PASSWORD;

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

// Valid 1x1 PNG buffer (minimal magic bytes + IHDR/IDAT/IEND chunks).
const ONE_PX_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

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

test.describe('M05 Batch C CMS, Media & Revalidation E2E', () => {
  test.skip(
    !CONTENT_TOTP_SECRET_FILE || !SYNTHETIC_PASSWORD,
    'Requires isolated test-only PGlite seed environment (E2E_CONTENT_TOTP_SECRET_FILE & E2E_SYNTHETIC_PASSWORD).',
  );

  test('enforces unauthenticated redirects, Tiptap no-italic editing, workflow, media guardrails, and axe AA', async ({
    page,
    request,
    browserName,
  }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        // Ignore the expected HTTP 400 produced by the negative SVG-rejection upload check.
        if (text.includes('Failed to load resource: the server responded with a status of 400')) {
          return;
        }
        consoleErrors.push(text);
      }
    });
    page.on('pageerror', (err) => consoleErrors.push(String(err)));

    // 1. Unauthenticated CMS & Media routes strictly redirect (307) / deny (401).
    for (const apiPath of ['/api/admin/content', '/api/admin/media']) {
      const r = await request.get(`${ADMIN_URL}${apiPath}`);
      expect(r.status(), `expected 401 on ${apiPath}`).toBe(401);
    }
    for (const pagePath of ['/content', '/media']) {
      const r = await request.get(`${ADMIN_URL}${pagePath}`, { maxRedirects: 0 });
      expect(r.status(), `expected 307 on ${pagePath}`).toBe(307);
      expect(r.headers().location).toMatch(/\/sign-in$/);
    }

    // 2. Sign in as synthetic Content Manager with mandatory TOTP.
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${ADMIN_URL}/sign-in`);
    await page.getByLabel('Authorized email').fill('content-1@test.arovyannt.invalid');
    await page.getByLabel('Password').fill(SYNTHETIC_PASSWORD!);
    await page.getByRole('button', { name: 'Continue to MFA verification' }).click();
    await expect(page).toHaveURL(/\/mfa\/verify$/);

    const secret = fs.readFileSync(CONTENT_TOTP_SECRET_FILE!, 'utf8').trim();
    const step = Math.floor(Date.now() / 30_000) + 1;
    await page.getByLabel('6-digit TOTP code').fill(totpForStep(secret, step));
    await page.getByRole('button', { name: 'Verify & unlock console' }).click();
    await expect(page).toHaveURL(`${ADMIN_URL}/`);

    // 3. Content inventory -> axe AA + screenshot.
    await page.goto(`${ADMIN_URL}/content`);
    await expect(page.getByRole('heading', { level: 1, name: 'Content Inventory' })).toBeVisible();
    await page.waitForTimeout(350);
    const invAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(invAxe.violations).toEqual([]);
    if (browserName === 'chromium') {
      await saveShot(page, 'admin-m05-content-inventory-desktop.png');
    }

    // 4. Create new ordinary draft via branded <dialog>.
    const slug = `e2e-cms-playbook-${browserName}`;
    await page.getByRole('button', { name: 'New content draft' }).click();
    const createDlg = page.getByRole('dialog');
    await expect(createDlg).toBeVisible();
    await createDlg.getByLabel('Content title').fill(`Engineering Playbook (${browserName})`);
    await createDlg.getByLabel('URL identifier (slug)').fill(slug);
    await createDlg.getByRole('button', { name: 'Create draft' }).click();
    await expect(page).toHaveURL(/\/content\/ci_[a-f0-9]+$/i);

    // 5. Verify Tiptap toolbar excludes Italic/Strikethrough and persists edits.
    await expect(page.getByRole('button', { name: 'Bold' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Underline' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Italic/i })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Strike/i })).toHaveCount(0);

    const textbox = page.getByRole('textbox', { name: 'Structured content editor' });
    await textbox.click();
    await page.keyboard.type('Structured engineering content governed safely.');
    await page.locator('#change-summary').fill('Initial E2E draft body');
    await page.getByRole('button', { name: 'Save draft revision' }).click();
    await expect(page.getByText(/New draft revision saved/i)).toBeVisible();
    await page.waitForTimeout(350);

    const editorAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(editorAxe.violations).toEqual([]);
    if (browserName === 'chromium') {
      await saveShot(page, 'admin-m05-content-editor-desktop.png');
    }

    // 6. Revisions & Diff tab.
    await page.getByRole('tab', { name: /Revisions/i }).click();
    await expect(page.getByRole('heading', { name: 'Inspecting revision r2' })).toBeVisible();
    await page.waitForTimeout(300);
    const revAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(revAxe.violations).toEqual([]);
    if (browserName === 'chromium') {
      await saveShot(page, 'admin-m05-content-revisions-desktop.png');
    }

    // 7. Workflow & Schedule tab: submit for peer review; author cannot self-approve.
    await page.getByRole('tab', { name: /Workflow/i }).click();
    await page.getByRole('button', { name: 'Submit for review' }).click();
    await expect(page.getByText(/You submitted this revision/i)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Approve' })).toHaveCount(0);
    await page.waitForTimeout(300);
    const wfAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(wfAxe.violations).toEqual([]);
    if (browserName === 'chromium') {
      await saveShot(page, 'admin-m05-content-workflow-desktop.png');
    }

    // 8. SEO & Fixed Sections tab.
    await page.getByRole('tab', { name: /SEO/i }).click();
    await expect(page.getByLabel('Meta title')).toBeVisible();
    await page.waitForTimeout(300);
    const seoAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(seoAxe.violations).toEqual([]);

    // 9. Media Library: simulated storage banner, SVG rejected, PNG uploaded/previewed/deleted.
    await page.goto(`${ADMIN_URL}/media`);
    await expect(page.getByRole('heading', { level: 1, name: 'Media Library' })).toBeVisible();
    await expect(page.getByText(/simulated/i).first()).toBeVisible();

    await page.getByRole('button', { name: 'Upload asset' }).click();
    const uploadDlg = page.getByRole('dialog');
    await uploadDlg.getByLabel(/File/i).setInputFiles({
      name: 'bad.svg',
      mimeType: 'image/svg+xml',
      buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
    });
    await uploadDlg.getByRole('button', { name: 'Upload asset' }).click();
    await expect(uploadDlg.getByText(/unsupported|not allowed|invalid/i).first()).toBeVisible();

    await uploadDlg.getByLabel(/File/i).setInputFiles({
      name: 'sample.png',
      mimeType: 'image/png',
      buffer: ONE_PX_PNG,
    });
    await uploadDlg.getByLabel('Alternative text').fill('Sample verified PNG icon');
    await uploadDlg.getByRole('button', { name: 'Upload asset' }).click();
    await expect(uploadDlg).not.toBeVisible();
    await expect(page.getByText('Sample verified PNG icon')).toBeVisible();

    const previewImg = page.getByAltText('Sample verified PNG icon');
    await expect(previewImg).toBeVisible();
    const previewSrc = await previewImg.getAttribute('src');
    expect(previewSrc).toMatch(/^\/api\/admin\/media\/.+\/preview$/);
    const previewRes = await page.request.get(`${ADMIN_URL}${previewSrc!}`);
    expect(previewRes.status()).toBe(200);
    expect(previewRes.headers()['x-content-type-options']).toBe('nosniff');
    expect(previewRes.headers()['cache-control']).toMatch(/no-store/i);

    await page.waitForTimeout(350);
    const mediaAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(mediaAxe.violations).toEqual([]);
    if (browserName === 'chromium') {
      await saveShot(page, 'admin-m05-media-desktop.png');
    }

    // Delete unreferenced uploaded asset cleanly.
    await page.getByRole('button', { name: 'Delete' }).first().click();
    const delDlg = page.getByRole('dialog');
    await delDlg.getByRole('button', { name: 'Confirm delete' }).click();
    await expect(delDlg).not.toBeVisible();

    // 10. Mobile responsive stacked-card layout & overflow check (390x844).
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${ADMIN_URL}/content`);
    await page.waitForTimeout(300);
    await expect(page.getByRole('list', { name: 'Content inventory items' })).toBeVisible();
    await expect(page.getByRole('table')).toHaveCount(0);
    const hasContentOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(hasContentOverflow).toBe(false);
    if (browserName === 'chromium') {
      await saveShot(page, 'admin-m05-content-mobile.png');
    }

    // 11. Verify public web revalidate route fails closed (401/503) without valid HMAC.
    const revRes = await request.post(`${WEB_URL}/api/internal/revalidate`, {
      data: { tags: ['cms:item:test'], revisionVersion: 1 },
    });
    expect([401, 503]).toContain(revRes.status());

    // 12. Verify OAuth continuation rejects open redirects / untrusted returnPath.
    const openRedirRes = await page.request.post(`${ADMIN_URL}/api/auth/reauth/google`, {
      data: { returnPath: 'https://evil.example/content/ci_abc123' },
    });
    expect([400, 403]).toContain(openRedirRes.status());

    expect(consoleErrors).toEqual([]);
  });
});
