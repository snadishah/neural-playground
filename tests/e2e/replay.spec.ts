import { App, expect, test } from './app.ts';

const slider = (app: App) => app.page.getByRole('slider', { name: 'Rewind training' });
const rewound = (app: App) => app.get((s) => s.frame?.rewoundFrom ?? null);

test('[RWD1] rewinding shows the exact weights of that step', async ({ app, page }) => {
  await app.steps(2);
  const second = await app.weights();
  await app.steps(3);
  const newest = await app.weights();
  await slider(app).focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowLeft');
  await expect.poll(() => app.step()).toBe(2);
  expect(await app.weights()).toEqual(second);
  await expect(page.getByTestId('rewind-status')).toHaveText('Showing step 2 of 5');
  await page.keyboard.press('Home');
  await expect.poll(() => app.step()).toBe(0);
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => app.step()).toBe(1);
  await app.button('Back to newest').click();
  await expect.poll(() => rewound(app)).toBeNull();
  expect(await app.weights()).toEqual(newest);
  await expect(page.getByTestId('rewind-status')).toHaveCount(0);
});

test('[RWD2] dragging the chart rewinds, and training from there keeps the longer run', async ({ app, page }) => {
  await app.trainFor(8);
  const [longer, full] = [await app.get((s) => s.recordId), await app.step()];
  const box = (await page.locator('.chart').boundingBox())!;
  await page.mouse.move(box.x + box.width - 40, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + 40, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => rewound(app)).toBe(full);
  const from = await app.step();
  expect(from).toBeGreaterThan(0);
  expect(from).toBeLessThan(full);
  await app.button('Step batch').click();
  await expect.poll(() => app.get((s) => [s.frame!.step, s.frame!.rewoundFrom])).toEqual([from + 1, null]);
  expect(await app.get((s) => s.history.every((p) => p.step <= s.frame!.step))).toBe(true);
  expect(await app.get((s) => s.recordId)).not.toBe(longer);
  await app.button('Open longer run').click();
  await expect.poll(() => app.step()).toBe(full);
  expect(await app.get((s) => s.recordId)).toBe(longer);
});

test('[RWD3] replay plays recorded steps in order and ends on the newest', async ({ app }) => {
  await app.steps(6);
  const newest = await app.weights();
  await app.page.evaluate(() => {
    const seen: number[] = ((window as any).seen = []);
    const watch = () => { const { frame } = window.neuralPlayground!.state; if (frame && seen.at(-1) !== frame.step) seen.push(frame.step); requestAnimationFrame(watch); };
    watch();
  });
  await app.button('Replay training').click();
  await expect.poll(() => app.get((s) => s.replaying)).toBe(false);
  await expect.poll(() => rewound(app)).toBeNull();
  expect(await app.page.evaluate(() => (window as any).seen)).toEqual([6, 0, 1, 2, 3, 4, 5, 6]);
  expect(await app.weights()).toEqual(newest);
  await app.button('Replay training').click();
  await app.button('Stop replay').click();
  await expect(app.button('Replay training')).toBeEnabled();
});

test('[RWD4] rewinding never overwrites the saved run', async ({ app, page }) => {
  await app.steps(4);
  await app.saved();
  await slider(app).focus();
  await page.keyboard.press('Home');
  await expect.poll(() => app.step()).toBe(0);
  await page.waitForTimeout(1200);
  expect(await app.get((s) => s.runs.map((r) => r.checkpoint.state.step))).toEqual([4]);
  await app.choose('Dataset', 'XOR');
  await expect(app.dialog('Start a new run?')).toBeVisible();
  await app.button('Save and start new').click();
  await expect.poll(() => app.get((s) => s.frame?.setup.dataset)).toBe('xor');
  expect(await app.get((s) => s.runs.map((r) => r.checkpoint.state.step))).toEqual([4]);
});

