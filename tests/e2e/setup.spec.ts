import { expect, test } from './app.ts';

test('[RUN1] One small step is exactly one update, even on a double click', async ({ app }) => {
  await app.button('One small step').click();
  await expect.poll(() => app.step()).toBe(1);
  await app.button('One small step').dblclick();
  await expect.poll(() => app.step()).toBe(3);
});

test('[RUN2] One full round ends exactly on an epoch boundary', async ({ app, page }) => {
  await app.steps(2);
  await app.button('One full round').click();
  await expect.poll(() => app.get((s) => [s.frame!.epoch, s.frame!.step])).toEqual([1, 11]);
  await expect(page.getByTestId('readout-epoch')).toHaveText('1');
});

test('[RUN3] controls explain why they are unavailable while training', async ({ app }) => {
  await app.button('Train').click();
  for (const name of ['One small step', 'One full round']) {
    await expect(app.button(name)).toBeDisabled();
    await expect(app.button(name)).toHaveAttribute('title', 'Pause first');
  }
  await app.button('Pause').click();
  await expect(app.button('One small step')).toBeEnabled();
});

test('[RUN4] Start over returns to the first weights and can be undone', async ({ app }) => {
  await expect(app.button('Start over')).toBeDisabled();
  const start = await app.weights();
  await app.steps(2);
  const moved = await app.weights();
  await app.button('Start over').click();
  await expect.poll(() => app.step()).toBe(0);
  expect(await app.weights()).toEqual(start);
  await app.button('Undo').click();
  await expect.poll(() => app.step()).toBe(2);
  expect(await app.weights()).toEqual(moved);
});

for (const [label, id] of [['Moons', 'moons'], ['Corners', 'xor'], ['Rings', 'circles'], ['Blobs', 'blobs'], ['Spirals', 'spirals']] as const) {
  test(`[SET1] pattern ${label}`, async ({ app }) => {
    if (id === 'moons') await app.choose('Pattern', 'Corners');
    await app.choose('Pattern', label);
    await expect.poll(() => app.get((s) => s.frame?.setup.dataset)).toBe(id);
    expect(await app.get((s) => s.data.n)).toBe(240);
  });
}

test('[SET2] shuffle number and Shuffle reach the worker', async ({ app, page }) => {
  await app.field('Shuffle number', '7');
  await expect.poll(() => app.get((s) => s.frame?.setup.seed)).toBe(7);
  await expect(page.getByRole('textbox', { name: 'Shuffle number' })).toHaveValue('7');
  await app.button('Shuffle').click();
  await expect.poll(() => app.get((s) => s.frame?.setup.seed)).not.toBe(7);
});

const FIELDS = [
  ['Number of dots', '400', 'n', 400], ['Messiness', '0.3', 'noise', 0.3], ['Dots for practice', '80', 'trainFrac', 0.8],
  ['Correction size', '0.25', 'lr', 0.25], ['Dots per correction', '5', 'batchSize', 5], ['Smoothing', '0.02', 'l2', 0.02],
] as const;
for (const [label, text, key, value] of FIELDS) {
  test(`[SET3] ${label} number field and slider`, async ({ app }) => {
    await app.field(label, text);
    await expect.poll(async () => (await app.setup())[key]).toBe(value);
    await app.slide(label, 'ArrowRight');
    await expect.poll(async () => (await app.setup())[key]).toBeGreaterThan(value);
    await app.slide(label, 'Home');
    await expect.poll(async () => (await app.setup())[key]).toBeLessThan(value);
  });
}

test('[SET4] invalid numbers explain themselves and change nothing', async ({ app, page }) => {
  const input = page.getByRole('textbox', { name: 'Number of dots', exact: true });
  for (const [text, message] of [['5000', 'Use a value from 40 to 1000'], ['abc', 'Enter a number from 40 to 1000'], ['', 'Enter a number'], ['100.5', 'Use a whole number']] as const) {
    await app.field('Number of dots', text);
    await expect(page.getByRole('alert').filter({ hasText: message })).toBeVisible();
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    expect((await app.setup()).n).toBe(240);
  }
  await input.press('Escape');
  await expect(input).toHaveValue('240');
  await expect(input).toHaveAttribute('aria-invalid', 'false');
});

test('[SET5] add, resize and remove layers within limits', async ({ app, page }) => {
  await app.settings('The network');
  await app.button('More neurons in layer 2').click();
  await expect.poll(async () => (await app.setup()).hidden).toEqual([6, 7]);
  await app.button('Fewer neurons in layer 1').click();
  await expect.poll(async () => (await app.setup()).hidden).toEqual([5, 7]);
  await expect(page.getByTestId('parameters')).toHaveText(String(15 + 42 + 8));
  for (let n = 3; n <= 5; n++) {
    await app.button('Add a layer').click();
    await expect.poll(async () => (await app.setup()).hidden.length).toBe(n);
  }
  await expect(app.button('Add a layer')).toBeDisabled();
  for (let n = 4; n >= 0; n--) {
    await app.button('Remove layer 1').click();
    await expect.poll(async () => (await app.setup()).hidden.length).toBe(n);
  }
  await expect(page.getByText(/it can only draw one straight border/)).toBeVisible();
  await expect(page.getByTestId('parameters')).toHaveText('3');
});

