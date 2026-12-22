import { expect, test } from './app.ts';

test('[RUN1] Step batch is exactly one update, even on a double click', async ({ app }) => {
  await app.button('Step batch').click();
  await expect.poll(() => app.step()).toBe(1);
  await app.button('Step batch').dblclick();
  await expect.poll(() => app.step()).toBe(3);
});

test('[RUN2] Step epoch ends exactly on an epoch boundary', async ({ app, page }) => {
  await app.steps(2);
  await app.button('Step epoch').click();
  await expect.poll(() => app.get((s) => [s.frame!.epoch, s.frame!.step])).toEqual([1, 11]);
  await expect(page.getByTestId('readout-epoch')).toHaveText('1.0');
});

test('[RUN3] controls explain why they are unavailable while training', async ({ app }) => {
  await app.button('Train').click();
  for (const name of ['Step batch', 'Step epoch']) {
    await expect(app.button(name)).toBeDisabled();
    await expect(app.button(name)).toHaveAttribute('title', 'Pause first');
  }
  await app.button('Pause').click();
  await expect(app.button('Step batch')).toBeEnabled();
});

test('[RUN4] Reset returns to seeded weights and can be undone', async ({ app }) => {
  await expect(app.button('Reset')).toBeDisabled();
  const start = await app.weights();
  await app.steps(2);
  const moved = await app.weights();
  await app.button('Reset').click();
  await expect.poll(() => app.step()).toBe(0);
  expect(await app.weights()).toEqual(start);
  await app.button('Undo reset').click();
  await expect.poll(() => app.step()).toBe(2);
  expect(await app.weights()).toEqual(moved);
});

for (const [label, id] of [['Moons', 'moons'], ['XOR', 'xor'], ['Circles', 'circles'], ['Blobs', 'blobs'], ['Spirals', 'spirals']] as const) {
  test(`[SET1] dataset ${label}`, async ({ app }) => {
    if (id === 'moons') await app.choose('Dataset', 'XOR');
    await app.choose('Dataset', label);
    await expect.poll(() => app.get((s) => s.frame?.setup.dataset)).toBe(id);
    expect(await app.get((s) => s.data.n)).toBe(240);
  });
}

test('[SET2] seed field and random seed reach the worker', async ({ app, page }) => {
  await app.field('Seed', '7');
  await expect.poll(() => app.get((s) => s.frame?.setup.seed)).toBe(7);
  await expect(page.getByRole('textbox', { name: 'Seed' })).toHaveValue('7');
  await app.button('Random seed').click();
  await expect.poll(() => app.get((s) => s.frame?.setup.seed)).not.toBe(7);
});

const FIELDS = [
  ['Points', '400', 'n', 400], ['Noise', '0.3', 'noise', 0.3], ['Training share', '80', 'trainFrac', 0.8],
  ['Learning rate', '0.25', 'lr', 0.25], ['Batch size', '5', 'batchSize', 5], ['L2 penalty', '0.02', 'l2', 0.02],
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
  const input = page.getByRole('textbox', { name: 'Points', exact: true });
  for (const [text, message] of [['5000', 'Use a value from 40 to 1000'], ['abc', 'Enter a number from 40 to 1000'], ['', 'Enter a number'], ['100.5', 'Use a whole number']] as const) {
    await app.field('Points', text);
    await expect(page.getByRole('alert').filter({ hasText: message })).toBeVisible();
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    expect((await app.setup()).n).toBe(240);
  }
  await input.press('Escape');
  await expect(input).toHaveValue('240');
  await expect(input).toHaveAttribute('aria-invalid', 'false');
});

