/** Engine speed and numerical error on this machine. Writes docs/evidence/engine.json. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { cpus, totalmem } from 'node:os';
import { ACTIVATIONS } from '../src/engine/activations.ts';
import { parameterCount } from '../src/engine/network.ts';
import { createWorkspace } from '../src/engine/network.ts';
import { fillSurfaceRows } from '../src/engine/surface.ts';
import { Trainer } from '../src/engine/trainer.ts';
import { DEFAULT_SETUP, type Setup } from '../src/setup/schema.ts';
import { gradientError } from '../tests/support/gradcheck.ts';

const CASES: Record<string, Partial<Setup>> = {
  'default, 6-6 tanh, batch 16': {},
  'linear, batch 16': { hidden: [] },
  '32-32 relu, batch 16': { hidden: [32, 32], activation: 'relu' },
  'largest, 5×32 tanh, 1000 points, batch 32': { hidden: [32, 32, 32, 32, 32], n: 1000, batchSize: 32 },
};

function rate(patch: Partial<Setup>): number {
  const t = new Trainer({ ...DEFAULT_SETUP, ...patch });
  const run = (ms: number) => {
    const from = performance.now();
    let n = 0;
    while (performance.now() - from < ms) for (let i = 0; i < 20; i++, n++) t.stepBatch();
    return (n * 1000) / (performance.now() - from);
  };
  run(300); // let the compiler settle
  return [run(500), run(500), run(500), run(500), run(500)].sort((a, b) => a - b)[2]!;
}

const speed = Object.entries(CASES).map(([name, patch]) => ({
  name, parameters: parameterCount({ ...DEFAULT_SETUP, ...patch }.hidden), updatesPerSecond: Math.round(rate(patch)),
}));

const grid = new Trainer({ ...DEFAULT_SETUP, ...CASES['largest, 5×32 tanh, 1000 points, batch 32'] });
const surfaceMs = [80, 161].map((res) => {
  const surface = { domain: { x0: -2, x1: 2, y0: -2, y1: 2 }, res, p: new Float32Array(res * res) };
  const workspace = createWorkspace(grid.net, res);
  const rowInput = new Float64Array(res * 2);
  const times = Array.from({ length: 9 }, () => {
    const from = performance.now();
    fillSurfaceRows(grid.net, grid.data.norm, surface, 0, res, workspace, rowInput);
    return performance.now() - from;
  }).sort((a, b) => a - b);
  return { res, medianMs: Number(times[4]!.toFixed(2)) };
});

let worst = { error: 0, at: '', activation: '', hidden: [] as number[], batch: 0 };
let coordinates = 0;
for (const activation of ACTIVATIONS) for (const hidden of [[], [3], [4, 3], [3, 3, 2, 2, 2]]) for (const batch of [1, 5]) {
  const w = gradientError(hidden, activation, batch);
  coordinates += parameterCount(hidden);
  if (w.error > worst.error) worst = { ...w, activation, hidden, batch };
}

const result = {
  machine: { cpu: cpus()[0]!.model, memoryGB: Math.round(totalmem() / 2 ** 30), node: process.version, platform: `${process.platform} ${process.arch}` },
  method: 'Median of five 0.5 s windows of Trainer.stepBatch in Node after warm-up. Includes shuffling, the backward pass and the Adam update; excludes drawing.',
  speed, surfaceMs,
  gradientCheck: { h: 1e-5, metric: '|numeric − exact| / max(1, |numeric| + |exact|)', coordinates, worst },
};
mkdirSync('docs/evidence', { recursive: true });
writeFileSync('docs/evidence/engine.json', `${JSON.stringify(result, null, 2)}\n`);
console.table(speed);
console.table(surfaceMs);
console.log('Worst gradient error', worst);