test('[SET6] neuron limits are 1 and 32', async ({ page, app }) => {
  await app.open('./#setup=1&layers=31-2');
  await app.settings('The network');
  await app.button('More neurons in layer 1').click();
  await expect(app.button('More neurons in layer 1')).toBeDisabled();
  await app.button('Fewer neurons in layer 2').click();
  await expect(app.button('Fewer neurons in layer 2')).toBeDisabled();
  await app.button('Fewer neurons in layer 2').click({ force: true });
  await page.waitForTimeout(150);
  expect((await app.setup()).hidden).toEqual([32, 1]);
});

test('[SET7] every activation reaches the worker', async ({ app, page }) => {
  await app.settings('The network');
  for (const [label, id] of [['ReLU', 'relu'], ['Sigmoid', 'sigmoid'], ['Linear', 'linear'], ['Tanh', 'tanh']]) {
    await page.getByLabel('Bend', { exact: true }).selectOption({ label: label! });
    await expect.poll(async () => (await app.setup()).activation).toBe(id);
  }
});

test('[SET8] switching optimizer mid-run clears its memory and marks the chart', async ({ app, page }) => {
  await app.steps(3);
  await app.choose('Method', 'Simple (SGD)');
  await expect.poll(async () => (await app.setup()).optimizer).toBe('sgd');
  expect(await app.step()).toBe(3);
  await app.go('train');
  await expect(page.locator('.chart .event')).toHaveCount(1);
  await app.choose('Method', 'Smart (Adam)');
  await app.follow();
  await expect.poll(() => app.get((s) => s.trace?.adamStep)).toBe(0);
});

test('[SET9] speed limits epochs per second', async ({ app, page }) => {
  const speed = page.getByLabel('Speed');
  const rate = async () => {
    const from = await app.get((s) => s.frame!.epoch);
    await app.button('Train').click();
    await page.waitForTimeout(1500);
    await app.button('Pause').click();
    await expect.poll(() => app.get((s) => s.phase)).toBe('paused');
    return ((await app.get((s) => s.frame!.epoch)) - from) / 1.5;
  };
  await speed.selectOption({ label: 'Slow, easy to follow' });
  expect(await rate()).toBeLessThan(5);
  await speed.selectOption({ label: 'Normal' });
  const steady = await rate();
  expect(steady).toBeGreaterThan(10);
  expect(steady).toBeLessThan(30);
  await speed.selectOption({ label: 'As fast as possible' });
  expect(await rate()).toBeGreaterThan(60);
});

test('[SET10] a structural change after progress asks first and saves the old run', async ({ app, page }) => {
  await app.steps(2);
  const old = await app.get((s) => s.recordId);
  await app.choose('Pattern', 'Corners');
  const ask = app.dialog('Start a new run?');
  await expect(ask).toContainText('Moons → Corners');
  await app.button('Keep this run').click();
  await expect(ask).toBeHidden();
  expect(await app.get((s) => [s.setup.dataset, s.frame!.step])).toEqual(['moons', 2]);
  await expect(page.getByRole('radio', { name: 'Moons' })).toBeChecked();

  await app.slide('Messiness', 'ArrowRight');
  await page.keyboard.press('Escape');
  await expect(ask).toBeHidden();
  await expect(page.getByRole('textbox', { name: 'Messiness', exact: true })).toHaveValue('0.14');

  await app.choose('Pattern', 'Corners');
  await app.button('Save it and start new').dblclick();
  await expect.poll(() => app.get((s) => [s.setup.dataset, s.frame?.step])).toEqual(['xor', 0]);
  expect(await app.get((s) => s.runs.map((r) => [r.id, r.checkpoint.state.step]))).toEqual([[old, 2]]);
});

test('[SET11] changing data while training pauses and asks', async ({ app }) => {
  await app.button('Train').click();
  await app.choose('Pattern', 'Rings');
  await expect(app.dialog('Start a new run?')).toBeVisible();
  await expect.poll(() => app.get((s) => s.phase)).toBe('paused');
});

test('[SET12] the usual settings are one press away', async ({ app }) => {
  await app.settings('How it learns');
  await expect(app.button('Use the usual settings')).toBeDisabled();
  await app.field('Correction size', '0.5');
  await expect.poll(async () => (await app.setup()).lr).toBe(0.5);
  await app.button('Use the usual settings').click();
  await expect.poll(async () => (await app.setup()).lr).toBe(0.01);
});
