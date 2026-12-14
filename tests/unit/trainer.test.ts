import * as fc from 'fast-check';
import { createWorkspace, forward } from '../../src/engine/network.ts';
import { describe, expect, it } from 'vitest';
import { generate, DATASETS } from '../../src/datasets/index.ts';
import { appendHistory, downsample, HISTORY_LIMIT, SERIES, type HistoryPoint } from '../../src/engine/history.ts';
import { cloneNetwork, parameterCount } from '../../src/engine/network.ts';
import { Rng } from '../../src/engine/rng.ts';
import { contour, type Surface } from '../../src/engine/surface.ts';
import { buildTrace, causalPath, defaultWeight } from '../../src/engine/trace.ts';
import { Trainer } from '../../src/engine/trainer.ts';
import { setup, trainEpochs } from './helpers.ts';

describe('random streams', () => {
  it('resumes from a saved state', () => {
    const a = Rng.stream(7, 'x');
    for (let i = 0; i < 100; i++) a.uniform();
    const b = new Rng(a.state);
    expect(Array.from({ length: 50 }, () => a.uniform())).toEqual(Array.from({ length: 50 }, () => b.uniform()));
  });
  it('stays in [0, 1) with a plausible mean and variance', () => {
    const r = Rng.stream(3, 'u');
    const n = 50_000;
    let sum = 0, sq = 0, g = 0, g2 = 0;
    for (let i = 0; i < n; i++) {
      const u = r.uniform();
      expect(u >= 0 && u < 1).toBe(true);
      sum += u; sq += u * u;
      const z = r.normal();
      g += z; g2 += z * z;
    }
    expect(sum / n).toBeCloseTo(0.5, 2);
    expect(sq / n - (sum / n) ** 2).toBeCloseTo(1 / 12, 2);
    expect(Math.abs(g / n)).toBeLessThan(0.02);
    expect(g2 / n).toBeCloseTo(1, 1);
  });
});

describe('datasets', () => {
  for (const dataset of DATASETS) {
    it(`${dataset}: replays, balances and stratifies`, () => {
      const s = setup({ dataset, n: 200, trainFrac: 0.7 });
      const d = generate(s);
      expect(generate(s)).toEqual(d);
      expect(generate({ ...s, seed: 43 }).raw).not.toEqual(d.raw);
      const ones = (rows: Uint32Array) => rows.reduce((c, r) => c + d.y[r]!, 0);
      expect(ones(d.train)).toBe(70);
      expect(ones(d.val)).toBe(30);
      expect(new Set([...d.train, ...d.val]).size).toBe(200);
    });
  }
  it('normalizes with training statistics only', () => {
    const d = generate(setup({ dataset: 'blobs' }));
    for (const axis of [0, 1]) {
      const t = [...d.train].map((r) => d.x[r * 2 + axis]!);
      const mean = t.reduce((a, b) => a + b) / t.length;
      expect(mean).toBeCloseTo(0, 12);
      expect(t.reduce((a, b) => a + (b - mean) ** 2, 0) / t.length).toBeCloseTo(1, 12);
      const v = [...d.val].map((r) => d.x[r * 2 + axis]!);
      expect(Math.abs(v.reduce((a, b) => a + b) / v.length)).toBeGreaterThan(1e-6);
    }
  });
  it('noise has its own stream: labels and split survive a noise change', () => {
    const a = generate(setup({ noise: 0 }));
    const b = generate(setup({ noise: 0.4 }));
    expect(b.train).toEqual(a.train);
    expect(b.y).toEqual(a.y);
    expect(b.raw).not.toEqual(a.raw);
  });
});

