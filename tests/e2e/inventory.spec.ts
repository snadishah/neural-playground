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
  await app.open();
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

  await visit('First launch');
  for (const name of ['Data', 'Network', 'Learning'] as const) {
    await app.settings(name);
    await visit(`${name} settings`);
  }
  await escape();
  await app.button('Train').click();
  await visit('Training');
  await app.button('Pause').click();
  await expect.poll(() => app.get((s) => s.phase)).toBe('paused');
  await visit('Paused');
  await app.button('Replay training').click();
  await expect(app.button('Stop replay')).toBeVisible();
  await visit('Replaying');
  await app.button('Stop replay').click();
  await expect(app.button('Back to newest')).toBeVisible();
  await visit('Rewound');
  await app.button('Back to newest').click();
  await app.choose('Surface shape', '3D');
  await expect(page.getByTestId('terrain')).toBeVisible();
  await visit('Landscape');
  await app.choose('Surface shape', 'Flat');
  await app.choose('Results view', 'Compare runs');
  await visit('Compare, no baseline');
  await app.button('Pin this run as baseline').click();
  await expect(app.button('Unpin')).toBeVisible();
  await visit('Compare');
  await app.choose('Results view', 'Learning curve');
  await visit('Curves with baseline');
  await app.button('Next point').click();
  await app.button('Trace').click();
  await expect(app.button('Apply one batch')).toBeVisible();
  await visit('Trace');
  await page.getByRole('checkbox', { name: 'Show the math' }).click();
  await app.button('Step batch').click();
  await expect(app.button(/^Trace step/)).toBeVisible();
  await visit('Stale trace');
  await app.choose('Network view', 'Table');
  await app.button('Layer 1, unit 1').click();
  await visit('Unit table and inspector');
  await app.choose('Dataset', 'XOR');
  await expect(app.dialog('Start a new run?')).toBeVisible();
  await visit('New run dialog');
  await escape();
  for (const [open, name] of [['Saved runs', 'Saved runs'], ['List', 'All points'], ['Help and data', 'Help and data'], ['Labs', 'Labs'], ['Share setup', 'Share setup']] as const) {
    await app.button(open).click();
    await expect(app.dialog(name)).toBeVisible();
    await visit(name);
    if (name === 'Help and data') { await app.button('Delete all local data').click(); await visit('Confirm delete'); }
    if (name === 'Labs') { await app.choose('Lab', 'Attention'); await visit('Attention lab'); }
    if (name === 'Share setup') await app.button('Close Share setup').click();
    else await escape();
    await expect(app.dialog(name)).toBeHidden();
  }
  await app.button('Saved runs').click();
  await app.button(/^Delete Two/).first().click();
  await escape();
  await visit('After deleting a run');
  await app.button('Reset').click();
  await expect(app.button('Undo reset')).toBeVisible();
  await visit('After reset');

  await page.getByLabel('Speed').selectOption('max');
  await app.button('Experiments').click();
  await visit('Experiment list');
  for (const [title, answer] of [['One straight', 'All of them'], ['The unit that', 'It starts sending negative values'], ['Memorizing', 'Stay flat']] as const) {
    await page.getByRole('button', { name: title }).click();
    await visit(`${title}: predict`);
    await page.getByRole('radio', { name: answer }).click();
    await app.button('Test my prediction').click();
    while (await page.getByTestId('lesson-check').count()) {
      await app.button('Show a hint').click();
      await visit(`${title}: ${await page.getByTestId('lesson-step').innerText()}`);
      await page.locator('.lesson .button.primary').click();
      await expect(app.button('Next step')).toBeEnabled({ timeout: 20_000 });
      await app.button('Next step').click();
    }
    await visit(`${title}: explained`);
    await app.button('Choose another experiment').click();
  }

  await visit('Experiments done');
  await app.button('Close Experiments').click();
  await app.open('./?h#setup=1&layers=32-32-32&act=relu&opt=sgd&lr=10&l2=0.3');
  await page.getByLabel('Speed').selectOption('max');
  await app.button('Train').click();
  await expect(app.button(/^Restore step/)).toBeVisible();
  await visit('Diverged');
  await app.button('Load the default setup').click();
  await expect.poll(() => app.get((s) => s.phase)).toBe('idle');
  await page.evaluate(() => (window as any).lastWorker.onerror(new ErrorEvent('error', { message: 'Simulated' })));
  await visit('Engine stopped');
  await app.button('Restart engine').click();
  await expect.poll(() => app.get((s) => s.phase)).toMatch(/idle|paused/);

  await page.setViewportSize({ width: 1024, height: 768 });
  await visit('Tablet landscape');
  await app.button('Experiments').click();
  await visit('Tablet experiments');
  await escape();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(app.button('Menu')).toBeVisible();
  await visit('Phone');
  await app.button('Menu').click();
  await visit('Phone menu');
  await app.button('Close Menu').click();
  await app.button('Setup').click();
  await visit('Phone setup');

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
