import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const WEB_URL = process.env.PLAYWRIGHT_WEB_URL ?? 'http://127.0.0.1:3100';
const SHOT_DIR = 'test-results/m03-final-screenshots';

async function scrollHeroToFraction(
  page: Page,
  fraction: number,
): Promise<{ heroHeight: number; targetY: number }> {
  const { heroHeight, heroTop } = await page.evaluate(() => {
    const el = document.querySelector('[data-hero-section="true"]') as HTMLElement;
    const rect = el.getBoundingClientRect();
    return { heroHeight: rect.height, heroTop: rect.top + window.scrollY };
  });
  const targetY = Math.round(heroTop + heroHeight * fraction);
  // Guarantee exact scroll coordinate in test DOM only (does not alter production page).
  await page.evaluate((y) => {
    const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    if (y > maxScroll) {
      let spacer = document.getElementById('__pw_scroll_spacer');
      if (!spacer) {
        spacer = document.createElement('div');
        spacer.id = '__pw_scroll_spacer';
        spacer.setAttribute('aria-hidden', 'true');
        document.body.appendChild(spacer);
      }
      spacer.style.height = `${y - maxScroll + 120}px`;
    }
    window.scrollTo({ top: y, behavior: 'instant' });
  }, targetY);
  // Let rAF-coalesced listener + transition settle
  await page.waitForTimeout(280);
  return { heroHeight, targetY };
}