test('[SET5] add, resize and remove layers within limits', async ({ app, page }) => {
  await app.settings('Network');
  await app.button('More units in layer 2').click();
  await expect.poll(async () => (await app.setup()).hidden).toEqual([6, 7]);
  await app.button('Fewer units in layer 1').click();
  await expect.poll(async () => (await app.setup()).hidden).toEqual([5, 7]);
  await expect(page.getByTestId('parameters')).toHaveText(String(15 + 42 + 8));
  for (let n = 3; n <= 5; n++) {
    await app.button('Add layer').click();
    await expect.poll(async () => (await app.setup()).hidden.length).toBe(n);
  }
  await expect(app.button('Add layer')).toBeDisabled();
  for (let n = 4; n >= 0; n--) {
    await app.button('Remove layer 1').click();
    await expect.poll(async () => (await app.setup()).hidden.length).toBe(n);
  }
  await expect(page.getByText(/This is a linear classifier/)).toBeVisible();
  await expect(page.getByTestId('parameters')).toHaveText('3');
});

test('[SET6] unit limits are 1 and 32', async ({ page, app }) => {
  await app.open('./#setup=1&layers=31-2');
  await app.settings('Network');
  await app.button('More units in layer 1').click();
  await expect(app.button('More units in layer 1')).toBeDisabled();
  await app.button('Fewer units in layer 2').click();
  await expect(app.button('Fewer units in layer 2')).toBeDisabled();
  await app.button('Fewer units in layer 2').click({ force: true });
  await page.waitForTimeout(150);
  expect((await app.setup()).hidden).toEqual([32, 1]);
});

test('[SET7] every activation reaches the worker', async ({ app, page }) => {
  await app.settings('Network');
  for (const [label, id] of [['ReLU', 'relu'], ['Sigmoid', 'sigmoid'], ['Linear', 'linear'], ['Tanh', 'tanh']]) {
    await page.getByLabel('Activation', { exact: true }).selectOption({ label: label! });
    await expect.poll(async () => (await app.setup()).activation).toBe(id);
  }
});

test('[SET8] switching optimizer mid-run clears its memory and marks the chart', async ({ app, page }) => {
  await app.steps(3);
  await app.choose('Optimizer', 'SGD');
  await expect.poll(async () => (await app.setup()).optimizer).toBe('sgd');
  expect(await app.step()).toBe(3);
  await expect(page.locator('.chart .event')).toHaveCount(1);
  await app.choose('Optimizer', 'Adam');
  await app.closeSettings();
  await app.button('Trace').click();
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
  await speed.selectOption({ label: 'Slow, 3 epochs/s' });
  expect(await rate()).toBeLessThan(5);
  await speed.selectOption({ label: 'Steady, 20 epochs/s' });
  const steady = await rate();
  expect(steady).toBeGreaterThan(10);
  expect(steady).toBeLessThan(30);
  await speed.selectOption({ label: 'Full speed' });
  expect(await rate()).toBeGreaterThan(60);
});

test('[SET10] a structural change after progress asks first and saves the old run', async ({ app, page }) => {
  await app.steps(2);
  const old = await app.get((s) => s.recordId);
  await app.choose('Dataset', 'XOR');
  const ask = app.dialog('Start a new run?');
  await expect(ask).toContainText('Moons → XOR');
  await app.button('Keep current run').click();
  await expect(ask).toBeHidden();
  expect(await app.get((s) => [s.setup.dataset, s.frame!.step])).toEqual(['moons', 2]);
  await expect(page.getByRole('radio', { name: 'Moons' })).toBeChecked();

  await app.slide('Noise', 'ArrowRight');
  await page.keyboard.press('Escape');
  await expect(ask).toBeHidden();
  await expect(page.getByRole('textbox', { name: 'Noise', exact: true })).toHaveValue('0.14');

  await app.choose('Dataset', 'XOR');
  await app.button('Save and start new').dblclick();
  await expect.poll(() => app.get((s) => [s.setup.dataset, s.frame?.step])).toEqual(['xor', 0]);
  expect(await app.get((s) => s.runs.map((r) => [r.id, r.checkpoint.state.step]))).toEqual([[old, 2]]);
});

test('[SET11] changing data while training pauses and asks', async ({ app }) => {
  await app.button('Train').click();
  await app.choose('Dataset', 'Circles');
  await expect(app.dialog('Start a new run?')).toBeVisible();
  await expect.poll(() => app.get((s) => s.phase)).toBe('paused');
});
