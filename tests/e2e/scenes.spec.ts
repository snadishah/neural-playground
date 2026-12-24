import { expect, test } from './app.ts';

test('[SUR1] layer toggles hide points and stop them being picked', async ({ app, page }) => {
  await app.tools();
  const k = await app.get((s) => s.data.train[10]!);
  await page.getByRole('checkbox', { name: 'Practice dots' }).first().click();
  expect(await app.get((s) => s.layers.train)).toBe(false);
  await page.evaluate(() => scrollTo(0, 0));
  const spot = await app.pointAt(k);
  await page.mouse.click(spot.x, spot.y);
  expect(await app.get((s) => s.point === null || s.data.val.includes(s.point))).toBe(true);
  await page.getByRole('checkbox', { name: 'Test dots' }).first().click();
  expect(await app.get((s) => s.layers)).toEqual({ train: false, validation: false });
});

test('[SUR6] the map fades to white where the network is unsure', async ({ app, page }) => {
  await app.tools();
  await page.getByRole('checkbox', { name: 'Practice dots' }).first().click();
  await page.getByRole('checkbox', { name: 'Test dots' }).first().click();
  await page.waitForTimeout(200);
  const pixels = await page.evaluate(() => {
    const { surface, view } = window.neuralPlayground!.state;
    const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="surface"]')!;
    const box = canvas.getBoundingClientRect();
    const [ratio, side] = [canvas.width / box.width, box.width - 48];
    const { res, domain, p } = surface!;
    const image = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
    const found: number[][] = [];
    for (let r = 0; r < res; r += 4) for (let c = 0; c < res; c += 4) {
      const sure = Math.abs(p[r * res + c]! - 0.5);
      const x = domain.x0 + ((domain.x1 - domain.x0) * c) / (res - 1), y = domain.y0 + ((domain.y1 - domain.y0) * r) / (res - 1);
      const [u, v] = [(x - view.cx) / (2 * view.half) + 0.5, 0.5 - (y - view.cy) / (2 * view.half)];
      if (sure < 0.03 || sure > 0.06 || u < 0.05 || v < 0.05 || u > 0.95 || v > 0.95) continue;
      const at = 4 * (Math.round((10 + v * side) * ratio) * canvas.width + Math.round((38 + u * side) * ratio));
      found.push([...image.slice(at, at + 3)]);
    }
    return found;
  });
  expect(pixels.length).toBeGreaterThan(20);
  for (const channel of [0, 1, 2]) expect(pixels.map((q) => q[channel]!).sort((a, b) => a - b)[Math.floor(pixels.length / 2)]).toBeGreaterThan(225);
});

test('[SUR2] zoom buttons and Fit change the view and refine the surface', async ({ app }) => {
  await app.tools();
  const fit = await app.get((s) => s.view);
  await app.button('Zoom in').click();
  expect(await app.get((s) => s.view.half)).toBeCloseTo(fit.half * 0.8, 10);
  await expect.poll(() => app.get((s) => s.surface!.domain.x1 - s.surface!.domain.x0)).toBeCloseTo(fit.half * 0.8 * 2.3, 5);
  await app.button('Zoom out').click();
  await app.button('Zoom out').click();
  expect(await app.get((s) => s.view.half)).toBeCloseTo(fit.half * 1.25, 10);
  await app.button('Fit all dots').click();
  expect(await app.get((s) => s.view)).toEqual(fit);
});

test('[SUR3] keyboard pans, zooms, fits and clears', async ({ app, page }) => {
  const fit = await app.get((s) => s.view);
  await page.getByTestId('surface').focus();
  await page.keyboard.press('ArrowRight');
  expect(await app.get((s) => s.view.cx)).toBeGreaterThan(fit.cx);
  await page.keyboard.press('ArrowUp');
  expect(await app.get((s) => s.view.cy)).toBeGreaterThan(fit.cy);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('+');
  expect(await app.get((s) => s.view.half)).toBeLessThan(fit.half);
  await page.keyboard.press('-');
  await page.keyboard.press('0');
  expect(await app.get((s) => s.view)).toEqual(fit);
  await page.keyboard.press(']');
  expect(await app.get((s) => s.point)).toBe(0);
  await page.keyboard.press('Escape');
  expect(await app.get((s) => s.point)).toBeNull();
});

