import { expect, test } from './app.ts';

test('[J1] train, pause, inspect, trace and apply one verified batch', async ({ app, page }) => {
  await expect(page.getByText('All data stays on this device.')).toBeVisible();
  const first = await app.get((s) => s.frame!.metrics.trainLoss);
  await app.trainFor(4);
  await expect(page.getByText('All data stays on this device.')).toBeHidden();
  expect(await app.get((s) => s.frame!.metrics.trainLoss)).toBeLessThan(first);

  const spot = await app.pointAt(37);
  await page.mouse.click(spot.x, spot.y);
  const chosen = await app.get((s) => s.point);
  expect(chosen).not.toBeNull();
  await expect(page.getByTestId('point-line')).toContainText(`Point ${chosen}`);

  await app.button('Trace').click();
  await expect(page.getByText('Frozen at step')).toBeVisible();
  const frozen = JSON.stringify(await app.weights());
  const step = await app.step();
  for (let i = 0; i < 7; i++) await app.button('Forward').click();
  await expect(page.getByRole('button', { name: /Update/ })).toHaveAttribute('aria-current', 'step');
  expect(JSON.stringify(await app.weights())).toBe(frozen);

  const predicted = await app.get((s) => s.trace!.updates.W.map((l) => l.map((u) => u.next)));
  await app.button('Apply one batch').click();
  await expect(page.getByText(/Verified\. Weight moved .* 67 of 67 parameters match/)).toBeVisible();
  expect(await app.step()).toBe(step + 1);
  expect(await app.weights()).toEqual(predicted);
  expect(await app.get((s) => s.prefs.counters.journeys)).toBe(1);
});

test('[J2] pause freezes every number', async ({ app, page }) => {
  await app.trainFor(3);
  const read = () => Promise.all([app.step(), app.weights(), page.locator('.readouts').innerText()]);
  const before = await read();
  await page.waitForTimeout(700);
  expect(await read()).toEqual(before);
});

test('[J3] the same seed replays the same run', async ({ app }) => {
  await app.steps(3);
  const first = await app.weights();
  await app.button('Reset').click();
  await expect.poll(() => app.step()).toBe(0);
  await app.steps(3);
  expect(await app.weights()).toEqual(first);
});
