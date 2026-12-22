import { expect, test } from './app.ts';

for (const [width, height] of [[360, 800], [390, 844], [640, 400], [768, 1024], [1024, 768], [1280, 800], [1440, 900], [1920, 1080]] as const) {
  test(`[SCR1] ${width}×${height}: fits, nothing clipped, whole journey works`, async ({ app, page }) => {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(150);
    const small = width < 760;
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    const clipped = await page.evaluate(() => [...document.querySelectorAll('button, select, h1, h2, dd, dt')]
      .filter((e) => {
        const r = e.getBoundingClientRect();
        return r.width > 1 && !e.closest('.sr-only, .frames, .rail') && (r.right > innerWidth + 1 || r.left < -1);
      }).map((e) => e.textContent || e.getAttribute('aria-label')));
    expect(clipped).toEqual([]);
    // Nothing covers or cuts off a control: a click at its center reaches it.
    const covered = await page.evaluate(() => [...document.querySelectorAll('.topbar button, .surface button, .surface input, .point-bar button, .action-bar button')]
      .filter((e) => {
        const r = e.getBoundingClientRect();
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return r.bottom < innerHeight - 90 && !(hit && (e.contains(hit) || hit.contains(e)) && hit !== document.body);
      }).map((e) => e.getAttribute('aria-label') ?? e.closest('label')?.textContent ?? e.textContent));
    expect(covered).toEqual([]);

    await app.trainFor(1);
    if (small) {
      await app.button('Setup').click();
      const panel = app.dialog('Setup');
      await expect(panel).toBeVisible();
      await panel.getByRole('textbox', { name: 'Batch size', exact: true }).fill('8');
      await panel.getByRole('textbox', { name: 'Batch size', exact: true }).press('Enter');
      await expect.poll(async () => (await app.setup()).batchSize).toBe(8);
      await app.button('Close Setup').click();
      await expect(panel).toBeHidden();
      await app.button('Menu').click();
      await app.dialog('Menu').getByRole('button', { name: 'Saved runs' }).click();
      await expect(app.dialog('Saved runs')).toBeVisible();
      await page.keyboard.press('Escape');
    }
    if (!small) {
      for (const name of ['Data', 'Network', 'Learning'] as const) {
        await app.settings(name);
        const box = (await page.getByRole('region', { name: `${name} settings` }).boundingBox())!;
        expect(box.x, name).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, name).toBeLessThanOrEqual(width);
      }
      await app.closeSettings();
    }
    await app.button('Next point').click();
    await app.button('Trace').click();
    await expect.poll(() => app.get((s) => s.trace !== null)).toBe(true);
    const step = await app.step();
    await app.button('Apply one batch').click();
    await expect.poll(() => app.step()).toBe(step + 1);
    await expect(page.getByText(/^Verified/)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });
}

for (const width of [1180, 1280, 1440, 1600]) {
  test(`[SCR4] ${width}: Experiments and Trace open together leave every control reachable`, async ({ app, page }) => {
    await page.setViewportSize({ width, height: 800 });
    await app.button('Experiments').click();
    await app.button('Next point').click();
    await app.button('Trace').click();
    await expect(app.button('Close trace')).toBeVisible();
    await page.waitForTimeout(300);
    const covered = await page.evaluate(() => [...document.querySelectorAll('.stage button, .stage select, .controls button, .rail button')]
      .filter((e) => {
        const r = e.getBoundingClientRect();
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return r.width > 0 && !(hit && (e.contains(hit) || hit.contains(e)));
      }).map((e) => e.getAttribute('aria-label') ?? e.textContent));
    expect(covered).toEqual([]);
    await app.button('Close trace').click();
    await expect(page.getByTestId('surface')).toBeVisible();
  });
}

test('[SCR2] small-screen menu reaches every tool', async ({ app, page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [name, title] of [['Saved runs', 'Saved runs'], ['Labs', 'Labs'], ['Help and data', 'Help and data']] as const) {
    await app.button('Menu').click();
    await app.dialog('Menu').getByRole('button', { name, exact: true }).click();
    await expect(app.dialog(title)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(app.dialog(title)).toBeHidden();
  }
  await app.button('Menu').click();
  await app.dialog('Menu').getByRole('button', { name: /^Theme/ }).click();
  expect(await app.get((s) => s.prefs.theme)).toBe('light');
  await app.dialog('Menu').getByRole('button', { name: 'Share setup' }).click();
  await expect(page.getByText(/Setup link copied|did not allow copying/)).toBeVisible();
});

test('[SCR3] dialogs never scroll sideways on a 360-pixel phone', async ({ app, page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await app.steps(1);
  await app.saved();
  const wide = () => page.evaluate(() => { const b = document.querySelector('.modal-body')!; return b.scrollWidth - b.clientWidth; });
  for (const name of ['Labs', 'Saved runs', 'Help and data'] as const) {
    await app.button('Menu').click();
    await app.dialog('Menu').getByRole('button', { name, exact: true }).click();
    await expect(app.dialog(name)).toBeVisible();
    expect(await wide(), name).toBeLessThanOrEqual(0);
    if (name === 'Labs') {
      await app.choose('Lab', 'Attention');
      expect(await wide(), 'Attention').toBeLessThanOrEqual(0);
    }
    await page.keyboard.press('Escape');
  }
});
