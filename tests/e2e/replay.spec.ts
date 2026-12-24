import { App, expect, test } from './app.ts';

const slider = (app: App) => app.page.getByRole('slider', { name: 'Go back in time' });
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
  await expect(page.getByTestId('rewind-status')).toHaveText('Showing small step 2 of 5');
  await page.keyboard.press('Home');
  await expect.poll(() => app.step()).toBe(0);
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => app.step()).toBe(1);
  await app.button('Back to now').click();
  await expect.poll(() => rewound(app)).toBeNull();
  expect(await app.weights()).toEqual(newest);
  await expect(page.getByTestId('rewind-status')).toHaveCount(0);
});

test('[RWD2] dragging the chart rewinds, and training from there keeps the longer run', async ({ app, page }) => {
  await app.trainFor(8);
  const [longer, full] = [await app.get((s) => s.recordId), await app.step()];
  await page.locator('.chart').scrollIntoViewIfNeeded();
  const box = (await page.locator('.chart').boundingBox())!;
  await page.mouse.move(box.x + box.width - 40, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + 40, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => rewound(app)).toBe(full);
  const from = await app.step();
  expect(from).toBeGreaterThan(0);
  expect(from).toBeLessThan(full);
  await app.button('One small step').click();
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
  await app.button('Play it back').click();
  await expect.poll(() => app.get((s) => s.replaying)).toBe(false);
  await expect.poll(() => rewound(app)).toBeNull();
  expect(await app.page.evaluate(() => (window as any).seen)).toEqual([6, 0, 1, 2, 3, 4, 5, 6]);
  expect(await app.weights()).toEqual(newest);
  await app.button('Play it back').click();
  await app.button('Stop replay').click();
  await expect(app.button('Play it back')).toBeEnabled();
});

test('[RWD4] rewinding never overwrites the saved run', async ({ app, page }) => {
  await app.steps(4);
  await app.saved();
  await slider(app).focus();
  await page.keyboard.press('Home');
  await expect.poll(() => app.step()).toBe(0);
  await page.waitForTimeout(1200);
  expect(await app.get((s) => s.runs.map((r) => r.checkpoint.state.step))).toEqual([4]);
  await app.choose('Pattern', 'Corners');
  await expect(app.dialog('Start a new run?')).toBeVisible();
  await app.button('Save it and start new').click();
  await expect.poll(() => app.get((s) => s.frame?.setup.dataset)).toBe('xor');
  expect(await app.get((s) => s.runs.map((r) => r.checkpoint.state.step))).toEqual([4]);
});

test('[REL1] the landscape turns by drag and keys, and picks the point under the pointer', async ({ app, page }) => {
  await app.trainFor(3);
  await app.choose('Map shape', '3D');
  const land = page.getByTestId('terrain');
  await expect(land).toBeVisible();
  await land.scrollIntoViewIfNeeded();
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
  await app.button('Fit all dots').click();
  await app.choose('Map shape', 'Flat');
  await expect(page.getByTestId('surface')).toBeVisible();
});

test('[NET4] pointing at a neuron shows what it says on the map', async ({ app, page }) => {
  await app.steps(1);
  await app.go('inside');
  const map = page.getByTestId('surface');
  const status = page.getByTestId('surface-status');
  const look = async () => (await map.screenshot()).toString('base64');
  const before = await look();
  await page.locator('[data-node="0-2"]').hover();
  await expect(status).toHaveText('What layer 1, neuron 3 says about every place');
  await expect.poll(look).not.toBe(before);
  await page.mouse.move(5, 5);
  await expect(status).toContainText('of 240 dots right');
  await expect.poll(look).toBe(before);
});

test('[FLW1] a signal crosses the network when a dot is followed, unless motion is reduced', async ({ app, page }) => {
  const pictures = () => page.evaluate(async () => {
    const canvas = document.querySelector<HTMLCanvasElement>('.unit-pictures')!;
    const seen = new Set<string>();
    [...document.querySelectorAll<HTMLElement>('.trace button')].find((b) => b.textContent === 'Next')!.click();
    const start = performance.now();
    while (performance.now() - start < 500) {
      await new Promise(requestAnimationFrame);
      seen.add(canvas.toDataURL());
    }
    return seen.size;
  });
  await app.follow();
  await app.button('5 How wrong was it?').click(); // the next step sends the blame back through the network
  await expect(page.locator('.unit-pictures')).toBeVisible();
  await page.waitForTimeout(400);
  expect(await pictures()).toBeGreaterThan(3);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await app.button('5 How wrong was it?').click();
  await page.waitForTimeout(100);
  expect(await pictures()).toBe(1);
});


test('[TIP1] the line above Train says what to do next', async ({ app, page }) => {
  const now = page.getByTestId('now');
  await expect(now).toContainText('Press Train');
  await app.button('Train').click();
  await expect(now).toContainText('then press Pause');
  await app.button('Pause').click();
  await expect(now).toContainText(/mistakes|memorized|learned the pattern/);
  await slider(app).focus();
  await page.keyboard.press('Home');
  await expect(now).toContainText('You went back in time');
});

test('[MTH1] plain words come first and the math is one click away', async ({ app, page }) => {
  await app.follow();
  await expect(page.getByTestId('trace-plain')).toContainText('goes in as two numbers');
  await expect(page.locator('.trace .equation')).toHaveCount(0);
  await page.getByRole('checkbox', { name: 'Show the math' }).click();
  await expect(page.locator('.trace .equation')).toHaveCount(2);
  await app.button('Choose another dot').click();
  expect(await app.get((s) => [s.trace, s.prefs.math])).toEqual([null, true]);
});

test('[RWD5] going back to the very beginning and training on keeps the longer run', async ({ app, page }) => {
  await app.steps(4);
  await slider(app).focus();
  await page.keyboard.press('Home'); // at once, before the pause has had time to save by itself
  await expect.poll(() => app.get((s) => [s.frame?.step, s.frame?.rewoundFrom])).toEqual([0, 4]);
  await app.button('One small step').click();
  await app.button('Open longer run').click();
  await expect.poll(() => app.step()).toBe(4);
});