test('[REL1] the landscape turns by drag and keys, and picks the point under the pointer', async ({ app, page }) => {
  await app.trainFor(3);
  await app.choose('Surface shape', '3D');
  const land = page.getByTestId('terrain');
  await expect(land).toBeVisible();
  await page.waitForTimeout(600);
  const look = async () => (await land.screenshot()).toString('base64');
  const home = await look();
  const box = (await land.boundingBox())!;
  const middle = [box.x + box.width / 2, box.y + box.height / 2] as const;
  await page.mouse.move(...middle);
  await page.mouse.down();
  await page.mouse.move(middle[0] + 90, middle[1] - 20, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(80);
  expect(await look()).not.toBe(home);
  expect(await app.get((s) => s.point)).toBeNull(); // a drag is not a click
  await land.focus();
  await page.keyboard.press('0');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowRight');
  // Selecting by click: scan outward until a point is under the pointer.
  let hit = false;
  for (let dy = -60; dy <= 60 && !hit; dy += 12) {
    for (let dx = -80; dx <= 80 && !hit; dx += 16) {
      await page.mouse.click(middle[0] + dx, middle[1] + dy);
      hit = await app.get((s) => s.point !== null);
    }
  }
  expect(hit).toBe(true);
  await page.keyboard.press('Escape');
  expect(await app.get((s) => s.point)).toBeNull();
  await page.keyboard.press('+');
  expect(await app.get((s) => s.view.half)).toBeLessThan(1.8);
  await app.button('Fit all points').click();
  await app.choose('Surface shape', 'Flat');
  await expect(page.getByTestId('surface')).toBeVisible();
});

test('[NET4] pointing at a unit shows its response on the map', async ({ app, page }) => {
  await app.steps(1);
  const map = page.getByTestId('surface');
  const status = page.getByTestId('surface-status');
  const look = async () => (await map.screenshot()).toString('base64');
  const before = await look();
  await page.locator('[data-node="0-2"]').hover();
  await expect(status).toHaveText('Showing only layer 1, unit 3');
  await expect.poll(look).not.toBe(before);
  await page.mouse.move(5, 5);
  await expect(status).toContainText('of 240 correct');
  await expect.poll(look).toBe(before);
});

test('[FLW1] a signal crosses the network when Trace advances, unless motion is reduced', async ({ app, page }) => {
  const pictures = () => page.evaluate(async () => {
    const canvas = document.querySelector<HTMLCanvasElement>('.unit-pictures')!;
    const seen = new Set<string>();
    [...document.querySelectorAll<HTMLElement>('.trace button')].find((b) => b.textContent === 'Forward')!.click();
    const start = performance.now();
    while (performance.now() - start < 500) {
      await new Promise(requestAnimationFrame);
      seen.add(canvas.toDataURL());
    }
    return seen.size;
  });
  await app.button('Trace').click();
  await expect(app.button('Forward')).toBeVisible();
  expect(await pictures()).toBeGreaterThan(3);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForTimeout(100);
  await app.button('Forward').click();
  expect(await pictures()).toBe(1);
});

test('[POP1] setup panels open under their button and give focus back', async ({ app, page }) => {
  const chip = app.button(/^Network /);
  await chip.focus();
  await page.keyboard.press('Enter');
  const panel = page.getByRole('region', { name: 'Network settings' });
  await expect(panel).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(app.button('Fewer units in layer 1')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(chip).toBeFocused();
  await app.settings('Data');
  await app.settings('Learning');
  await expect(page.locator('.popover-panel')).toHaveCount(1);
  await app.closeSettings();
});

test('[TIP1] tips follow the visitor and can be switched off and on', async ({ app, page }) => {
  const tip = page.getByTestId('guide');
  await expect(tip).toContainText('Press Train');
  await app.trainFor(1);
  await expect(tip).toContainText('Click any point');
  await app.button('Next point').click();
  await expect(tip).toContainText('Press Trace');
  await app.button('Hide tips').click();
  await expect(tip).toHaveCount(0);
  await page.reload();
  await expect.poll(() => app.get((s) => s.phase)).toMatch(/idle|paused/);
  await expect(tip).toHaveCount(0);
  await app.button('Help and data').click();
  await page.getByRole('checkbox', { name: 'Show tips along the top' }).click();
  await page.keyboard.press('Escape');
  await expect(tip).toBeVisible();
});

test('[MTH1] plain words come first and the math is one click away', async ({ app, page }) => {
  await app.button('Trace').click();
  await expect(page.getByTestId('trace-plain')).toContainText('goes in as two numbers');
  await expect(page.locator('.trace .equation')).toHaveCount(0);
  await page.getByRole('checkbox', { name: 'Show the math' }).click();
  await expect(page.locator('.trace .equation')).toHaveCount(2);
  await app.button('Close trace panel').click();
  expect(await app.get((s) => [s.trace, s.prefs.math])).toEqual([null, true]);
});
