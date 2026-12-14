import { type Activation } from '../../src/engine/activations.ts';
import { bceWithLogit } from '../../src/engine/loss.ts';
import {
  backward, createGradients, createWorkspace, forward, initNetwork, type Network,
} from '../../src/engine/network.ts';
import { Rng } from '../../src/engine/rng.ts';

const H = 1e-5;

/** Smallest |z| over hidden units: central differences are invalid across a ReLU kink. */
function kinkDistance(net: Network, X: Float64Array, B: number): number {
  const ws = createWorkspace(net, B);
  forward(net, X, B, ws);
  let min = Infinity;
  ws.z.slice(0, -1).forEach((z) => z.forEach((v) => (min = Math.min(min, Math.abs(v)))));
  return min;
}

function tinyCase(hidden: number[], act: Activation, B: number) {
  for (let seed = 1; ; seed++) {
    const rng = Rng.stream(seed, 'gradcheck');
    const net = initNetwork(hidden, act, rng);
    net.layers.forEach((l) => l.b.forEach((_, k) => (l.b[k] = 0.2 * rng.normal())));
    const X = Float64Array.from({ length: B * 2 }, () => rng.normal());
    const y = Array.from({ length: B }, () => rng.int(2));
    if (act !== 'relu' || kinkDistance(net, X, B) > 1e-3) return { net, X, y, seed };
  }
}

export function gradientError(hidden: number[], act: Activation, B: number) {
  const { net, X, y } = tinyCase(hidden, act, B);
  const ws = createWorkspace(net, B);
  const grads = createGradients(net);
  const loss = () => {
    const z = forward(net, X, B, ws);
    return y.reduce((sum, t, s) => sum + bceWithLogit(z[s]!, t), 0) / B;
  };
  loss();
  backward(net, X, y, B, ws, grads);
  let worst = { error: 0, at: 'none' };
  net.layers.forEach((layer, l) => {
    for (const kind of ['W', 'b'] as const) {
      layer[kind].forEach((old, k) => {
        layer[kind][k] = old + H;
        const up = loss();
        layer[kind][k] = old - H;
        const down = loss();
        layer[kind][k] = old;
        const numeric = (up - down) / (2 * H);
        const exact = grads[kind][l]![k]!;
        // Combined tolerance: relative for large gradients, absolute near zero.
        const error = Math.abs(numeric - exact) / Math.max(1, Math.abs(numeric) + Math.abs(exact));
        if (error >= worst.error) worst = { error, at: `layer ${l} ${kind}[${k}] exact=${exact} numeric=${numeric}` };
      });
    }
  });
  return worst;
}
