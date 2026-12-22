import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, normalize } from 'node:path';
import { App, expect, test } from './app.ts';

const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const BASE = '/neural-playground/';
let server: Server;

test.beforeAll(async () => {
  // Serves the build the way GitHub Pages does: only under the repository path.
  server = createServer((req, res) => {
    const path = new URL(req.url!, 'http://x').pathname;
    const file = path.startsWith(BASE) ? join('dist', normalize(path.slice(BASE.length)) || 'index.html') : '';
    const target = file && existsSync(file) && statSync(file).isDirectory() ? join(file, 'index.html') : file;
    if (!target || !existsSync(target)) return void res.writeHead(404).end();
    res.writeHead(200, { 'content-type': TYPES[extname(target)] ?? 'application/octet-stream' });
    createReadStream(target).pipe(res);
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
});
test.afterAll(() => new Promise((done) => server.close(done)));

test.describe('under a repository path', () => {
  test.use({ serviceWorkers: 'allow' });
  test('[SUB1] loads, trains, refreshes and works offline under /neural-playground/', async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    const failed: string[] = [];
    page.on('response', (r) => { if (r.status() >= 400) failed.push(r.url()); });
    const app = new App(page);
    await app.open(`http://127.0.0.1:${(server.address() as AddressInfo).port}${BASE}`);
    await app.trainFor(1);
    await app.button('Trace').click();
    await page.getByRole('checkbox', { name: 'Show the math' }).click();
    await expect(page.locator('.trace-main .katex').first()).toBeVisible();
    await app.saved();
    const step = await app.step();
    await page.reload();
    await expect.poll(() => app.step()).toBe(step);
    await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
    await context.setOffline(true);
    await page.reload();
    await expect.poll(() => app.step()).toBe(step);
    expect(failed).toEqual([]);
    await context.close();
  });
});
