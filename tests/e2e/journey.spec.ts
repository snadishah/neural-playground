import { App, expect, test } from './app.ts';

test('[INT1] a new visitor is taught from zero, on a network that really learns', async ({ page }) => {
  const app = new App(page);
  await app.open('./');
  const title = page.locator('#intro-title');
  const right = async () => Number((await page.locator('.intro .meter strong').first().innerText()).replace('%', ''));
  await expect(title).toHaveText('Can a computer learn to tell circles from triangles?');
  await expect(app.button('Back')).toBeDisabled();
  await app.button('Next').click();
  await expect(title).toBeFocused();
  await expect(page.locator('.intro-body')).toContainText('It has learned nothing yet');
  await app.button('Next').click();
  const before = await right();
  expect(before).toBeLessThan(65);
  await app.button('Train').click();
  await expect.poll(right, { timeout: 20_000 }).toBeGreaterThan(95);
  if (await app.button('Pause').count()) await app.button('Pause').click();
  await app.button('Next').click();
  await expect(title).toHaveText('The thing that learns is a neural network');
  await app.button('Next').click();
  await expect(page.locator('.intro .meter')).toHaveCount(2);
  await app.button('Next').click();
  // Every one of the four buttons is explained beside itself, and works here.
  for (const about of ['practise, over and over', 'a single correction', 'every practice dot once', 'forget everything']) await expect(page.locator('.explained')).toContainText(about);
  await app.button('Start over').click();
  await expect(page.locator('.tally')).toContainText('0 small steps so far');
  await expect(app.button('Start over')).toBeDisabled();
  await app.button('One small step').click();
  await expect(page.locator('.tally')).toContainText('1 small step so far');
  await app.button('One full round').click();
  await expect(page.locator('.tally')).not.toContainText('1 small step so far');
  await app.button('Next').click();
  await expect(page.locator('.page-list a')).toHaveCount(6);
  await app.button('Back').click();
  await expect(title).toHaveText('Four buttons run everything');
  await app.button(/^Part 7:/).click();
  await app.button('Start training').click();
  await expect(page.getByRole('heading', { name: 'Train', exact: true })).toBeVisible();
  // The practice network never touched the visitor's own.
  expect(await app.step()).toBe(0);
  await page.goto('./?again');
  await expect.poll(() => app.get((s) => s.tab)).toBe('train');
});

test('[INT2] the introduction can be skipped and seen again', async ({ page }) => {
  const app = new App(page);
  await app.open('./');
  await page.keyboard.press('s'); // shortcuts would act out of sight here
  await page.waitForTimeout(150);
  expect(await app.step()).toBe(0);
  await app.button('Skip the introduction').click();
  await expect.poll(() => app.get((s) => s.tab)).toBe('train');
  await app.button('Help').click();
  await app.button('Show me the introduction again').click();
  await expect(page.locator('#intro-title')).toBeVisible();
});

test('[TAB1] every tab opens its page, says what it is for, and works with Back', async ({ app, page }) => {
  for (const [id, title] of [['inside', 'Look inside'], ['why', 'Follow a dot'], ['change', 'Change it'], ['experiments', 'Experiments'], ['compare', 'Compare'], ['train', 'Train']] as const) {
    await app.go(id);
    await expect(page.locator('.page-title')).toHaveText(title);
    await expect(page.locator('.page-intro')).not.toBeEmpty();
    await expect(page.locator('.tabs [aria-current="page"]')).toHaveText(title);
    await expect(page).toHaveTitle(`${title} | Neural Playground`);
  }
  await page.goBack();
  await expect(page.locator('.page-title')).toHaveText('Compare');
});

test('[J1] train, pause, choose a dot, follow it and make one verified change', async ({ app, page }) => {
  await expect(page.getByTestId('now')).toContainText('It knows nothing yet');
  const first = await app.get((s) => s.frame!.metrics.trainLoss);
  await app.trainFor(4);
  await expect(page.getByTestId('now')).not.toContainText('It knows nothing yet');
  expect(await app.get((s) => s.frame!.metrics.trainLoss)).toBeLessThan(first);

  const spot = await app.pointAt(37);
  await page.mouse.click(spot.x, spot.y);
  const chosen = await app.get((s) => s.point);
  expect(chosen).not.toBeNull();
  await expect(page.getByTestId('point-line')).toContainText(`Dot ${chosen} is a`);

  await app.button('See why').click();
  await expect(page.getByText('Step 1 of 8')).toBeVisible();
  const frozen = JSON.stringify(await app.weights());
  const step = await app.step();
  for (let i = 0; i < 7; i++) await app.button('Next').click();
  await expect(app.button('8 Change the line')).toHaveAttribute('aria-current', 'step');
  expect(JSON.stringify(await app.weights())).toBe(frozen);

  const predicted = await app.get((s) => s.trace!.updates.W.map((l) => l.map((u) => u.next)));
  await app.button('Make this change').click();
  await expect(page.getByText(/Done, and it matches\. The line went .* 67 of 67 numbers/)).toBeVisible();
  expect(await app.step()).toBe(step + 1);
  expect(await app.weights()).toEqual(predicted);
  expect(await app.get((s) => s.prefs.counters.journeys)).toBe(1);
});

test('[J2] pause freezes every number', async ({ app, page }) => {
  await app.trainFor(3);
  const read = () => Promise.all([app.step(), app.weights(), page.locator('.scores').innerText()]);
  const before = await read();
  await page.waitForTimeout(700);
  expect(await read()).toEqual(before);
});

test('[J3] the same shuffle number replays the same run', async ({ app }) => {
  await app.steps(3);
  const first = await app.weights();
  await app.button('Start over').click();
  await expect.poll(() => app.step()).toBe(0);
  await app.steps(3);
  expect(await app.weights()).toEqual(first);
});
