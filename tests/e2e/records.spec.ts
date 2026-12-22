import { readFile } from 'node:fs/promises';
import { App, expect, test } from './app.ts';

test('[CMP1] pin, change one variable, compare on shared axes', async ({ app, page }) => {
  await app.choose('Results view', 'Compare runs');
  await expect(app.button('Pin this run as baseline')).toBeDisabled();
  await app.choose('Results view', 'Learning curve');
  await app.trainFor(3);
  await app.choose('Results view', 'Compare runs');
  await app.button('Pin this run as baseline').click();
  await expect(page.getByText('both runs follow the same path')).toBeVisible();
  await app.field('Batch size', '4');
  await app.button('Reset').click();
  await app.trainFor(3);
  const diff = page.locator('.compare-diff');
  await expect(diff.locator('li')).toHaveCount(1);
  await expect(diff).toContainText('16 → 4');
  await expect(page.locator('.compare-table tbody tr')).toHaveCount(4);
  await expect(page.getByRole('img', { name: /boundary/ })).toHaveCount(2);
  await app.choose('Results view', 'Learning curve');
  await expect(page.locator('.chart path.curve.baseline')).toHaveCount(2);
  await page.locator('.chart-side').getByRole('checkbox', { name: 'Baseline' }).click();
  await expect(page.locator('.chart path.curve.baseline')).toHaveCount(0);

  await app.field('Seed', '9');
  await app.button('Save and start new').click();
  await expect.poll(() => app.step()).toBe(0);
  await app.choose('Results view', 'Compare runs');
  await expect(diff).toContainText('The data or split differs');
  await expect(diff.locator('li')).toHaveCount(2);
  await app.steps(1);
  await app.button('Pin current').click();
  await expect(page.getByText('both runs follow the same path')).toBeVisible();
  await app.button('Unpin').click();
  expect(await app.get((s) => s.baseline)).toBeNull();
  await app.button('Choose a saved run').click();
  await expect(app.dialog('Saved runs')).toBeVisible();
});

test('[RNS1] saved runs: open, pin and delete hit the right record', async ({ app, page }) => {
  for (const seed of ['1', '2', '3']) {
    await app.field('Seed', seed);
    if (seed !== '1') await app.button('Save and start new').click();
    await expect.poll(() => app.get((s) => [s.frame?.setup.seed, s.frame?.step])).toEqual([Number(seed), 0]);
    await app.steps(Number(seed));
    await app.saved();
  }
  const dialog = app.dialog('Saved runs');
  const rows = dialog.locator('.runs li');
  const seedNow = () => app.get((s) => [s.frame?.setup.seed, s.frame?.step]);
  for (const [index, seed] of [[0, 3], [1, 2], [2, 1]] as const) { // newest first
    await app.button('Saved runs').click();
    await expect(rows).toHaveCount(3);
    const row = dialog.locator('li', { hasText: `Seed ${seed},` });
    if (index === 0) expect(await rows.first().innerText()).toContain('Seed 3');
    await row.getByRole('button', { name: /^Open/ }).click();
    await expect(dialog).toBeHidden();
    await expect.poll(seedNow).toEqual([seed, seed]);
  }
  await app.button('Saved runs').click();
  await dialog.locator('li', { hasText: 'Seed 2,' }).getByRole('button', { name: /^Pin/ }).click();
  await expect.poll(() => app.get((s) => s.baseline?.checkpoint.state.setup.seed)).toBe(2);
  await expect(dialog.locator('li', { hasText: 'Seed 2,' })).toContainText('Baseline');
  await dialog.locator('li', { hasText: 'Seed 2,' }).getByRole('button', { name: /^Delete/ }).click();
  await expect(rows).toHaveCount(2);
  expect(await app.get((s) => [s.baseline, s.runs.map((r) => r.checkpoint.state.setup.seed).sort()])).toEqual([null, [1, 3]]);
  await dialog.getByRole('button', { name: 'Close Saved runs' }).click();
  await app.button('Undo delete').click();
  await expect.poll(() => app.get((s) => s.runs.length)).toBe(3);
  expect(await app.get((s) => s.baseline?.checkpoint.state.setup.seed)).toBe(2);
  await expect(page.getByText('Deleted')).toHaveCount(0);
});

test('[RNS2] export, import and continue bit for bit', async ({ app, page }, info) => {
  await app.steps(5);
  await app.button('Saved runs').click();
  const [download] = await Promise.all([page.waitForEvent('download'), app.button('Export current').click()]);
  expect(download.suggestedFilename()).toBe('neural-playground-moons-seed42-step5.json');
  const path = info.outputPath('run.json');
  await download.saveAs(path);
  const file = JSON.parse(await readFile(path, 'utf8'));
  expect(file).toMatchObject({ format: 'neural-playground/checkpoint', version: 2, state: { step: 5, cursor: 80 } });
  expect(file.state.weights).toEqual(await app.weights());
  expect(file.state.moments.t).toBe(5);
  await page.keyboard.press('Escape');
  await app.steps(4);
  const expected = await app.weights();

  await app.saved();
  await app.button('Saved runs').click();
  const [again] = await Promise.all([page.waitForEvent('download'), app.button(/^Export Two moons/).click()]);
  expect(JSON.parse(await readFile(await again.path(), 'utf8')).state.step).toBe(9);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), app.button('Import checkpoint').click()]);
  await chooser.setFiles(path);
  await expect(page.getByText('Imported run.json at step 5.')).toBeVisible();
  await expect.poll(() => app.step()).toBe(5);
  await app.steps(4);
  expect(await app.weights()).toEqual(expected);
});

