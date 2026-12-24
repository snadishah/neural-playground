import { mkdir, writeFile } from 'node:fs/promises';
import { App, expect, test } from './app.ts';
import { CONTROLS } from './controls.ts';

/**
 * Walks every reachable state, lists each interactive element by role and
 * accessible name, and reconciles that list with the control matrix both ways.
 */
test('[INV1] every control in every state is in the matrix, and the reverse', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    const Original = Worker;
    window.Worker = class extends Original {
      constructor(url: string | URL, options?: WorkerOptions) { super(url, options); (window as any).lastWorker = this; }
    };
    navigator.clipboard.writeText = () => Promise.reject(new Error('denied'));
  });
  const app = new App(page);
  await app.open('./');
  const found = new Map<string, Set<string>>();
  const visit = async (state: string) => {
    const tree = await page.locator('body').ariaSnapshot();
    const seen = new Set<string>();
    for (const m of tree.matchAll(/^\s*- (?:'|")?(button|link|checkbox|radio|slider|textbox|combobox|application|switch|tab|menuitem|spinbutton|searchbox)\b(?: "((?:[^"\\]|\\.)*)")?/gm)) seen.add(`${m[1]}|${(m[2] ?? '').replace(/\\(.)/g, '$1')}`);
    // A focusable element with neither a role nor a name would slip past a role listing.
    const bare = await page.evaluate(() => [...document.querySelectorAll('[tabindex="0"], a[href], button, input, select, textarea, summary')]
      .filter((e) => (e as HTMLElement).checkVisibility() && !e.closest('[aria-hidden="true"]')
        && !(e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') || e.textContent || (e as HTMLInputElement).labels?.length))
      .map((e) => e.outerHTML.slice(0, 120)));
    expect(bare, state).toEqual([]);
    found.set(state, seen);
  };
  const escape = () => page.keyboard.press('Escape');

  for (let part = 1; part <= 7; part++) {
    await visit(`Introduction, part ${part}`);
    if (part < 7) await app.button('Next').click();
    if (part === 2) {
      await app.button('Train').click();
      await page.waitForTimeout(300);
      await app.button('Pause').click();
      await expect(app.button('Train more')).toBeVisible();
      await visit('Introduction, trained a little');
    }
  }
  await app.button('Start training').click();
  await visit('Train, before training');
  await app.go('compare');
  await visit('Compare, nothing trained');
  await app.go('train');
  await app.button('Train').click();
  await visit('Training');
  await page.waitForTimeout(400);
  await app.button('Pause').click();
  await expect.poll(() => app.get((s) => s.phase)).toBe('paused');
  await app.tools();
  await page.getByTestId('surface').focus();
  await page.keyboard.press(']');
  await visit('Paused, dot chosen');
  await app.choose('Chart', 'Mistake score');
  await visit('Mistake score');
  await app.choose('Chart', 'Corrections');
  await visit('Corrections');
  await app.choose('Chart', 'Dots right');
  await app.button('Play it back').click();
  await expect(app.button('Stop replay')).toBeVisible();
  await visit('Replaying');
  await app.button('Stop replay').click();
  await expect(app.button('Back to now')).toBeVisible();
  await visit('Back in time');
  await app.button('One small step').click();
  await expect(app.button('Open longer run')).toBeVisible();
  await visit('Took a new path');
  await app.choose('Map shape', '3D');
  await expect(page.getByTestId('terrain')).toBeVisible();
  await visit('Hills');
  await app.choose('Map shape', 'Flat');
  await app.go('compare');
  await visit('Compare, nothing kept');
  await app.button('Keep this run').click();
  await expect(app.button('Stop comparing')).toBeVisible();
  await visit('Compare');
  await app.go('train');
  await visit('Chart with a kept run');

  await app.go('inside');
  await visit('Look inside');
  await app.choose('Network view', 'Numbers');
  await app.button('Layer 1, neuron 1').click();
  await visit('Numbers and one neuron');
  await app.go('why');
  await visit('Choose a dot');
  await app.button('See them as a list').click();
  await expect(app.dialog('All dots')).toBeVisible();
  await visit('All dots');
  await escape();
  await app.follow();
  await visit('Following');
  await page.getByRole('checkbox', { name: 'Show the math' }).click();
  await app.lastStep();
  await visit('Following, last step with math');
  await app.button('Make this change').click();
  await expect(app.button('Follow it again from here')).toBeVisible();
  await visit('Change made');

  for (const name of ['The dots', 'The network', 'How it learns'] as const) {
    await app.settings(name);
    await visit(`Change it: ${name}`);
  }
  await app.button('Copy a link to this setup').click();
  await expect(app.dialog('Copy this link')).toBeVisible();
  await visit('Copy this link');
  await app.button('Close Copy this link').click();
  await app.choose('Pattern', 'Corners');
  await expect(app.dialog('Start a new run?')).toBeVisible();
  await visit('Start a new run?');
  await escape();
  await app.button('Help').click();
  await visit('Help');
  await app.button('Delete all my data').click();
  await visit('Confirm delete');
  await escape();
  await app.go('compare');
  await app.button(/^Delete Two/).first().click();
  await visit('After deleting a run');
  await app.go('train');
  await app.button('Start over').click();
  await expect(app.button('Undo')).toBeVisible();
  await visit('After starting over');

  await app.speed('max');
  await app.go('experiments');
  await visit('Experiments');
  for (const [title, answer] of [['One straight', 'All of them'], ['The neuron that', 'It starts passing on negative numbers'], ['Learning by heart', 'It stays flat']] as const) {
    await page.getByRole('button', { name: title }).click();
    await visit(`${title}: guess`);
    await page.getByRole('radio', { name: answer }).click();
    await app.button('Test my guess').click();
    while (await page.getByTestId('lesson-check').count()) {
      await app.button('What should I look at?').click();
      await visit(`${title}: ${await page.getByTestId('lesson-step').innerText()}`);
      await page.locator('.lesson .button.primary').click();
      await expect(app.button('Next step')).toBeEnabled({ timeout: 20_000 });
      await app.button('Next step').click();
    }
    await visit(`${title}: explained`);
    await app.button('Choose another experiment').click();
  }
  await visit('Experiments done');
  for (const tool of [/^How computers see edges/, /^Which words matter/]) {
    await app.button(tool).click();
    await visit(String(tool));
    await app.button('All experiments').click();
  }

  await app.open('./?h#setup=1&layers=32-32-32&act=relu&opt=sgd&lr=10&l2=0.3');
  await app.speed('max');
  await app.button('Train').click();
  await expect(app.button(/^Go back to step/)).toBeVisible();
  await visit('Training broke');
  await app.button('Use the usual settings').click();
  await expect.poll(() => app.get((s) => s.phase)).toBe('idle');
  await page.evaluate(() => (window as any).lastWorker.onerror(new ErrorEvent('error', { message: 'Simulated' })));
  await visit('Engine stopped');
  await app.button('Start it again').click();
  await expect.poll(() => app.get((s) => s.phase)).toMatch(/idle|paused/);
  await page.setViewportSize({ width: 390, height: 844 });
  await visit('Phone');

  const all = new Map<string, string>();
  for (const [state, controls] of found) for (const key of controls) if (!all.has(key)) all.set(key, state);
  const match = (key: string) => {
    const [role, name] = [key.slice(0, key.indexOf('|')), key.slice(key.indexOf('|') + 1)];
    return CONTROLS.filter((c) => c.role === role && c.name.test(name));
  };
  const unmatched = [...all].filter(([key]) => match(key).length === 0).map(([key, state]) => `${key} (${state})`);
  const used = new Set([...all.keys()].flatMap(match));
  const unseen = CONTROLS.filter((c) => c.role !== 'pointer' && !used.has(c)).map((c) => `${c.surface}: ${c.label}`);
  await mkdir('.artifacts', { recursive: true });
  await writeFile('.artifacts/inventory.json', JSON.stringify({ states: [...found].map(([state, s]) => [state, s.size]), controls: all.size, unmatched, unseen }, null, 1));
  expect({ unmatched, unseen }).toEqual({ unmatched: [], unseen: [] });
});
