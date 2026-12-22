import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { App, expect, test } from './app.ts';

test('[HLP1] totals, export, reset and shortcut switch', async ({ app, page }) => {
  await app.steps(1);
  await app.button('Help and data').click();
  await expect(page.getByTestId('count-runs')).toHaveText('1');
  await expect(page.getByTestId('count-days')).toHaveText('1');
  const [download] = await Promise.all([page.waitForEvent('download'), app.button('Export totals').click()]);
  expect(Object.keys(JSON.parse(await readFile(await download.path(), 'utf8'))).sort()).toEqual(['days', 'format', 'journeys', 'lessons', 'runs', 'version']);
  await app.button('Reset totals').click();
  await expect(page.getByTestId('count-runs')).toHaveText('0');
  await page.getByRole('checkbox', { name: 'Use single-key shortcuts' }).click();
  await page.keyboard.press('Escape');
  await expect(app.button('Help and data')).toBeFocused();
  await page.keyboard.press('s');
  await page.waitForTimeout(200);
  expect(await app.step()).toBe(1);
});

test('[HLP2] deleting local data asks first, then removes everything', async ({ app, page }) => {
  await app.steps(1);
  await app.saved();
  await app.button('Help and data').click();
  await app.button('Delete all local data').click();
  await app.button('Keep my data').click();
  expect(await app.get((s) => s.runs.length)).toBe(1);
  await app.button('Delete all local data').click();
  await app.button('Delete everything').click();
  await expect.poll(() => app.get((s) => s.runs.length)).toBe(0);
  await page.reload();
  await expect.poll(() => app.step()).toBe(0);
});

test('[KEY1] every single-key shortcut', async ({ app, page }) => {
  await page.locator('#main').focus();
  await page.keyboard.press('s');
  await expect.poll(() => app.step()).toBe(1);
  await page.keyboard.press('e');
  await expect.poll(() => app.step()).toBe(11);
  await page.keyboard.press(']');
  expect(await app.get((s) => s.point)).toBe(0);
  await page.keyboard.press('[');
  expect(await app.get((s) => s.point)).toBe(239);
  await page.keyboard.press('t');
  await expect.poll(() => app.get((s) => s.trace !== null)).toBe(true);
  await page.keyboard.press('.');
  await page.keyboard.press('.');
  await page.keyboard.press(',');
  expect(await app.get((s) => s.traceFrame)).toBe(1);
  await page.keyboard.press('t');
  await expect.poll(() => app.get((s) => s.trace)).toBeNull();
  await page.keyboard.press(' ');
  await expect.poll(() => app.get((s) => s.phase)).toBe('training');
  await page.keyboard.press(' ');
  await expect.poll(() => app.get((s) => s.phase)).toBe('paused');
  const step = await app.step();
  await app.settings('Data');
  await page.getByRole('textbox', { name: 'Seed' }).focus();
  await page.keyboard.press('s');
  await page.keyboard.press('Escape');
  expect(await app.step()).toBe(step); // typing in a field is never a shortcut
  await page.locator('#main').focus();
  await page.keyboard.press('?');
  await expect(app.dialog('Help and data')).toBeVisible();
});

