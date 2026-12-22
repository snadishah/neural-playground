import { test as base, expect, type Locator, type Page } from '@playwright/test';
import type { State } from '../../src/state/store.ts';

const HOME: Record<string, 'Data' | 'Learning'> = {
  Points: 'Data', Noise: 'Data', 'Training share': 'Data', Seed: 'Data', 'Learning rate': 'Learning', 'Batch size': 'Learning', 'L2 penalty': 'Learning',
};

/** Drives the app as a user would and reads the live state to confirm the consequence. */
export class App {
  readonly page: Page;
  constructor(page: Page) {
    this.page = page;
  }
  async open(path = './'): Promise<void> {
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
  /** Opens one of the setup panels in the control bar, unless it already is. */
  async settings(name: 'Data' | 'Network' | 'Learning'): Promise<void> {
    const chip = this.button(new RegExp(`^${name}\\b`));
    if ((await chip.getAttribute('aria-expanded')) !== 'true') await chip.click();
    await expect(this.page.getByRole('region', { name: `${name} settings` })).toBeVisible();
  }
  /** Clicks an empty part of the page, which closes an open setup panel. */
  async closeSettings(): Promise<void> {
    await this.page.locator('.brand').click();
    await expect(this.page.locator('.popover-panel')).toHaveCount(0);
  }
  async choose(group: string, option: string): Promise<void> {
    if (group === 'Dataset') await this.settings('Data');
    if (group === 'Optimizer') await this.settings('Learning');
    await this.page.getByRole('group', { name: group, exact: true }).getByRole('radio', { name: option, exact: true }).click();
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
    await this.button('Train').click();
    await this.page.waitForFunction((n) => (window.neuralPlayground!.state.frame?.epoch ?? 0) >= n, epochs);
    await this.button('Pause').click();
    await expect.poll(() => this.get((s) => s.phase)).toBe('paused');
  }
  async steps(n: number): Promise<void> {
    const from = await this.step();
    for (let i = 0; i < n; i++) {
      await this.button('Step batch').click();
      await expect.poll(() => this.step()).toBe(from + i + 1);
    }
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
  /** Client coordinates of a dataset point. */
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