test('[RNS3] malformed files are refused and the run is untouched', async ({ app, page }) => {
  await app.steps(2);
  const before = await app.weights();
  await app.button('Saved runs').click();
  const input = page.getByLabel('Checkpoint file');
  for (const [name, body, message] of [
    ['notes.json', '{oops', 'not valid JSON'],
    ['other.json', '{"format":"x"}', 'not a Neural Playground checkpoint'],
    ['future.json', '{"format":"neural-playground/checkpoint","version":50}', 'uses format 50'],
    ['script.json', 'alert(1)', 'not valid JSON'],
    ['huge.json', 'x'.repeat(5_100_000), 'larger than 5 MB'],
  ] as const) {
    await input.setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(body) });
    await expect(page.getByRole('alert')).toContainText(message);
    await app.button('Dismiss message').click();
    await expect(app.dialog('Saved runs')).toBeVisible(); // dismissing the message leaves the dialog open
  }
  expect(await app.weights()).toEqual(before);
});

test('[PER1] the last run, baseline and theme survive a reload', async ({ app, page }) => {
  await app.trainFor(2);
  await app.choose('Results view', 'Compare runs');
  await app.button('Pin this run as baseline').click();
  await app.saved();
  const before = [await app.step(), await app.weights()];
  await app.button(/^Theme/).click();
  await app.button(/^Theme/).click();
  await page.reload();
  await expect.poll(() => app.step()).toBe(before[0]);
  expect(await app.weights()).toEqual(before[1]);
  await expect(page.getByText('Continued from your last run')).toBeVisible();
  expect(await app.get((s) => s.baseline !== null && s.history.length > 1)).toBe(true);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('[PER2] damaged records are reported and skipped', async ({ app, page }) => {
  await app.steps(1);
  await app.saved();
  await page.evaluate(() => new Promise<void>((resolve) => {
    const open = indexedDB.open('neural-playground', 1);
    open.onsuccess = () => {
      const tx = open.result.transaction('runs', 'readwrite');
      tx.objectStore('runs').put({ id: 'bad', savedAt: 1, checkpoint: { format: 'nonsense' } }, 'bad');
      tx.oncomplete = () => resolve();
    };
    localStorage.setItem('neural-playground:prefs', '{"version":1,"theme":"plaid","counters":{"journeys":-4}}');
  }));
  await page.reload();
  await expect(page.getByText('1 saved run was damaged')).toBeVisible();
  expect(await app.get((s) => [s.runs.length, s.prefs.theme, s.prefs.counters.journeys])).toEqual([1, 'system', 0]);
});

test('[PER3] blocked storage falls back to memory and says so', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', { get() { throw new Error('denied'); } });
    Storage.prototype.setItem = () => { throw new Error('denied'); };
  });
  const app = new App(page);
  await app.open();
  await app.steps(1);
  await app.saved();
  await app.button('Saved runs').click();
  await expect(app.dialog('Saved runs')).toContainText('This browser is blocking storage');
});

test('[SHR1] a copied link rebuilds the setup in a fresh browser', async ({ app, browser, page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await app.choose('Dataset', 'Spirals');
  await app.settings('Network');
  await app.button('Add layer').click();
  await app.field('Learning rate', '0.02');
  await expect.poll(async () => (await app.setup()).lr).toBe(0.02);
  await app.button('Share setup').click();
  await expect(page.getByText('Setup link copied.')).toBeVisible();
  const url = await page.evaluate(() => navigator.clipboard.readText());
  expect(url.length).toBeLessThan(250);
  const other = await browser.newContext({ serviceWorkers: 'block' });
  const theirs = new App(await other.newPage());
  await theirs.open(url);
  await expect(theirs.page.getByText('Opened a shared setup.')).toBeVisible();
  expect(await theirs.setup()).toEqual(await app.setup());
  expect(await theirs.weights()).toEqual(await app.weights());
  expect(theirs.page.url()).not.toContain('#');
  await other.close();
});

test('[SHR2] a refused clipboard opens a link to copy by hand', async ({ app, page }) => {
  await page.evaluate(() => {
    let refused = 0;
    navigator.clipboard.writeText = () => (refused++ < 1 ? Promise.reject(new Error('denied')) : Promise.resolve());
  });
  await app.button('Share setup').click();
  const field = page.getByLabel('Setup link');
  await expect(field).toHaveValue(/#setup=1&data=moons/);
  await expect.poll(() => field.evaluate((e: HTMLInputElement) => e.selectionEnd! - e.selectionStart!)).toBeGreaterThan(50);
  await app.button('Try copying again').click();
  await expect(page.getByText('Setup link copied.')).toBeVisible();
});

test('[SHR3] a bad link explains the problem and keeps a working app', async ({ app, page }) => {
  await app.open('./?x#setup=1&n=999999');
  await expect(page.getByText('That setup link could not be used. Points must be at most 1000.')).toBeVisible();
  expect((await app.setup()).n).toBe(240);
  await page.evaluate(() => { location.hash = '#setup=1&data=blobs&seed=5'; });
  await expect.poll(() => app.get((s) => s.frame?.setup.dataset)).toBe('blobs');
});