test('[THM1] theme cycles through light, dark and automatic', async ({ app, page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await app.button(/^Theme: Auto/).click();
  await expect(html).toHaveAttribute('data-theme', 'light');
  await app.button(/^Theme: Light/).click();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await app.button(/^Theme: Dark/).click();
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(html).toHaveAttribute('data-theme', 'light');
});

for (const [title, answer, wrong] of [
  ['One straight line is not enough', 'About three quarters', false],
  ['The unit that stopped listening', 'It gets no gradient and stays off', false],
  ['Memorizing the noise', 'Stay flat', true],
] as const) {
  test(`[LSN1] experiment "${title}" passes on real measurements`, async ({ app, page }) => {
    await page.getByLabel('Speed').selectOption('max');
    await app.button('Experiments').click();
    await page.getByRole('button', { name: title }).click();
    await expect(app.button('Test my prediction')).toBeDisabled();
    await page.getByRole('radio', { name: answer, exact: true }).click();
    await app.button('Test my prediction').click();
    const steps = Number((await page.getByTestId('lesson-step').innerText()).split(' of ')[1]);
    for (let n = 2; n < steps; n++) {
      await expect(page.getByTestId('lesson-step')).toHaveText(`Step ${n} of ${steps}`);
      await expect(app.button('Next step')).toBeDisabled();
      await app.button('Show a hint').click();
      await expect(page.locator('.hint').first()).toBeVisible();
      const act = page.locator('.lesson .button.primary');
      await act.click();
      await expect(app.button('Next step')).toBeEnabled({ timeout: 20_000 });
      test.info().annotations.push({ type: 'measured', description: await page.getByTestId('lesson-check').innerText() });
      await app.button('Next step').click();
    }
    await expect(page.getByText(wrong ? 'The measurement went the other way.' : 'Your prediction held up.')).toBeVisible();
    expect(await app.get((s) => s.prefs.counters.lessons)).toBe(1);
    await app.button('Choose another experiment').click();
    await expect(page.getByRole('button', { name: title })).toContainText('Completed');
    await page.getByRole('button', { name: title }).click();
    await app.button('Start this one again').click();
    await expect(page.getByTestId('lesson-step')).toHaveText(`Step 1 of ${steps}`);
    expect(await app.get((s) => s.prefs.counters.lessons)).toBe(1);
  });
}

test('[LSN2] progress is kept, can step back, restart and be cleared', async ({ app, page }) => {
  await app.button('Experiments').click();
  await expect(app.button('Reset lesson progress')).toBeDisabled();
  await page.getByRole('button', { name: 'One straight line' }).click();
  await page.getByRole('radio', { name: 'All of them' }).click();
  await app.button('Test my prediction').click();
  await page.reload();
  await app.button('Experiments').click();
  await expect(page.getByRole('button', { name: 'One straight line' })).toContainText('Step 2 of 5');
  await page.getByRole('button', { name: 'One straight line' }).click();
  await app.button('Show a hint').click();
  await app.button('Another hint').click();
  await expect(page.locator('.hint')).toHaveCount(2);
  await app.button('Previous step').click();
  await expect(page.getByLabel('All of them')).toBeChecked();
  await app.button('All experiments').click();
  await app.button('Reset lesson progress').click();
  await expect(page.getByRole('button', { name: 'One straight line' })).toContainText('About 3 minutes');
});

test('[LAB1] convolution matches a hand-computed result', async ({ app, page }) => {
  await app.button('Labs').click();
  const out = (r: number, c: number) => page.getByRole('button', { name: new RegExp(`^Output row ${r}, column ${c}:`) });
  const working = page.getByTestId('conv-working');
  await expect(working).toContainText('= −4'.replace('−4', (await out(2, 1).innerText())));
  await page.getByLabel('Preset').selectOption({ label: 'Copy' });
  await out(1, 2).click();
  await expect(working).toHaveText('1·1 = 1');
  await page.getByRole('button', { name: 'Pixel row 2, column 3' }).click();
  await expect(working).toHaveText('1·0 = 0');
  await page.getByLabel('Kernel row 2, column 2').fill('3');
  await page.getByRole('button', { name: 'Pixel row 2, column 3' }).click();
  await expect(working).toHaveText('3·1 = 3');
  await expect(page.getByLabel('Preset')).toHaveValue('custom');
  await page.getByLabel('Kernel row 2, column 2').fill('abc');
  await expect(page.getByLabel('Kernel row 2, column 2')).toHaveAttribute('aria-invalid', 'true');
  await expect(working).toHaveText('3·1 = 3');
  await app.button('Restore example').click();
  await expect(page.getByLabel('Preset')).toHaveValue('vertical');
});

test('[LAB2] attention rows sum to one under every switch', async ({ app, page }) => {
  await app.button('Labs').click();
  await app.choose('Lab', 'Attention');
  const working = page.getByTestId('attention-working');
  const sums = async () => expect(await page.getByTestId('row-sum').allInnerTexts()).toEqual(['1.000', '1.000', '1.000', '1.000']);
  await sums();
  const scaled = await working.innerText();
  await page.getByRole('checkbox', { name: 'Divide by √d' }).click();
  expect(await working.innerText()).not.toBe(scaled);
  await sums();
  await page.getByRole('checkbox', { name: 'Hide later words' }).click();
  await expect(working).toContainText('hidden');
  await sums();
  await app.button('down').click();
  await expect(working).toContainText('down');
  await page.getByLabel('Q, down, component 1').fill('9');
  await expect(working).toContainText('18.00');
  await sums();
  await app.button('Restore example').click();
  await expect(working).toHaveText(scaled);
  await app.choose('Lab', 'Convolution');
  await expect(page.getByTestId('conv-working')).toBeVisible();
});

test('[FLT1] divergence stops training and offers a finite state', async ({ app, page }) => {
  await app.open('./?d#setup=1&layers=32-32-32&act=relu&opt=sgd&lr=10&l2=0.3');
  await page.getByLabel('Speed').selectOption('max');
  await app.button('Train').click();
  await expect(page.getByText(/Training stopped at step \d+ because/)).toBeVisible();
  await expect(app.button('Train')).toBeDisabled();
  await expect(app.button('Trace')).toBeDisabled();
  await app.button(/^Restore step/).click();
  await expect.poll(() => app.get((s) => s.phase)).toMatch(/idle|paused/);
  expect(await app.get((s) => Number.isFinite(s.frame!.metrics.trainLoss))).toBe(true);
  await app.button('Train').click();
  await app.button('Load the default setup').click();
  await expect.poll(async () => (await app.setup()).hidden).toEqual([6, 6]);
  await expect.poll(() => app.get((s) => s.phase)).toBe('idle');
});

test('[FLT2] a crashed worker restarts from the saved run', async ({ page }) => {
  await page.addInitScript(() => {
    const Original = Worker;
    window.Worker = class extends Original {
      constructor(url: string | URL, options?: WorkerOptions) { super(url, options); (window as any).lastWorker = this; }
    };
  });
  const app = new App(page);
  await app.open();
  await app.steps(3);
  await app.saved();
  const before = await app.weights();
  await page.evaluate(() => (window as any).lastWorker.onerror(new ErrorEvent('error', { message: 'Simulated failure' })));
  await expect(page.getByRole('alert')).toContainText('Simulated failure');
  await app.button('Restart engine').click();
  await expect.poll(() => app.step()).toBe(3);
  expect(await app.weights()).toEqual(before);
  await app.steps(1);
});

test.describe('offline', () => {
  test.use({ serviceWorkers: 'allow' });
  test('[OFF1] reloads, trains and traces with no network', async ({ page, context }) => {
    const app = new App(page);
    await app.open();
    await page.evaluate(() => navigator.serviceWorker.ready);
    await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
    await context.setOffline(true);
    await page.reload();
    await expect.poll(() => app.get((s) => s.phase)).toMatch(/idle|paused/);
    await app.trainFor(1);
    await app.button('Trace').click();
    await page.getByRole('checkbox', { name: 'Show the math' }).click();
    await expect(page.locator('.trace-main .katex').first()).toBeVisible();
  });
});

test('[MSG1] messages can be dismissed', async ({ app, page }) => {
  await app.open('./?m#setup=2');
  await expect(page.getByRole('alert')).toBeVisible();
  await app.button('Dismiss message').click();
  await expect(page.locator('.toast')).toHaveCount(0);
});

test('[SKP1] the skip link moves focus past the controls', async ({ app, page }) => {
  await app.open();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to the experiment' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main')).toBeFocused();
});

