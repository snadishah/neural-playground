import { activate, derivative, type Activation } from './activations.ts';
import { bceGradient, bceWithLogit } from './loss.ts';
import type { Rng } from './rng.ts';

/**
 * One dense layer. W is row-major with one row per output unit:
 * the weight from input i to unit j is W[j * nIn + i].
 */
export interface Layer {
  readonly nIn: number;
  readonly nOut: number;
  readonly W: Float64Array;
  readonly b: Float64Array;
}

/** Hidden layers use `activation`; the last layer emits one raw logit. */
export interface Network {
  readonly sizes: readonly number[];
  readonly activation: Activation;
  readonly layers: readonly Layer[];
}

export const INPUTS = 2;

export function networkSizes(hidden: readonly number[]): number[] {
  return [INPUTS, ...hidden, 1];
}

export function parameterCount(hidden: readonly number[]): number {
  const sizes = networkSizes(hidden);
  let total = 0;
  for (let l = 1; l < sizes.length; l++) total += sizes[l]! * (sizes[l - 1]! + 1);
  return total;
}

export function emptyNetwork(hidden: readonly number[], activation: Activation): Network {
  const sizes = networkSizes(hidden);
  const layers: Layer[] = [];
  for (let l = 1; l < sizes.length; l++) {
    const nIn = sizes[l - 1]!;
    const nOut = sizes[l]!;
    layers.push({ nIn, nOut, W: new Float64Array(nIn * nOut), b: new Float64Array(nOut) });
  }
  return { sizes, activation, layers };
}

/** He-normal before ReLU units, Xavier-uniform everywhere else. Biases start at zero. */
export function initNetwork(hidden: readonly number[], activation: Activation, rng: Rng): Network {
  const net = emptyNetwork(hidden, activation);
  net.layers.forEach((layer, l) => {
    const feedsRelu = activation === 'relu' && l < net.layers.length - 1;
    const he = Math.sqrt(2 / layer.nIn);
    const xavier = Math.sqrt(6 / (layer.nIn + layer.nOut));
    for (let k = 0; k < layer.W.length; k++) {
      layer.W[k] = feedsRelu ? he * rng.normal() : rng.between(-xavier, xavier);
    }
  });
  return net;
}

export function cloneNetwork(net: Network): Network {
  return {
    sizes: [...net.sizes],
    activation: net.activation,
    layers: net.layers.map((l) => ({ nIn: l.nIn, nOut: l.nOut, W: l.W.slice(), b: l.b.slice() })),
  };
}

/** Reusable buffers. z, a and delta are (batch × nOut), row-major by sample. */
export interface Workspace {
  readonly capacity: number;
  readonly z: Float64Array[];
  readonly a: Float64Array[];
  readonly delta: Float64Array[];
}

export function createWorkspace(net: Network, capacity: number): Workspace {
  const make = () => net.layers.map((l) => new Float64Array(l.nOut * capacity));
  return { capacity, z: make(), a: make(), delta: make() };
}

/** Forward pass for B samples. X is (B × 2). Logits land in the last `z`. */
export function forward(net: Network, X: Float64Array, B: number, ws: Workspace): Float64Array {
  let input = X;
  const last = net.layers.length - 1;
  for (let l = 0; l <= last; l++) {
    const { nIn, nOut, W, b } = net.layers[l]!;
    const z = ws.z[l]!;
    const a = ws.a[l]!;
    for (let s = 0; s < B; s++) {
      const inRow = s * nIn;
      const outRow = s * nOut;
      for (let j = 0; j < nOut; j++) {
        let sum = b[j]!;
        const row = j * nIn;
        for (let i = 0; i < nIn; i++) sum += W[row + i]! * input[inRow + i]!;
        z[outRow + j] = sum;
        a[outRow + j] = l === last ? sum : activate(net.activation, sum);
      }
    }
    input = a;
  }
  return ws.z[last]!;
}

export interface Gradients {
  readonly W: Float64Array[];
  readonly b: Float64Array[];
}

export function createGradients(net: Network): Gradients {
  return {
    W: net.layers.map((l) => new Float64Array(l.W.length)),
    b: net.layers.map((l) => new Float64Array(l.b.length)),
  };
}

/**
 * Backward pass for the batch last given to `forward`. Writes gradients of the
 * mean data loss and returns that loss. The 1/B factor enters exactly once, in
 * the logit derivative. Weights are read, never written.
 */
export function backward(
  net: Network,
  X: Float64Array,
  y: ArrayLike<number>,
  B: number,
  ws: Workspace,
  grads: Gradients,
): number {
  const last = net.layers.length - 1;
  const logits = ws.z[last]!;
  const outDelta = ws.delta[last]!;
  let loss = 0;
  for (let s = 0; s < B; s++) {
    loss += bceWithLogit(logits[s]!, y[s]!);
    outDelta[s] = bceGradient(logits[s]!, y[s]!) / B;
  }

  for (let l = last - 1; l >= 0; l--) {
    const next = net.layers[l + 1]!;
    const { nOut } = net.layers[l]!;
    const z = ws.z[l]!;
    const a = ws.a[l]!;
    const delta = ws.delta[l]!;
    const nextDelta = ws.delta[l + 1]!;
    for (let s = 0; s < B; s++) {
      for (let j = 0; j < nOut; j++) {
        let sum = 0;
        for (let k = 0; k < next.nOut; k++) {
          sum += next.W[k * nOut + j]! * nextDelta[s * next.nOut + k]!;
        }
        const at = s * nOut + j;
        delta[at] = sum * derivative(net.activation, z[at]!, a[at]!);
      }
    }
  }

  for (let l = 0; l <= last; l++) {
    const { nIn, nOut } = net.layers[l]!;
    const input = l === 0 ? X : ws.a[l - 1]!;
    const delta = ws.delta[l]!;
    const gW = grads.W[l]!.fill(0);
    const gb = grads.b[l]!.fill(0);
    for (let s = 0; s < B; s++) {
      for (let j = 0; j < nOut; j++) {
        const d = delta[s * nOut + j]!;
        gb[j]! += d;
        const row = j * nIn;
        for (let i = 0; i < nIn; i++) gW[row + i]! += d * input[s * nIn + i]!;
      }
    }
  }
  return loss / B;
}

/** Sum of squared weights. Biases are excluded from regularization. */
export function squaredWeightNorm(net: Network): number {
  let sum = 0;
  for (const { W } of net.layers) for (let k = 0; k < W.length; k++) sum += W[k]! * W[k]!;
  return sum;
}
