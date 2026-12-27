import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const WEB_URL = process.env.PLAYWRIGHT_WEB_URL ?? 'http://127.0.0.1:3100';
const ADMIN_URL = process.env.PLAYWRIGHT_ADMIN_URL ?? 'http://127.0.0.1:3101';

test.describe('WCAG 2.2 AA accessibility checks', () => {
  test('public web hero desktop has zero axe WCAG 2.2 AA violations (resting, revealed & footer)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(WEB_URL);
    await page.waitForTimeout(1600);
    const resting = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(resting.violations).toEqual([]);

    const kbToggle = page.getByTestId('keyboard-reveal-toggle');
    await kbToggle.focus();
    await kbToggle.press('Enter');
    await expect(page.locator('[data-revealed="true"]')).toHaveCount(1);
    await page.evaluate(() =>
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }),
    );
    await page.waitForTimeout(300);
    const revealedAndFooter = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(revealedAndFooter.violations).toEqual([]);
  });

  test('public web hero mobile V9 has zero axe WCAG 2.2 AA violations', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(WEB_URL);
    await page.waitForTimeout(2600);
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(results.violations).toEqual([]);
  });

  test('admin shell has zero WCAG 2.2 AA violations (resting & dialog open)', async ({ page }) => {
    await page.goto(ADMIN_URL);
    const resting = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(resting.violations).toEqual([]);

    await page.getByRole('button', { name: 'Test admin confirmation dialog' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    const withDialog = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(withDialog.violations).toEqual([]);
  });
});