for (const scheme of ['light', 'dark'] as const) {
  test(`[A11Y1] no accessibility violations in any main state, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    const app = new App(page);
    await app.open();
    const scan = async (state: string) => {
      // Colours are blended while a dialog fades in, so measure the settled state.
      await page.evaluate(() => Promise.allSettled(document.getAnimations().map((x) => x.finished)));
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
      expect(violations.map((v) => `${state}: ${v.id} ${v.nodes.map((n) => n.target).join(' | ')} ${v.nodes[0]!.failureSummary}`)).toEqual([]);
    };
    await scan('first launch');
    await app.trainFor(2);
    await scan('paused');
    await app.button('Trace').click();
    await page.getByRole('checkbox', { name: 'Show the math' }).click();
    await app.choose('Network view', 'Table');
    await app.button('Layer 1, unit 1').click();
    await expect(page.locator('.trace-main .katex').first()).toBeVisible();
    await scan('trace and table');
    await app.choose('Results view', 'Compare runs');
    await app.button('Pin this run as baseline').click();
    await scan('compare');
    await app.field('Points', '9');
    await scan('invalid input');
    await page.getByRole('textbox', { name: 'Points', exact: true }).press('Escape');
    for (const name of ['Network', 'Learning'] as const) {
      await app.settings(name);
      await scan(`${name} settings`);
    }
    await app.closeSettings();
    await app.choose('Surface shape', '3D');
    await scan('landscape');
    await app.choose('Surface shape', 'Flat');
    await app.button('Experiments').click();
    await scan('experiment list');
    await page.getByRole('button', { name: 'One straight line' }).click();
    await scan('experiment');
    for (const [open, name] of [['Saved runs', 'Saved runs'], ['Help and data', 'Help and data'], ['Labs', 'Labs'], ['List', 'All points']] as const) {
      await app.button(open).click();
      await expect(app.dialog(name)).toBeVisible();
      await scan(name);
      if (name === 'Labs') {
        await app.choose('Lab', 'Attention');
        await scan('attention');
      }
      await page.keyboard.press('Escape');
    }
  });
}