test('[SUR4] clicks land on the right point after zoom, drag and resize', async ({ app, page }) => {
  const isolated = () => app.get((s) => {
    // The visible point farthest from its nearest neighbor, so the target is unambiguous.
    const { raw, n } = s.data;
    const inside = (k: number) => Math.max(Math.abs(raw[k * 2]! - s.view.cx), Math.abs(raw[k * 2 + 1]! - s.view.cy)) < s.view.half * 0.9;
    let best = -1, gap = 0;
    for (let k = 0; k < n; k++) {
      if (!inside(k)) continue;
      let near = Infinity;
      for (let q = 0; q < n; q++) if (q !== k) near = Math.min(near, Math.hypot(raw[k * 2]! - raw[q * 2]!, raw[k * 2 + 1]! - raw[q * 2 + 1]!));
      if (near > gap) { gap = near; best = k; }
    }
    return best;
  });
  const check = async () => {
    const k = await isolated();
    const spot = await app.pointAt(k);
    await page.mouse.click(spot.x + 2, spot.y - 2);
    expect(await app.get((s) => s.point)).toBe(k);
  };
  await check();
  const box = (await page.getByTestId('surface').boundingBox())!;
  await page.mouse.move(box.x + 300, box.y + 200);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -60);
  await page.keyboard.up('Control');
  await expect.poll(() => app.get((s) => s.view.half)).toBeLessThan(1.8);
  await check();
  const before = await app.get((s) => s.view);
  await page.mouse.move(box.x + 250, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x + 200, box.y + 230, { steps: 4 });
  await page.mouse.up();
  const after = await app.get((s) => s.view);
  expect(after.cx).toBeGreaterThan(before.cx);
  expect(after.cy).toBeGreaterThan(before.cy);
  await check();
  const point = await app.get((s) => s.point);
  await page.setViewportSize({ width: 1440, height: 900 });
  expect(await app.get((s) => [s.view, s.point])).toEqual([after, point]);
  await page.waitForTimeout(200);
  await check();
  // Short window: the page itself scrolls.
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.waitForTimeout(200);
  await page.mouse.wheel(0, 120);
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(50);
  await check();
});

test('[SUR5] hovering reads the guess for that place', async ({ app, page }) => {
  await app.open();
  const box = (await page.getByTestId('surface').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.locator('.surface .hover-readout')).toContainText(/% sure: (circle|triangle)/);
  await page.mouse.move(5, 5);
  await expect(page.locator('.surface .hover-readout')).toHaveCount(0);
});

test('[PNT1] filters and arrows walk the right points and wrap', async ({ app, page }) => {
  await app.trainFor(2);
  await app.go('why');
  const filter = page.locator('#point-filter');
  for (const [value, list] of [['train', await app.get((s) => [...s.data.train])], ['validation', await app.get((s) => [...s.data.val])]] as const) {
    await filter.selectOption(value);
    await page.getByTestId('surface').press('Escape');
    await app.button('Next dot').click();
    expect(await app.get((s) => s.point)).toBe(list[0]);
    await app.button('Previous dot').click();
    expect(await app.get((s) => s.point)).toBe(list.at(-1));
    await app.button('Next dot').click();
    expect(await app.get((s) => s.point)).toBe(list[0]);
    await app.button('Next dot').click();
    expect(await app.get((s) => s.point)).toBe(list[1]);
  }
  await filter.selectOption('wrong');
  await app.button('Next dot').click();
  await expect(page.getByTestId('point-line')).toContainText('That is wrong.');
  await filter.selectOption('all');
  await expect(page.getByTestId('point-count')).toHaveText('240 dots to choose from.');
});

test('[PNT2] the point list selects first, middle, last and filtered rows', async ({ app, page }) => {
  const list = app.dialog('All dots');
  await app.go('why');
  const open = () => app.button('See them as a list').click();
  await open();
  await app.button('Choose dot 0').click();
  await expect(list).toBeHidden();
  expect(await app.get((s) => s.point)).toBe(0);
  await expect(app.button('See them as a list')).toBeFocused();
  await open();
  await app.button('Next page').click();
  await app.button('Next page').click();
  await app.button('Previous page').click();
  await app.button('Choose dot 75').click();
  expect(await app.get((s) => s.point)).toBe(75);
  await open();
  for (let i = 0; i < 4; i++) await app.button('Next page').click();
  await expect(app.button('Next page')).toBeDisabled();
  await app.button('Choose dot 239').click();
  expect(await app.get((s) => s.point)).toBe(239);
  await open();
  await list.getByLabel('Which dots to step through').selectOption('validation');
  const k = await app.get((s) => s.data.val[3]!);
  await expect(list.locator('tbody tr')).toHaveCount(50);
  await app.button(`Choose dot ${k}`).click();
  await expect(page.getByTestId('point-line')).toContainText('one of the test dots');
});

