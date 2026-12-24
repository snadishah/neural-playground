import { test as base, expect, type Locator, type Page } from '@playwright/test';
import type { State } from '../../src/state/store.ts';

const PAGES = {
  start: 'Start here', train: 'Train', inside: 'Look inside', why: 'Follow a dot', change: 'Change it', experiments: 'Experiments', compare: 'Compare',
} as const;
type PageId = keyof typeof PAGES;

const HOME: Record<string, 'The dots' | 'How it learns'> = {
  'Number of dots': 'The dots', Messiness: 'The dots', 'Dots for practice': 'The dots', 'Shuffle number': 'The dots',
  'Correction size': 'How it learns', 'Dots per correction': 'How it learns', Smoothing: 'How it learns',
};

/** Drives the app as a user would and reads the live state to confirm the consequence. */
export class App {
  readonly page: Page;
  constructor(page: Page) {
    this.page = page;
  }
  /** Opens the Train page. Tests of the introduction pass './' instead. */
  async open(path = './#train'): Promise<void> {
    await this.page.goto(path);
    await expect.poll(() => this.get((s) => s.phase)).toMatch(/idle|paused/);
    await expect.poll(() => this.get((s) => s.surface?.res)).toBe(161);
  }
  get<T>(read: (s: State) => T): Promise<T> {
    return this.page.evaluate(`(${read.toString()})(window.neuralPlayground.state)`) as Promise<T>;
  }
  button(name: string | RegExp): Locator {
    return this.page.getByRole('button', { name, exact: typeof name === 'string' });
  }
  dialog(name: string): Locator {
    return this.page.getByRole('dialog', { name });
  }
  /** Presses a tab, unless its page is already open. */
  async go(page: PageId): Promise<void> {
    if ((await this.get((s) => s.tab)) === page) return;
    await this.page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name: PAGES[page], exact: true }).click();
    await expect.poll(() => this.get((s) => s.tab)).toBe(page);
  }
  async settings(name: 'The dots' | 'The network' | 'How it learns'): Promise<void> {
    await this.go('change');
    await this.choose('What to change', name);
  }
  /** Opens the extra ways to look at the map on the Train page. */
  async tools(): Promise<void> {
    await this.go('train');
    const more = this.button('More ways to look');
    if ((await more.getAttribute('aria-expanded')) !== 'true') await more.click();
  }
  async choose(group: string, option: string): Promise<void> {
    if (group === 'Pattern') await this.settings('The dots');
    if (group === 'Method') await this.settings('How it learns');
    if (group === 'Map shape') await this.tools();
    if (group === 'Network view') await this.go('inside');
    await this.page.getByRole('group', { name: group, exact: true }).getByRole('radio', { name: option, exact: true }).click();
  }
  async speed(value: 'slow' | 'steady' | 'max'): Promise<void> {
    await this.go('train');
    await this.page.getByLabel('Speed').selectOption(value);
  }
  async field(name: string, value: string): Promise<void> {
    await this.settings(HOME[name]!);
    const input = this.page.getByRole('textbox', { name, exact: true });
    await input.fill(value);
    await input.press('Enter');
  }
  /** Moves a slider with the keyboard, which fires the same release event as a drag. */
  async slide(name: string, key: string, times = 1): Promise<void> {
    await this.settings(HOME[name]!);
    const slider = this.page.getByRole('slider', { name: `${name} slider` });
    await slider.focus();
    for (let i = 0; i < times; i++) await slider.press(key);
  }
  async trainFor(epochs: number): Promise<void> {
    await this.go('train');
    await this.button('Train').click();
    await this.page.waitForFunction((n) => (window.neuralPlayground!.state.frame?.epoch ?? 0) >= n, epochs);
    await this.button('Pause').click();
    await expect.poll(() => this.get((s) => s.phase)).toBe('paused');
  }
  async steps(n: number): Promise<void> {
    await this.go('train');
    const from = await this.step();
    for (let i = 0; i < n; i++) {
      await this.button('One small step').click();
      await expect.poll(() => this.step()).toBe(from + i + 1);
    }
  }
  /** Follows the chosen dot, or one the app picks. */
  async follow(): Promise<void> {
    await this.go('why');
    await this.button(/^(Pick one for me|Follow this dot)$/).click();
    await expect.poll(() => this.get((s) => s.trace !== null)).toBe(true);
  }
  async lastStep(): Promise<void> {
    await this.button('8 Change the line').click();
  }
  step(): Promise<number> {
    return this.get((s) => s.frame?.step ?? -1);
  }
  weights(): Promise<number[][]> {
    return this.get((s) => s.frame!.weights.map((w) => Array.from(w)));
  }
  /** Echoed by the worker, not the form. Waits out the moment a new run has no frame yet. */
  async setup(): Promise<State['setup']> {
    return (await this.page.waitForFunction(() => window.neuralPlayground!.state.frame?.setup)).jsonValue() as Promise<State['setup']>;
  }
  /** Client coordinates of a dot on the open map. */
  async pointAt(k: number): Promise<{ x: number; y: number }> {
    const box = (await this.page.getByTestId('surface').boundingBox())!;
    const spot = await this.page.evaluate(([index, side]) => {
      const { view, data } = window.neuralPlayground!.state;
      const size = side! - 48;
      return {
        x: 38 + ((data.raw[index! * 2]! - view.cx) / (2 * view.half) + 0.5) * size,
        y: 10 + (0.5 - (data.raw[index! * 2 + 1]! - view.cy) / (2 * view.half)) * size,
      };
    }, [k, box.width]);
    return { x: box.x + spot.x, y: box.y + spot.y };
  }
  async saved(): Promise<void> {
    await expect.poll(() => this.get((s) => s.runs.some((r) => r.id === s.recordId && r.checkpoint.state.step === s.frame!.step))).toBe(true);
  }
}

/** Every test fails on console errors, page errors, failed requests or any outside request. */
export const test = base.extend<{ app: App; problems: string[] }>({
  problems: [async ({ page, baseURL }, use) => {
    const problems: string[] = [];
    // Printed by Playwright itself because serviceWorkers is 'block'; the offline test allows them.
    const harness = 'Service Worker registration blocked by Playwright';
    // Chromium's own note about copying a WebGL canvas into a screenshot. The app never reads pixels back.
    const screenshot = /GL Driver Message .*GPU stall due to ReadPixels/;
    page.on('console', (m) => { if (!screenshot.test(m.text()) && (m.type() === 'error' || m.type() === 'warning') && m.text() !== harness) problems.push(`console ${m.type()}: ${m.text()}`); });
    page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
    // A page left while files are still arriving drops them. That is the browser navigating, not a fault.
    const left = /ERR_ABORTED|BINDING_ABORTED|cancelled/;
    page.on('requestfailed', (r) => left.test(r.failure()?.errorText ?? '') || problems.push(`failed request: ${r.url()}`));
    page.on('request', (r) => { if (!/^(blob|data):/.test(r.url()) && !r.url().startsWith(new URL(baseURL!).origin)) problems.push(`outside request: ${r.url()}`); });
    await use(problems);
    expect(problems).toEqual([]);
  }, { auto: true }],
  app: async ({ page }, use) => {
    const app = new App(page);
    await app.open();
    await use(app);
  },
});
export { expect };