test.describe('Milestone 03 final Hero Variant C, header threshold & footer verification', () => {
  test('header stays completely hidden at 0/25/49/50%, shows at 51/75%, and hides on reverse scroll', async ({
    page,
    browserName,
  }) => {
    mkdirSync(SHOT_DIR, { recursive: true });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(WEB_URL, { waitUntil: 'networkidle' });
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.allSettled(
        document
          .getAnimations()
          .filter(
            (a) =>
              a instanceof CSSAnimation && a.effect?.getComputedTiming().iterations !== Infinity,
          )
          .map((a) => a.finished),
      );
    });

    const header = page.locator('header');

    // Hidden at 0%, 25%, 49%, and exact 50%
    for (const frac of [0, 0.25, 0.49, 0.5]) {
      const heroHeight = await page.evaluate(
        () =>
          (
            document.querySelector('[data-hero-section="true"]') as HTMLElement
          ).getBoundingClientRect().height,
      );
      const exactY = frac === 0.5 ? Math.floor(heroHeight * 0.5) : Math.floor(heroHeight * frac);
      await page.evaluate((y) => {
        const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
        if (y > maxScroll) {
          let spacer = document.getElementById('__pw_scroll_spacer');
          if (!spacer) {
            spacer = document.createElement('div');
            spacer.id = '__pw_scroll_spacer';
            document.body.appendChild(spacer);
          }
          spacer.style.height = `${y - maxScroll + 200}px`;
        }
        window.scrollTo({ top: y, behavior: 'instant' });
      }, exactY);
      await page.waitForTimeout(280);

      await expect(header).toHaveAttribute('data-header-visible', 'false');
      await expect(header).toHaveAttribute('inert', '');
      const styles = await header.evaluate((el) => {
        const cs = getComputedStyle(el);
        return { opacity: cs.opacity, visibility: cs.visibility, pointerEvents: cs.pointerEvents };
      });
      expect(styles.opacity).toBe('0');
      expect(styles.visibility).toBe('hidden');
      expect(styles.pointerEvents).toBe('none');

      if (browserName === 'chromium' && (frac === 0 || frac === 0.49 || frac === 0.5)) {
        await page.screenshot({
          path: `${SHOT_DIR}/header-${Math.round(frac * 100)}pct.png`,
          fullPage: false,
        });
      }
    }

    // Visible strictly above 50%: 51% and 75%
    for (const frac of [0.51, 0.75]) {
      await scrollHeroToFraction(page, frac);
      await expect(header).toHaveAttribute('data-header-visible', 'true');
      const isInert = await header.getAttribute('inert');
      expect(isInert).toBeNull();
      const styles = await header.evaluate((el) => {
        const cs = getComputedStyle(el);
        return { opacity: cs.opacity, visibility: cs.visibility, pointerEvents: cs.pointerEvents };
      });
      expect(styles.opacity).toBe('1');
      expect(styles.visibility).toBe('visible');
      expect(styles.pointerEvents).toBe('auto');

      if (browserName === 'chromium' && frac === 0.51) {
        await page.screenshot({ path: `${SHOT_DIR}/header-51pct.png`, fullPage: false });
      }
    }

    // Reverse scroll back to 50% and 0% hides header again
    await page.evaluate(() => {
      const heroHeight = (
        document.querySelector('[data-hero-section="true"]') as HTMLElement
      ).getBoundingClientRect().height;
      window.scrollTo({ top: Math.floor(heroHeight * 0.5), behavior: 'instant' });
    });
    await page.waitForTimeout(280);
    await expect(header).toHaveAttribute('data-header-visible', 'false');
    await expect(header).toHaveAttribute('inert', '');

    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await page.waitForTimeout(280);
    await expect(header).toHaveAttribute('data-header-visible', 'false');
  });

  test('desktop Hero V4 permanent Variant C has no dev controls and retains hover/keyboard reveal', async ({
    page,
    browserName,
  }) => {
    mkdirSync(SHOT_DIR, { recursive: true });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(WEB_URL, { waitUntil: 'networkidle' });

    // Temporary dev controls & visible hint completely absent
    await expect(page.locator('[data-dev-only-reveal-control]')).toHaveCount(0);
    await expect(page.locator('[data-dev-variant-btn]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Reveal all$/i })).toHaveCount(0);
    await expect(page.getByText(/Move your pointer to discover/i)).toHaveCount(0);

    // Ambient glow paused at rest, runs when revealed
    const glow = page.locator('[data-ambient-glow]');
    await expect(glow).toHaveAttribute('data-ambient-glow', 'paused');

    const kbToggle = page.getByTestId('keyboard-reveal-toggle');
    await kbToggle.focus();
    await kbToggle.press('Enter');
    await expect(page.locator('[data-revealed="true"]')).toHaveCount(1);
    await expect(glow).toHaveAttribute('data-ambient-glow', 'running');
    await expect(page.locator('img[src*="directors-trio.webp"]')).toBeVisible();

    // Reduced motion disables glow completely
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForTimeout(100);
    expect(await glow.evaluate((el) => getComputedStyle(el).display)).toBe('none');

    // Footer exact Hero Living Contours lifecycle: reduced -> paused offscreen -> running visible
    const wordmark = page.locator('[data-wordmark-anim]');
    await expect(wordmark).toHaveAttribute('data-wordmark-anim', 'reduced');

    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await page.waitForTimeout(150);
    await expect(wordmark).toHaveAttribute('data-wordmark-anim', 'paused');

    await page.evaluate(() =>
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }),
    );
    await page.waitForTimeout(250);
    await expect(wordmark).toHaveAttribute('data-wordmark-anim', 'running');

    // Verify footer reuses the exact Hero LivingContoursCanvas with IDENTICAL scale/dimensions
    const parity = await page.evaluate(() => {
      const hero = document.querySelector(
        '[data-hero-section] canvas[data-contours-variant="desktop"]',
      ) as HTMLCanvasElement | null;
      const footer = document.querySelector(
        'footer canvas[data-contours-variant="desktop"]',
      ) as HTMLCanvasElement | null;
      if (!hero || !footer) return null;
      return {
        hero: {
          w: hero.dataset.contourWidth,
          h: hero.dataset.contourHeight,
          scale: hero.dataset.contourScale,
          maxRadius: hero.dataset.contourMaxRadius,
          goldWidth: hero.dataset.contourGoldWidth,
          pineWidth: hero.dataset.contourPineWidth,
        },
        footer: {
          w: footer.dataset.contourWidth,
          h: footer.dataset.contourHeight,
          scale: footer.dataset.contourScale,
          maxRadius: footer.dataset.contourMaxRadius,
          goldWidth: footer.dataset.contourGoldWidth,
          pineWidth: footer.dataset.contourPineWidth,
        },
      };
    });
    expect(parity).not.toBeNull();
    expect(parity!.footer).toEqual(parity!.hero);
    expect(Number(parity!.footer.scale)).toBeGreaterThan(2.3);

    if (browserName === 'chromium') {
      await page.locator('footer').screenshot({ path: `${SHOT_DIR}/footer-desktop-1440.png` });
    }
  });

  test('mobile never downloads desktop-only directors-trio.webp', async ({ page }) => {
    const requestedUrls: string[] = [];
    page.on('request', (req) => requestedUrls.push(req.url()));

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(WEB_URL, { waitUntil: 'networkidle' });
    await page.waitForTimeout(2000);

    expect(requestedUrls.some((u) => u.includes('directors-trio.webp'))).toBe(false);
    await expect(page.locator('img[src*="directors-trio.webp"]')).toHaveCount(0);
  });

  test('footer layout aligns copyright left and plain legal text right on desktop, stacked on mobile', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(WEB_URL, { waitUntil: 'networkidle' });
    const desktopBoxes = await page.evaluate(() => {
      const footer = document.querySelector('footer');
      const ps = Array.from(footer?.querySelectorAll('p') ?? []);
      const copy = ps.find((p) => p.textContent?.includes('All rights reserved.'));
      const legal = ps.find((p) => p.textContent?.includes('Privacy Policy'));
      if (!copy || !legal) return null;
      return {
        copy: copy.getBoundingClientRect().toJSON(),
        legal: legal.getBoundingClientRect().toJSON(),
      };
    });
    expect(desktopBoxes).not.toBeNull();
    expect(desktopBoxes!.legal.left).toBeGreaterThan(desktopBoxes!.copy.right);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(100);
    const mobileBoxes = await page.evaluate(() => {
      const footer = document.querySelector('footer');
      const ps = Array.from(footer?.querySelectorAll('p') ?? []);
      const copy = ps.find((p) => p.textContent?.includes('All rights reserved.'));
      const legal = ps.find((p) => p.textContent?.includes('Privacy Policy'));
      if (!copy || !legal) return null;
      return {
        copy: copy.getBoundingClientRect().toJSON(),
        legal: legal.getBoundingClientRect().toJSON(),
      };
    });
    expect(mobileBoxes).not.toBeNull();
    expect(mobileBoxes!.legal.top).toBeGreaterThanOrEqual(mobileBoxes!.copy.bottom);
  });

  test('tablet and mobile footer screenshots and header threshold check', async ({
    page,
    browserName,
  }) => {
    mkdirSync(SHOT_DIR, { recursive: true });
    for (const vp of [
      { name: 'tablet-768', w: 768, h: 1024 },
      { name: 'mobile-390', w: 390, h: 844 },
    ]) {
      await page.setViewportSize({ width: vp.w, height: vp.h });
      await page.goto(WEB_URL, { waitUntil: 'networkidle' });

      const header = page.locator('header');
      await expect(header).toHaveAttribute('data-header-visible', 'false');

      // Verify >50% reveals on tablet & mobile too
      await scrollHeroToFraction(page, 0.52);
      await expect(header).toHaveAttribute('data-header-visible', 'true');
      await scrollHeroToFraction(page, 0.48);
      await expect(header).toHaveAttribute('data-header-visible', 'false');

      // Clean footer screenshot without spacer
      await page.evaluate(() => {
        document.getElementById('__pw_scroll_spacer')?.remove();
      });
      if (browserName === 'chromium') {
        await page.locator('footer').screenshot({ path: `${SHOT_DIR}/footer-${vp.name}.png` });
      }
    }
  });
});
