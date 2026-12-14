import { describe, expect, it } from 'vitest';
import type { Activation } from '../../src/engine/activations.ts';
import { bceGradient, bceWithLogit } from '../../src/engine/loss.ts';
import {
  backward, createGradients, createWorkspace, emptyNetwork, forward,
} from '../../src/engine/network.ts';
import { applyUpdate, createMoments, type OptimizerKind } from '../../src/engine/optimizer.ts';
import reference from '../fixtures/reference.json' with { type: 'json' };

/** |a − b| ≤ 1e−12 + 1e−10·|b| */
function close(actual: ArrayLike<number>, expected: ArrayLike<number>, label: string) {
  expect(actual.length, label).toBe(expected.length);
  for (let k = 0; k < expected.length; k++) {
    const gap = Math.abs(actual[k]! - expected[k]!);
    expect(gap, `${label}[${k}] got ${actual[k]} want ${expected[k]}`).toBeLessThanOrEqual(1e-12 + 1e-10 * Math.abs(expected[k]!));
  }
}

describe(`PyTorch ${reference.torch} float64 reference`, () => {
  for (const s of reference.scalar) {
    it(`loss and logit gradient for y=${s.y}, z from -1000 to 1000`, () => {
      close(s.z.map((z) => bceWithLogit(z, s.y)), s.loss, 'loss');
      close(s.z.map((z) => bceGradient(z, s.y)), s.grad, 'gradient');
    });
  }
  for (const c of reference.cases) {
    const build = () => {
      const net = emptyNetwork(c.hidden, c.activation as Activation);
      net.layers.forEach((l, k) => {
        l.W.set(c.weights[k]!);
        l.b.set(c.biases[k]!);
      });
      return net;
    };
    const X = Float64Array.from(c.x);
    it(`${c.name}: logits, loss, gradients`, () => {
      const net = build();
      const ws = createWorkspace(net, c.batch);
      const grads = createGradients(net);
      close(forward(net, X, c.batch, ws).subarray(0, c.batch), c.logits, 'logits');
      close([backward(net, X, c.y, c.batch, ws, grads)], [c.loss], 'loss');
      grads.W.forEach((g, l) => close(g, c.gradW[l]!, `gradW${l}`));
      grads.b.forEach((g, l) => close(g, c.gradb[l]!, `gradb${l}`));
    });
    for (const kind of ['sgd', 'adam'] as OptimizerKind[]) {
      it(`${c.name}: ${c.steps} ${kind} updates`, () => {
        const net = build();
        const ws = createWorkspace(net, c.batch);
        const grads = createGradients(net);
        const moments = createMoments(net);
        for (const want of c[kind]) {
          forward(net, X, c.batch, ws);
          backward(net, X, c.y, c.batch, ws, grads);
          expect(applyUpdate(net, grads, moments, { optimizer: kind, lr: c.lr, l2: c.l2 }, createGradients(net))).toBe(true);
          net.layers.forEach((l, k) => {
            close(l.W, want.W[k]!, `W${k}`);
            close(l.b, want.b[k]!, `b${k}`);
          });
        }
      });
    }
  }
  it('dead ReLU units receive exactly zero gradient', () => {
    const dead = reference.cases.find((c) => c.name === 'dead relu')!;
    expect(dead.gradW[0]!.every((g) => g === 0)).toBe(true);
  });
});
