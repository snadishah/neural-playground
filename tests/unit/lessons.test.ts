import { describe, expect, test } from 'vitest';
import { generate } from '../../src/datasets/index.ts';
import { EXPERIMENTS as X, LESSONS } from '../../src/lessons/lessons.ts';
import { trainEpochs } from './helpers.ts';

/** Every claim an experiment makes, measured with the same engine and settings the lesson uses. */
describe('experiment claims', () => {
  test('the best possible line gets about three quarters of XOR', () => {
    const d = generate(X.xor);
    let best = 0;
    for (let a = 0; a < 720; a++) {
      const c = Math.cos((a * Math.PI) / 360), s = Math.sin((a * Math.PI) / 360);
      const line = Array.from(d.train, (k) => [d.raw[k * 2]! * c + d.raw[k * 2 + 1]! * s, d.y[k]!] as const).sort((p, q) => p[0] - q[0]);
      let right = line.filter((p) => p[1] === 1).length;
      for (const p of line) best = Math.max(best, (right += p[1] === 1 ? -1 : 1));
    }
    expect(best / d.train.length).toBeGreaterThan(0.72);
    expect(best / d.train.length).toBeLessThan(0.78);
  });
  test('gradient descent does worse than that line, and one hidden layer solves it', () => {
    const linear = trainEpochs(X.xor, X.epochs.xor).evaluate();
    expect(linear.trainAcc).toBeLessThan(0.72);
    expect(linear.trainLoss).toBeGreaterThan(0.65);
    expect(trainEpochs(X.bent, X.epochs.xor).evaluate().trainAcc).toBeGreaterThanOrEqual(0.97);
  });
  test('the larger network overfits and the penalty helps validation while hurting training', () => {
    const run = (s: typeof X.large) => {
      const t = trainEpochs(s, 1);
      let best = t.evaluate().valLoss;
      for (let e = 1; e < X.epochs.overfit; e++) { t.stepEpoch(); best = Math.min(best, t.evaluate().valLoss); }
      return { ...t.evaluate(), best };
    };
    const free = run(X.large), penalized = run(X.restrained);
    expect(free.trainLoss).toBeLessThan(0.05);
    expect(free.valLoss).toBeGreaterThan(2 * free.best);
    expect(penalized.valLoss).toBeLessThan(free.valLoss);
    expect(penalized.trainLoss).toBeGreaterThan(free.trainLoss);
  });
  test('each pair changes exactly one setting', () => {
    const differ = (a: object, b: object) => Object.keys(a).filter((k) => JSON.stringify(a[k as never]) !== JSON.stringify(b[k as never]));
    expect(differ(X.xor, X.bent)).toEqual(['hidden']);
    expect(differ(X.hot, X.calm)).toEqual(['lr']);
    expect(differ(X.large, X.restrained)).toEqual(['l2']);
  });
  test('every prediction has one valid answer and every lesson ends with an explanation', () => {
    for (const { steps } of LESSONS) {
      expect(steps[0]!.kind).toBe('predict');
      expect(steps.at(-1)!.kind).toBe('explain');
      for (const s of steps) if (s.kind === 'predict') expect(s.options.filter((o) => o.id === s.answer)).toHaveLength(1);
    }
  });
});
