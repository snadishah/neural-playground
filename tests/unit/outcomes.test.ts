import { describe, expect, it } from 'vitest';
import { setup, trainEpochs } from './helpers.ts';

/** Fixed and documented. Never edited to hide a failing seed. */
export const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const xor = { dataset: 'xor', noise: 0, n: 200, trainFrac: 0.7, optimizer: 'adam', batchSize: 16 } as const;

describe('XOR outcomes over seeds 1–10', () => {
  it('no linear classifier separates balanced XOR', () => {
    const best = SEEDS.map((seed) => trainEpochs(setup({ ...xor, seed, hidden: [], lr: 0.05 }), 200).evaluate());
    for (const m of best) {
      expect(m.trainAcc).toBeLessThanOrEqual(0.8);
      expect(m.trainLoss).toBeGreaterThan(0.6);
    }
  });
  it('the documented tanh preset learns noiseless XOR on every seed', () => {
    const runs = SEEDS.map((seed) => ({ seed, ...trainEpochs(setup({ ...xor, seed, hidden: [8], activation: 'tanh', lr: 0.03 }), 120).evaluate() }));
    expect(runs.filter((r) => r.trainAcc < 1 || r.valAcc < 0.98)).toEqual([]);
  });
});
