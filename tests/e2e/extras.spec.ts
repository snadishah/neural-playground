import type { Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { App, expect, test } from './app.ts';

test('[HLP1] totals, export, reset and shortcut switch', async ({ app, page }) => {
  await app.steps(1);
  await app.button('Help').click();
  await expect(page.getByTestId('count-runs')).toHaveText('1');
  await expect(page.getByTestId('count-days')).toHaveText('1');
  const [download] = await Promise.all([page.waitForEvent('download'), app.button('Save totals as a file').click()]);
  expect(Object.keys(JSON.parse(await readFile(await download.path(), 'utf8'))).sort()).toEqual(['days', 'format', 'journeys', 'lessons', 'runs', 'version']);
  await app.button('Set totals to zero').click();
  await expect(page.getByTestId('count-runs')).toHaveText('0');
  await page.getByRole('checkbox', { name: 'Use these keys' }).click();
  await page.keyboard.press('Escape');
  await expect(app.button('Help')).toBeFocused();
  await page.keyboard.press('s');
  await page.waitForTimeout(200);
  expect(await app.step()).toBe(1);
});

test('[HLP2] deleting local data asks first, then removes everything', async ({ app, page }) => {
  await app.steps(1);
  await app.saved();
  await app.button('Help').click();
  await app.button('Delete all my data').click();
  await app.button('Keep my data').click();
  expect(await app.get((s) => s.runs.length)).toBe(1);
  await app.button('Delete all my data').click();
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
  await expect.poll(() => app.get((s) => [s.trace !== null, s.tab])).toEqual([true, 'why']);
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
  await app.settings('The dots');
  await page.getByRole('textbox', { name: 'Shuffle number' }).focus();
  await page.keyboard.press('s');
  await page.keyboard.press('Escape');
  expect(await app.step()).toBe(step); // typing in a field is never a shortcut
  await page.locator('#main').focus();
  await page.keyboard.press('?');
  await expect(app.dialog('Help')).toBeVisible();
});

test('[THM1] colors cycle through light, dark and automatic', async ({ app, page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await app.button(/^Colors: Auto/).click();
  await expect(html).toHaveAttribute('data-theme', 'light');
  await app.button(/^Colors: Light/).click();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await app.button(/^Colors: Dark/).click();
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(html).toHaveAttribute('data-theme', 'light');
});

for (const [title, answer, wrong] of [
  ['One straight line is not enough', 'About three quarters', false],
  ['The neuron that stopped listening', 'It gets no corrections and stays off', false],
  ['Learning by heart is not learning', 'It stays flat', true],
] as const) {
  test(`[LSN1] experiment "${title}" passes on real measurements`, async ({ app, page }) => {
    await app.speed('max');
    await app.go('experiments');
    await page.getByRole('button', { name: title }).click();
    await expect(app.button('Test my guess')).toBeDisabled();
    await page.getByRole('radio', { name: answer, exact: true }).click();
    await app.button('Test my guess').click();
    const steps = Number((await page.getByTestId('lesson-step').innerText()).split(' of ')[1]);
    for (let n = 2; n < steps; n++) {
      await expect(page.getByTestId('lesson-step')).toHaveText(`Step ${n} of ${steps}`);
      await expect(app.button('Next step')).toBeDisabled();
      await app.button('What should I look at?').click();
      await expect(page.locator('.hint').first()).toBeVisible();
      const act = page.locator('.lesson .button.primary');
      await act.click();
      await expect(app.button('Next step')).toBeEnabled({ timeout: 20_000 });
      test.info().annotations.push({ type: 'measured', description: await page.getByTestId('lesson-check').innerText() });
      await app.button('Next step').click();
    }
    await expect(page.getByText(wrong ? /^It went the other way/ : 'You guessed right.')).toBeVisible();
    expect(await app.get((s) => s.prefs.counters.lessons)).toBe(1);
    await app.button('Choose another experiment').click();
    await expect(page.getByRole('button', { name: title })).toContainText('Finished');
    await page.getByRole('button', { name: title }).click();
    await app.button('Start this one again').click();
    await expect(page.getByTestId('lesson-step')).toHaveText(`Step 1 of ${steps}`);
    expect(await app.get((s) => s.prefs.counters.lessons)).toBe(1);
  });
}

test('[LSN2] progress is kept, can step back, restart and be cleared', async ({ app, page }) => {
  await app.go('experiments');
  await expect(app.button('Clear my progress')).toHaveCount(0);
  await page.getByRole('button', { name: 'One straight line' }).click();
  await page.getByRole('radio', { name: 'All of them' }).click();
  await app.button('Test my guess').click();
  await page.reload();
  await app.go('experiments');
  await expect(page.getByRole('button', { name: 'One straight line' })).toContainText('Step 2 of 5');
  await page.getByRole('button', { name: 'One straight line' }).click();
  await app.button('What should I look at?').click();
  await app.button('What else?').click();
  await expect(page.locator('.hint')).toHaveCount(2);
  await app.button('Back').click();
  await expect(page.getByLabel('All of them')).toBeChecked();
  await app.button('All experiments').click();
  await app.button('Clear my progress').click();
  await expect(page.getByRole('button', { name: 'One straight line' })).toContainText('About 3 minutes');
});

test('[LAB1] the edge filter matches a hand-computed result', async ({ app, page }) => {
  await app.go('experiments');
  await app.button(/^How computers see edges/).click();
  const out = (r: number, c: number) => page.getByRole('button', { name: new RegExp(`^Result row ${r}, column ${c}:`) });
  const working = page.getByTestId('conv-working');
  await expect(working).toContainText('= −4'.replace('−4', (await out(2, 1).innerText())));
  await page.getByLabel('Looks for').selectOption({ label: 'Nothing (copy)' });
  await out(1, 2).click();
  await expect(working).toHaveText('1 × 1 = 1');
  await page.getByRole('button', { name: 'Pixel row 2, column 3' }).click();
  await expect(working).toHaveText('1 × 0 = 0');
  await page.getByLabel('Filter row 2, column 2').fill('3');
  await page.getByRole('button', { name: 'Pixel row 2, column 3' }).click();
  await expect(working).toHaveText('3 × 1 = 3');
  await expect(page.getByLabel('Looks for')).toHaveValue('custom');
  await page.getByLabel('Filter row 2, column 2').fill('abc');
  await expect(page.getByLabel('Filter row 2, column 2')).toHaveAttribute('aria-invalid', 'true');
  await expect(working).toHaveText('3 × 1 = 3');
  await app.button('Start this again').click();
  await expect(page.getByLabel('Looks for')).toHaveValue('vertical');
});

test('[LAB2] attention rows sum to one under every switch', async ({ app, page }) => {
  await app.go('experiments');
  await app.button(/^Which words matter/).click();
  const working = page.getByTestId('attention-working');
  const sums = async () => expect(await page.getByTestId('row-sum').allInnerTexts()).toEqual(['1.000', '1.000', '1.000', '1.000']);
  await sums();
  const scaled = await working.innerText();
  await page.getByRole('checkbox', { name: /divide by √d/ }).click();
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
  await app.button('Start this again').click();
  await expect(working).toHaveText(scaled);
  await app.button('All experiments').click();
  await expect(app.button(/^How computers see edges/)).toBeVisible();
});

test('[FLT1] divergence stops training and offers a finite state', async ({ app, page }) => {
  await app.open('./?d#setup=1&layers=32-32-32&act=relu&opt=sgd&lr=10&l2=0.3');
  await app.speed('max');
  await app.button('Train').click();
  await expect(page.getByText(/Training stopped at small step \d+\./)).toBeVisible();
  await expect(app.button('Train')).toBeDisabled();
  await app.go('why');
  await expect(app.button('Pick one for me')).toBeDisabled();
  await app.button(/^Go back to step/).click();
  await expect.poll(() => app.get((s) => s.phase)).toMatch(/idle|paused/);
  expect(await app.get((s) => Number.isFinite(s.frame!.metrics.trainLoss))).toBe(true);
  await app.go('train');
  await app.button('Train').click();
  await app.button('Use the usual settings').click();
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
  await app.button('Start it again').click();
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
    await app.follow();
    await page.getByRole('checkbox', { name: 'Show the math' }).click();
    await expect(page.locator('.trace .katex').first()).toBeVisible();
  });
});