describe('training', () => {
  it('replays identically for the same seed', () => {
    expect(trainEpochs(setup(), 5).state).toEqual(trainEpochs(setup(), 5).state);
    expect(trainEpochs(setup({ seed: 1 }), 5).state.weights).not.toEqual(trainEpochs(setup(), 5).state.weights);
  });
  it('handles a partial final batch and counts each sample once per epoch', () => {
    const t = new Trainer(setup({ n: 100, trainFrac: 0.7, batchSize: 16 })); // 70 = 4·16 + 6
    const sizes: number[] = [];
    while (t.epoch === 0) {
      const r = t.stepBatch();
      if (r.ok) sizes.push(r.size);
    }
    expect(sizes).toEqual([16, 16, 16, 16, 6]);
    expect(t.cursor).toBe(0);
  });
  it('supports batch size one and a batch larger than the data', () => {
    const one = new Trainer(setup({ n: 40, batchSize: 1 }));
    one.stepEpoch();
    expect(one.step).toBe(28);
    const all = new Trainer(setup({ n: 40, batchSize: 256 }));
    all.stepBatch();
    expect(all.epoch).toBe(1);
  });
  it('continues exactly from a JSON round trip', () => {
    for (const optimizer of ['sgd', 'adam'] as const) {
      const t = trainEpochs(setup({ optimizer, lr: 0.02, l2: 0.001 }), 3);
      t.stepBatch();
      const copy = Trainer.from(JSON.parse(JSON.stringify(t.state)));
      for (let k = 0; k < 57; k++) { t.stepBatch(); copy.stepBatch(); }
      expect(copy.state).toEqual(t.state);
      expect(copy.evaluate()).toEqual(t.evaluate());
    }
  });
  it('clears moments when the optimizer changes, keeps them when lr changes', () => {
    const t = trainEpochs(setup({ optimizer: 'adam' }), 2);
    t.tune({ lr: 0.5 });
    expect(t.state.moments.t).toBeGreaterThan(0);
    t.tune({ optimizer: 'sgd' });
    expect(t.state.moments.t).toBe(0);
    expect(t.state.moments.mW.flat().every((m) => m === 0)).toBe(true);
  });
  it('a nonfinite update changes nothing', () => {
    const t = new Trainer(setup({ hidden: [8, 8, 8], activation: 'relu', optimizer: 'sgd', lr: 10, l2: 0.3 }));
    t.net.layers.forEach((l) => l.W.fill(1e200));
    const before = JSON.stringify(t.state);
    expect(t.stepBatch().ok).toBe(false);
    expect(JSON.stringify(t.state)).toBe(before);
  });
  it('counts parameters', () => {
    expect(parameterCount([])).toBe(3);
    expect(parameterCount([6, 6])).toBe(18 + 42 + 7);
    expect(parameterCount([32, 32, 32, 32, 32])).toBe(96 + 4 * 1056 + 33);
  });
});

describe('trace', () => {
  for (const optimizer of ['sgd', 'adam'] as const) {
    it(`${optimizer}: predicts every parameter the next batch will write, exactly`, () => {
      const t = trainEpochs(setup({ optimizer, l2: 0.01 }), 2);
      const before = cloneNetwork(t.net);
      const state = JSON.stringify(t.state);
      const trace = buildTrace(t, 5);
      expect(JSON.stringify(t.state)).toBe(state); // tracing never trains
      t.stepBatch();
      t.net.layers.forEach((layer, l) => {
        layer.W.forEach((w, k) => expect(trace.updates.W[l]![k]!.next).toBe(w));
        layer.b.forEach((b, k) => expect(trace.updates.b[l]![k]!.next).toBe(b));
        before.layers[l]!.W.forEach((w, k) => expect(trace.updates.W[l]![k]!.old).toBe(w));
      });
    });
  }
  it('batch gradient is the mean of per-point gradients', () => {
    const t = trainEpochs(setup(), 2);
    const trace = buildTrace(t, 0);
    const mean = trace.batch.indices.map((i) => buildTrace(t, i).point.gradW[1]![3]!)
      .reduce((a, b) => a + b) / trace.batch.indices.length;
    expect(trace.updates.W[1]![3]!.dataGradient).toBeCloseTo(mean, 14);
  });
  it('the highlighted path always contains the chosen weight', () => {
    const t = trainEpochs(setup({ hidden: [4, 3, 5] }), 2);
    const trace = buildTrace(t, 9);
    for (const ref of [defaultWeight(trace), { l: 0, j: 2, i: 1 }, { l: 2, j: 4, i: 0 }, { l: 3, j: 0, i: 4 }]) {
      const path = causalPath(trace, ref);
      expect(path).toHaveLength(5);
      expect(path[ref.l]).toBe(ref.i);
      expect(path[ref.l + 1]).toBe(ref.j);
    }
  });
});

