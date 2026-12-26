import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const WEB_URL = 'http://127.0.0.1:3000';
const ADMIN_URL = 'http://127.0.0.1:3001';

test.describe('WCAG 2.2 AA accessibility smoke tests', () => {
  test('public web shell has zero WCAG 2.2 AA violations (resting & dialog open)', async ({
    page,
  }) => {
    await page.goto(WEB_URL);
    const resting = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(resting.violations).toEqual([]);

    await page.getByRole('button', { name: 'Preview branded confirmation' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    const withDialog = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(withDialog.violations).toEqual([]);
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