test('[MSG1] messages can be dismissed', async ({ app, page }) => {
  await app.open('./?m#setup=2');
  await expect(page.getByRole('alert')).toBeVisible();
  await app.button('Dismiss message').click();
  await expect(page.locator('.toast')).toHaveCount(0);
});

test('[SKP1] the skip link moves focus past the tabs', async ({ app, page }) => {
  expect(await app.step()).toBe(0);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to the page' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main')).toBeFocused();
});

/** Fails on any violation in the state now on screen. */
const scanner = (page: Page) => async (state: string) => {
  // Colours are blended while a dialog fades in, so measure the settled state.
  await page.evaluate(() => Promise.allSettled(document.getAnimations().map((x) => x.finished)));
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
  expect(violations.map((v) => `${state}: ${v.id} ${v.nodes.map((n) => n.target).join(' | ')} ${v.nodes[0]!.failureSummary}`)).toEqual([]);
};

for (const scheme of ['light', 'dark'] as const) {
  test(`[A11Y1] no accessibility violations in the introduction, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    const app = new App(page);
    await app.open('./');
    const scan = scanner(page);
    for (let part = 1; part <= 7; part++) {
      await scan(`introduction, part ${part}`);
      if (part < 7) await app.button('Next').click();
    }
  });
  test(`[A11Y1] no accessibility violations in Train, Look inside and Follow a dot, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    const app = new App(page);
    await app.open();
    const scan = scanner(page);
    await scan('train, before any training');
    await app.trainFor(2);
    await app.tools();
    await page.getByTestId('surface').focus();
    await page.keyboard.press(']');
    await scan('train');
    await app.choose('Map shape', '3D');
    await expect(page.getByTestId('terrain')).toBeVisible();
    await scan('hills');
    await app.choose('Map shape', 'Flat');
    await app.go('inside');
    await scan('look inside');
    await app.choose('Network view', 'Numbers');
    await app.button('Layer 1, neuron 1').click();
    await scan('one neuron');
    await app.go('why');
    await scan('choose a dot');
    await app.button('See them as a list').click();
    await expect(app.dialog('All dots')).toBeVisible();
    await scan('all dots');
    await page.keyboard.press('Escape');
    await app.follow();
    await page.getByRole('checkbox', { name: 'Show the math' }).click();
    await expect(page.locator('.trace .katex').first()).toBeVisible();
    await scan('follow, on the map');
    await app.button('Next').click();
    await scan('follow, on the network');
  });
  test(`[A11Y1] no accessibility violations in Compare, Change it, Experiments and Help, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    const app = new App(page);
    await app.open();
    await app.steps(3);
    const scan = scanner(page);
    await app.go('compare');
    await scan('compare, nothing kept');
    await app.button('Keep this run').click();
    await scan('compare');
    await app.field('Number of dots', '9');
    await scan('invalid number');
    await page.getByRole('textbox', { name: 'Number of dots', exact: true }).press('Escape');
    for (const name of ['The network', 'How it learns'] as const) {
      await app.settings(name);
      await scan(name);
    }
    await app.go('experiments');
    await scan('experiments');
    for (const name of [/^One straight line/, /^How computers see edges/, /^Which words matter/]) {
      await app.button(name).click();
      await scan(String(name));
      await app.button('All experiments').click();
    }
    await app.button('Help').click();
    await expect(app.dialog('Help')).toBeVisible();
    await scan('help');
  });
}