test('[NET1] neurons: click, arrow keys, exact values', async ({ app, page }) => {
  await app.steps(1);
  await app.go('inside');
  await page.locator('[data-node="0-2"]').click();
  expect(await app.get((s) => s.unit)).toEqual({ l: 0, j: 2 });
  const inspector = page.getByTestId('inspector');
  await expect(inspector).toContainText('Layer 1, neuron 3');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  expect(await app.get((s) => s.unit)).toEqual({ l: 1, j: 3 });
  await expect(page.locator('[data-node="1-3"]')).toBeFocused();
  await page.getByLabel('Line coming from').selectOption({ label: 'neuron 5' });
  const w = await app.get((s) => s.frame!.weights[1]![3 * 6 + 4]!);
  const shown = (await page.getByTestId('incoming-weight').innerText()).replace('−', '-');
  expect(Math.abs(Number(shown) - w)).toBeLessThan(1e-5);
  await page.locator('[data-node="1-3"]').click();
  expect(await app.get((s) => s.unit)).toBeNull();
  await page.locator('[data-node="2-0"]').focus();
  await page.keyboard.press('Enter');
  await expect(inspector).toContainText('Last neuron');
  await app.button('Show the whole network').click();
  expect(await app.get((s) => s.unit)).toBeNull();
});

