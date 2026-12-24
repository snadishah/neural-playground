import type { Page } from '@playwright/test';
import { expect, test } from './app.ts';

const TABS = ['train', 'inside', 'why', 'change', 'experiments', 'compare'] as const;

const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** Controls that stick out of the window, or that something else covers. */
const unreachable = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('main button, main select, main input:not(.sr-only), .utilities button')]
  .filter((e) => {
    if (!e.checkVisibility()) return false;
    e.scrollIntoView({ block: 'center' });
    const r = e.getBoundingClientRect();
    if (r.width < 2) return false;
    if (r.right > innerWidth + 1 || r.left < -1) return true;
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    // A styled radio or checkbox is covered by its own label on purpose.
    return !(hit && (e.contains(hit) || hit.contains(e) || e.closest('label')?.contains(hit)));
  }).map((e) => e.getAttribute('aria-label') ?? e.closest('label')?.textContent ?? e.textContent));

for (const [width, height] of [[320, 700], [360, 800], [390, 844], [640, 400], [768, 1024], [1024, 768], [1280, 800], [1440, 900], [1920, 1080]] as const) {
  test(`[SCR1] ${width}×${height}: every page fits, nothing is covered, whole journey works`, async ({ app, page }) => {
    await page.setViewportSize({ width, height });
    await app.trainFor(1);
    for (const tab of TABS) {
      await app.go(tab);
      await page.waitForTimeout(100);
      expect(await sideways(page), tab).toBeLessThanOrEqual(0);
      expect(await unreachable(page), tab).toEqual([]);
    }
    for (const name of ['The network', 'How it learns'] as const) {
      await app.settings(name);
      expect(await sideways(page), name).toBeLessThanOrEqual(0);
      expect(await unreachable(page), name).toEqual([]);
    }
    await app.follow();
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    const step = await app.step();
    await app.lastStep();
    await app.button('Make this change').click();
    await expect.poll(() => app.step()).toBe(step + 1);
    await expect(page.getByText(/^Done, and it matches/)).toBeVisible();
    expect(await sideways(page)).toBeLessThanOrEqual(0);
  });
}

test('[SCR2] the introduction fits a phone and its buttons are always in view', async ({ page, app }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await app.go('start');
  for (let part = 1; part <= 7; part++) {
    expect(await sideways(page), `part ${part}`).toBeLessThanOrEqual(0);
    await expect(page.locator('.intro-nav .button.primary')).toBeInViewport();
    if (part < 7) await app.button('Next').click();
  }
});

test('[SCR3] help, lists and tools never scroll sideways on a 360-pixel phone', async ({ app, page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const wide = () => page.evaluate(() => { const b = document.querySelector('.modal-body')!; return b.scrollWidth - b.clientWidth; });
  await app.button('Help').click();
  await expect(app.dialog('Help')).toBeVisible();
  expect(await wide()).toBeLessThanOrEqual(0);
  await page.keyboard.press('Escape');
  await app.go('experiments');
  for (const name of [/^How computers see edges/, /^Which words matter/]) {
    await app.button(name).click();
    expect(await sideways(page), String(name)).toBeLessThanOrEqual(0);
    await app.button('All experiments').click();
  }
});