describe('history', () => {
  const point = (step: number, v: number): HistoryPoint =>
    ({ step, epoch: step, trainLoss: v, valLoss: -v, trainAcc: v / 2, valAcc: 1 - v, gradNorm: v * v });
  it('downsampling keeps ends and every series extreme', () => {
    fc.assert(fc.property(fc.array(fc.double({ min: -1e3, max: 1e3, noNaN: true }), { minLength: 1, maxLength: 300 }), (vs) => {
      const points = vs.map((v, i) => point(i, v));
      const thin = downsample(points);
      expect(thin[0]).toBe(points[0]);
      expect(thin.at(-1)).toBe(points.at(-1));
      for (const key of SERIES) {
        expect(Math.max(...thin.map((p) => p[key]))).toBe(Math.max(...points.map((p) => p[key])));
        expect(Math.min(...thin.map((p) => p[key]))).toBe(Math.min(...points.map((p) => p[key])));
      }
      expect(thin.every((p, i) => i === 0 || p.step > thin[i - 1]!.step)).toBe(true);
    }));
  });
  it('repeated thinning keeps early detail as dense as late detail', () => {
    let h: HistoryPoint[] = [];
    for (let i = 0; i < 40_000; i++) h = appendHistory(h, [point(i, Math.sin(i / 7))]);
    const early = h.filter((p) => p.step < 10_000).length;
    const late = h.filter((p) => p.step >= 20_000 && p.step < 30_000).length;
    expect(early / late).toBeGreaterThan(0.5);
  });
  it('never exceeds its limit', () => {
    let h: HistoryPoint[] = [];
    for (let i = 0; i < 9000; i += 3) h = appendHistory(h, [0, 1, 2].map((k) => point(i + k, Math.sin(i + k))));
    expect(h.length).toBeLessThanOrEqual(HISTORY_LIMIT);
    expect(h.at(-1)!.step).toBe(8999);
  });
});

describe('contours', () => {
  it('traces a circle at the right radius', () => {
    const res = 81;
    const surface: Surface = { domain: { x0: -2, x1: 2, y0: -2, y1: 2 }, res, p: new Float32Array(res * res) };
    for (let r = 0; r < res; r++) for (let c = 0; c < res; c++) {
      surface.p[r * res + c] = Math.hypot(-2 + (4 * c) / 80, -2 + (4 * r) / 80);
    }
    const segments = contour(surface, 1.3);
    expect(segments.length).toBeGreaterThan(50);
    for (const [x0, y0, x1, y1] of segments) {
      expect(Math.abs(Math.hypot(x0, y0) - 1.3)).toBeLessThan(0.002);
      expect(Math.abs(Math.hypot(x1, y1) - 1.3)).toBeLessThan(0.002);
    }
  });
  it('is empty when no crossing exists', () => {
    expect(contour({ domain: { x0: 0, x1: 1, y0: 0, y1: 1 }, res: 4, p: new Float32Array(16) }, 0.5)).toEqual([]);
  });
});

describe('point logits', () => {
  it('are written by dataset index and match an independent forward pass', () => {
    const t = new Trainer(setup({ n: 100 }));
    for (let i = 0; i < 7; i++) t.stepBatch();
    const out = new Float64Array(t.data.n).fill(Number.NaN);
    t.evaluate(out);
    expect([...out]).toEqual([...forward(t.net, t.data.x, t.data.n, createWorkspace(t.net, t.data.n))]);
  });
});