test('[NET2] lines show and select their weight', async ({ app, page }) => {
  await app.go('inside');
  const line = await page.locator('.edge-hit').first().evaluate((e) => {
    const r = (e as SVGLineElement).getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await page.mouse.move(line.x, line.y);
  await expect(page.locator('.network .hover-readout')).toContainText('across → layer 1, neuron 1: strength');
  await page.mouse.click(line.x, line.y);
  expect(await app.get((s) => [s.weight, s.unit])).toEqual([{ l: 0, j: 0, i: 0 }, { l: 0, j: 0 }]);
});

test('[NET3] table view offers the same selection and Follow this line', async ({ app, page }) => {
  await app.choose('Network view', 'Numbers');
  await expect(page.getByRole('region', { name: 'Neurons' }).locator('tbody tr')).toHaveCount(13);
  for (const [name, unit] of [['Layer 1, neuron 1', { l: 0, j: 0 }], ['Layer 2, neuron 1', { l: 1, j: 0 }], ['Last neuron', { l: 2, j: 0 }]] as const) {
    await app.button(name).click();
    expect(await app.get((s) => s.unit)).toEqual(unit);
  }
  await page.getByLabel('Line coming from').selectOption({ label: 'neuron 2' });
  await app.button('Follow this line').click();
  await expect.poll(() => app.get((s) => s.trace !== null)).toBe(true);
  expect(await app.get((s) => s.weight)).toEqual({ l: 2, j: 0, i: 1 });
  await app.button('Next').click();
  await expect(page.locator('.edge.on-path')).toHaveCount(3);
});

test('[CRV1] chart selector, legend, zoom, tooltip and arrow keys', async ({ app, page }) => {
  await app.trainFor(6);
  const side = page.getByRole('group', { name: 'Lines shown' });
  await expect(page.locator('.chart path.curve')).toHaveCount(2);
  await side.getByRole('checkbox', { name: 'Practice dots' }).click();
  await expect(page.locator('.chart path.curve')).toHaveCount(1);
  await side.getByRole('checkbox', { name: 'Test dots' }).click();
  await expect(page.locator('.chart path.curve')).toHaveCount(0);
  await side.getByRole('checkbox', { name: 'Practice dots' }).click();
  await expect(page.locator('.chart')).toContainText('100%');
  await expect(side.getByText('Zoom in on small values')).toHaveCount(0);
  await app.choose('Chart', 'Mistake score');
  const line = () => page.locator('.chart path.curve').first().getAttribute('d');
  const plain = await line();
  await side.getByRole('checkbox', { name: 'Zoom in on small values' }).click();
  await expect.poll(line).not.toBe(plain);
  await app.choose('Chart', 'Corrections');
  await expect(page.locator('.chart path.curve')).toHaveCount(1);
  await expect(page.locator('.chart-tools')).toContainText('asked for a change');
  await app.choose('Chart', 'Mistake score');

  await page.locator('.chart').scrollIntoViewIfNeeded();
  const box = (await page.locator('.chart').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 40);
  await expect(page.locator('.tooltip')).toContainText('Practice dots');
  await page.mouse.move(5, 5);
  await expect(page.locator('.tooltip')).toHaveCount(0);
  await page.locator('.chart').focus();
  await page.keyboard.press('Home');
  await expect(page.locator('.tooltip')).toContainText('Round 0.0, small step 0');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.tooltip')).toContainText('small step 11');
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Escape');
  await expect(page.locator('.tooltip')).toHaveCount(0);
});

test('[TRC1] every step shows real numbers and Back never trains', async ({ app, page }) => {
  await app.steps(5);
  await app.follow();
  await page.getByRole('checkbox', { name: 'Show the math' }).click();
  const frozen = JSON.stringify(await app.weights());
  const names = ['The dot goes in', 'Add it all up', 'Bend the total', 'Make a guess', 'How wrong was it?', 'Send the blame back', 'Ask a few more dots', 'Change the line'];
  const panel = page.locator('.trace');
  for (const [i, name] of names.entries()) {
    await app.button(`${i + 1} ${name}`).click();
    await expect(panel.getByRole('heading')).toHaveText(name);
    await expect(page.getByTestId('trace-plain')).toContainText(/\d|blame/);
    await expect(panel.locator('.equation')).toHaveCount(2);
    await expect(panel.locator('.equation').last().locator('.katex').first()).toBeVisible();
    await expect(panel.locator('.katex-error')).toHaveCount(0);
  }
  await expect(app.button('Next')).toHaveCount(0);
  for (let i = 0; i < 7; i++) await app.button('Back').click();
  await expect(app.button('Back')).toBeDisabled();
  expect(await app.get((s) => s.traceFrame)).toBe(0);
  expect(JSON.stringify(await app.weights())).toBe(frozen);
  expect(await app.step()).toBe(5);
});

test('[TRC2] line picker, another dot, stale notice and following again', async ({ app, page }) => {
  await app.steps(2);
  await app.follow();
  await page.getByRole('checkbox', { name: 'Show the math' }).click();
  const picker = page.getByRole('group', { name: 'Line being followed' });
  await picker.getByLabel('In layer').selectOption({ label: 'layer 2' });
  await picker.getByLabel('To neuron').selectOption({ label: 'neuron 3' });
  await picker.getByLabel('From').selectOption({ label: 'neuron 4' });
  expect(await app.get((s) => s.weight)).toEqual({ l: 1, j: 2, i: 3 });
  const next = await app.get((s) => s.trace!.updates.W[1]![2 * 6 + 3]!.next);
  const shown = (await page.getByTestId('new-weight').innerText()).replace('−', '-');
  expect(Math.abs(Number(shown) - next)).toBeLessThan(1e-5);
  const was = await app.get((s) => s.trace!.point.index);
  await page.locator('#main').focus();
  await page.keyboard.press(']');
  await expect.poll(() => app.get((s) => s.trace!.point.index)).not.toBe(was);
  await page.keyboard.press('e');
  await expect(page.getByText('The network has moved on to small step 11.')).toBeVisible();
  await app.button('Follow it again from here').click();
  await expect(page.getByText('Frozen at step 11')).toBeVisible();
  await app.button('Choose another dot').click();
  expect(await app.get((s) => s.trace)).toBeNull();
  await expect(page.getByRole('heading', { name: 'Choose a dot' })).toBeVisible();
});

test('[TRC3] following a dot during training pauses first', async ({ app }) => {
  await app.button('Train').click();
  await app.follow();
  expect(await app.get((s) => s.phase)).toBe('paused');
});

test('[TRC5] leaving the page closes the story and coming back starts a new one', async ({ app, page }) => {
  await app.steps(1);
  await app.follow();
  await app.button('3 Bend the total').click();
  await app.go('inside');
  expect(await app.get((s) => s.trace)).toBeNull();
  await app.go('why');
  await expect(page.getByRole('heading', { name: 'Choose a dot' })).toBeVisible();
  await app.follow();
  await expect(page.getByText('Step 1 of 8')).toBeVisible();
});

test('[TRC4] one SGD step matches the shown rule', async ({ app }) => {
  await app.choose('Method', 'Simple (SGD)');
  await app.field('Correction size', '0.5');
  await app.field('Smoothing', '0.1');
  await app.follow();
  const u = await app.get((s) => s.trace!.updates.W[0]![0]!);
  expect(u.gradient).toBe(u.dataGradient + 0.1 * u.old);
  expect(u.next).toBe(u.old - 0.5 * u.gradient);
  await app.lastStep();
  await app.button('Make this change').click();
  await expect.poll(() => app.step()).toBe(1);
  expect((await app.weights())[0]![0]).toBe(u.next);
});
