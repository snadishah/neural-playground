import { describe, expect, test } from 'vitest';
import { buildTrace } from '../../src/engine/trace.ts';
import { Trainer } from '../../src/engine/trainer.ts';
import { explain } from '../../src/views/traceText.ts';
import { setup } from './helpers.ts';

/** Reads TeX back into numbers: 1.2\times10^{-3} and Unicode minus signs included. */
const values = (tex: string) => [...tex.replace(/−/g, '-').matchAll(/(-?\d+(?:\.\d+)?)(?:\s*\\times\s*10\^\{(-?\d+)\})?/g)].map((m) => Number(m[1]) * 10 ** Number(m[2] ?? 0));
const near = (a: number, b: number) => Math.abs(a - b) <= 2e-3 * Math.max(Math.abs(a), Math.abs(b)) + 1e-6;

describe.each([
  ['sgd with penalty', setup({ optimizer: 'sgd', l2: 0.02, lr: 0.1 })],
  ['adam', setup({ activation: 'relu' })],
  ['linear model', setup({ hidden: [] })],
] as const)('trace text, %s', (_name, s) => {
  const trainer = new Trainer(s);
  for (let i = 0; i < 9; i++) trainer.stepBatch();
  const trace = buildTrace(trainer, 17);
  const refs = trace.net.weights.flatMap((_w, l) => [{ l, j: 0, i: 0 }, { l, j: trace.net.sizes[l + 1]! - 1, i: trace.net.sizes[l]! - 1 }]);

  test('the result shown in each step is the engine value', () => {
    for (const ref of refs) {
      const k = ref.j * trace.net.sizes[ref.l]! + ref.i;
      const u = trace.updates.W[ref.l]![k]!;
      const last = (frame: number) => values(explain(trace, ref, frame, s).numbers).at(-1)!;
      const pairs: [string, number, number][] = [
        ['sum', last(1), trace.point.z[ref.l]![ref.j]!],
        ['probability', last(3), trace.point.p],
        ['loss', last(4), trace.point.loss],
        ['point gradient', last(5), trace.point.gradW[ref.l]![k]!],
        ['new weight', last(7), u.next],
      ];
      if (s.l2 > 0) pairs.push(['batch gradient', last(6), u.gradient]);
      for (const [name, shown, real] of pairs) expect(near(shown, real), `${name}: ${shown} vs ${real}`).toBe(true);
    }
  });
  test('the weighted sum adds up as written', () => {
    for (const ref of refs) {
      const text = explain(trace, ref, 1, s).numbers.replace(/_\{\d+\\text\{ more\}\}/, '');
      const n = values(text.replace(/\\left|\\right/g, ''));
      const pairs = Math.min(3, trace.net.sizes[ref.l]!);
      let sum = 0;
      for (let q = 0; q < pairs; q++) sum += n[q * 2]! * n[q * 2 + 1]!;
      for (const x of n.slice(pairs * 2, -1)) sum += x;
      expect(Math.abs(sum - n.at(-1)!)).toBeLessThan(3e-3);
    }
  });
});
