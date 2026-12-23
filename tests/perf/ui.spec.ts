import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, totalmem } from 'node:os';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { App } from '../e2e/app.ts';

const quantile = (values: number[], q: number) => [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.ceil(q * values.length) - 1)]!;
const round = (x: number, d = 1) => Number(x.toFixed(d));

function record(file: string, key: string, value: unknown, browser: Browser): void {
  mkdirSync('docs/evidence', { recursive: true });
  const path = `docs/evidence/${file}.json`;
  let all: Record<string, unknown> = {};
  try { all = JSON.parse(readFileSync(path, 'utf8')); } catch { /* first result */ }
  all.machine = { cpu: cpus()[0]!.model, memoryGB: Math.round(totalmem() / 2 ** 30), browser: `Chromium ${browser.version()}, headless` };
  all[key] = value;
  writeFileSync(path, `${JSON.stringify(all, null, 2)}\n`);
  console.log(key, JSON.stringify(value));
}

/** Pause latency runs from the button press to the engine's confirmed paused frame. */
async function measure(page: Page, app: App, pauses: number) {
  await page.getByLabel('Speed').selectOption('max');
  const latency: number[] = [];
  for (let i = 0; i < pauses; i++) {
    await app.button('Train').click();
    await page.waitForTimeout(120 + ((i * 37) % 90)); // varied, so pauses land at different points of a slice
    await app.button('Pause').click();
    await expect.poll(() => app.get((s) => s.phase), { intervals: [20] }).toBe('paused');
    latency.push((await app.get((s) => s.pauseLatency))!);
  }
  await app.button('Train').click();
  const run = await page.evaluate(async () => {
    const state = () => window.neuralPlayground!.state.frame!;
    const gaps: number[] = [];
    const from = { t: performance.now(), step: state().step };
    let last = from.t, drawn = 0, seen = state();
    while (performance.now() - from.t < 6000) {
      const now = await new Promise<number>(requestAnimationFrame);
      gaps.push(now - last);
      last = now;
      if (state() !== seen) { drawn++; seen = state(); }
    }
    const seconds = (performance.now() - from.t) / 1000;
    return { gaps: gaps.slice(1), updates: (state().step - from.step) / seconds, drawn: drawn / seconds };
  });
  await app.button('Pause').click();
  return {
    pauseMs: { samples: latency.length, median: round(quantile(latency, 0.5)), p95: round(quantile(latency, 0.95)), max: round(Math.max(...latency)) },
    frameMs: { samples: run.gaps.length, median: round(quantile(run.gaps, 0.5)), p95: round(quantile(run.gaps, 0.95)), max: round(Math.max(...run.gaps)) },
    updatesPerSecond: Math.round(run.updates), visualUpdatesPerSecond: round(run.drawn),
  };
}

const LARGE = './#setup=1&data=spirals&n=1000&layers=32-32-32-32-32&batch=32';

test('default experiment', async ({ page, browser }) => {
  const app = new App(page);
  await app.open();
  const m = await measure(page, app, 40);
  record('ui', 'default', m, browser);
  expect(m.pauseMs.p95).toBeLessThan(150);
});

test('largest experiment', async ({ page, browser }) => {
  const app = new App(page);
  await app.open(LARGE);
  expect(await app.get((s) => [s.data.n, s.setup.hidden.length])).toEqual([1000, 5]);
  const m = await measure(page, app, 40);
  record('ui', 'largest', m, browser);
  expect(m.pauseMs.p95).toBeLessThan(150);
});

test('slow device, 4× main-thread throttling', async ({ page, browser, context }) => {
  const app = new App(page);
  await app.open(LARGE);
  await (await context.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: 4 });
  record('ui', 'largestThrottled4x', { ...(await measure(page, app, 20)), note: 'DevTools throttling slows the page thread. The training worker is not throttled.' }, browser);
});

test('ten-minute run', async ({ page, browser, context }) => {
  test.skip(!process.env.SOAK, 'Set SOAK=1');
  test.setTimeout(12 * 60_000);
  const app = new App(page);
  await app.open();
  await page.getByLabel('Speed').selectOption('max');
  const cdp = await context.newCDPSession(page);
  const root = await browser.newBrowserCDPSession();
  const sample = async (minute: number) => {
    await cdp.send('HeapProfiler.collectGarbage');
    const { usedSize } = await cdp.send('Runtime.getHeapUsage');
    const { processInfo } = await root.send('SystemInfo.getProcessInfo');
    const pids = processInfo.filter((p) => p.type === 'renderer').map((p) => p.id).join(',');
    const rss = execFileSync('ps', ['-o', 'rss=', '-p', pids], { encoding: 'utf8' }).trim().split(/\s+/).reduce((a, b) => a + Number(b), 0);
    return { minute, step: await app.step(), heapMB: round(usedSize / 2 ** 20), rendererMB: round(rss / 1024), history: await app.get((s) => s.history.length), nodes: await page.evaluate(() => document.querySelectorAll('*').length) };
  };
  await app.button('Train').click();
  await page.waitForTimeout(5000);
  const samples = [await sample(0)];
  for (let m = 1; m <= 10; m++) {
    await page.waitForTimeout(60_000);
    samples.push(await sample(m));
  }
  await app.button('Pause').click();
  await expect.poll(() => app.get((s) => s.phase)).toBe('paused');
  record('soak', 'tenMinutes', { pauseMs: round((await app.get((s) => s.pauseLatency))!), finite: await app.get((s) => Number.isFinite(s.frame!.metrics.trainLoss)), samples }, browser);
  expect(samples.at(-1)!.heapMB).toBeLessThan(samples[1]!.heapMB * 1.5 + 10);
});
