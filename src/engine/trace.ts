import { sigmoid } from './activations.ts';
import { bceWithLogit } from './loss.ts';
import { backward, createGradients, createWorkspace, forward, type Network } from './network.ts';
import type { ParameterUpdate } from './optimizer.ts';
import type { Trainer } from './trainer.ts';

/** A full forward and backward pass for one point, treated as a batch of one. */
export interface PointTrace {
  readonly index: number;
  readonly raw: readonly [number, number];
  readonly x: readonly [number, number];
  readonly y: 0 | 1;
  /** z[l][j], a[l][j], delta[l][j]; l = 0 is the first hidden (or output) layer. */
  readonly z: readonly (readonly number[])[];
  readonly a: readonly (readonly number[])[];
  readonly delta: readonly (readonly number[])[];
  readonly gradW: readonly (readonly number[])[];
  readonly gradb: readonly (readonly number[])[];
  readonly logit: number;
  readonly p: number;
  readonly loss: number;
}

/** One immutable state. Nothing in it changes while a trace is open. */
export interface Trace {
  readonly step: number;
  readonly epoch: number;
  readonly net: {
    readonly sizes: readonly number[];
    readonly weights: readonly (readonly number[])[];
    readonly biases: readonly (readonly number[])[];
  };
  readonly point: PointTrace;
  readonly batch: {
    readonly indices: readonly number[];
    readonly loss: number;
    /** Whether the traced point contributes to the batch gradient. */
    readonly includesPoint: boolean;
  };
  readonly adamStep: number;
  /** updates.W[l][k], updates.b[l][k] */
  readonly updates: {
    readonly W: readonly (readonly ParameterUpdate[])[];
    readonly b: readonly (readonly ParameterUpdate[])[];
  };
}

export function tracePoint(net: Network, trainer: Trainer, index: number): PointTrace {
  const { raw, x, y } = trainer.data;
  const X = x.slice(index * 2, index * 2 + 2);
  const label = y[index] as 0 | 1;
  const ws = createWorkspace(net, 1);
  const grads = createGradients(net);
  const logit = forward(net, X, 1, ws)[0]!;
  backward(net, X, [label], 1, ws, grads);
  const lists = (arrays: readonly Float64Array[]) => arrays.map((a) => Array.from(a));
  return {
    index,
    raw: [raw[index * 2]!, raw[index * 2 + 1]!],
    x: [X[0]!, X[1]!],
    y: label,
    z: lists(ws.z), a: lists(ws.a), delta: lists(ws.delta),
    gradW: lists(grads.W), gradb: lists(grads.b),
    logit, p: sigmoid(logit), loss: bceWithLogit(logit, label),
  };
}

export function buildTrace(trainer: Trainer, index: number): Trace {
  const preview = trainer.previewBatch();
  const each = (kind: 'W' | 'b') =>
    trainer.net.layers.map((layer, l) =>
      Array.from(layer[kind], (_, k) => trainer.previewUpdate(preview, kind, l, k)));
  return {
    step: trainer.step,
    epoch: trainer.progress,
    net: {
      sizes: trainer.net.sizes,
      weights: trainer.net.layers.map((l) => Array.from(l.W)),
      biases: trainer.net.layers.map((l) => Array.from(l.b)),
    },
    point: tracePoint(trainer.net, trainer, index),
    batch: { indices: preview.indices, loss: preview.loss, includesPoint: preview.indices.includes(index) },
    adamStep: trainer.adamStep,
    updates: { W: each('W'), b: each('b') },
  };
}

/** Identifies one weight: from unit `i` of layer l − 1 to unit `j` of layer `l`. */
export interface WeightRef {
  readonly l: number;
  readonly j: number;
  readonly i: number;
}

/** units[0] is an input index; units[l + 1] is a unit in layer l. */
export type CausalPath = readonly number[];

/**
 * The single route highlighted in Trace. It always contains `ref`. Backward of
 * the weight it follows the largest |w·a| contribution; forward of it, the
 * largest |w·δ| share of the reverse signal.
 */
export function causalPath(trace: Trace, ref: WeightRef): CausalPath {
  const { sizes, weights } = trace.net;
  const { a, delta } = trace.point;
  const units: number[] = new Array<number>(sizes.length).fill(0);
  units[ref.l] = ref.i;
  units[ref.l + 1] = ref.j;
  const strongest = (count: number, score: (k: number) => number) => {
    let best = 0;
    for (let k = 1; k < count; k++) if (Math.abs(score(k)) > Math.abs(score(best))) best = k;
    return best;
  };
  for (let l = ref.l - 1; l >= 0; l--) {
    const row = units[l + 1]! * sizes[l]!;
    const input = l === 0 ? trace.point.x : a[l - 1]!;
    units[l] = strongest(sizes[l]!, (i) => weights[l]![row + i]! * input[i]!);
  }
  for (let l = ref.l + 1; l < weights.length; l++) {
    const from = units[l]!;
    units[l + 1] = strongest(sizes[l + 1]!, (k) => weights[l]![k * sizes[l]! + from]! * delta[l]![k]!);
  }
  return units;
}

/** The weight with the largest batch gradient: the most instructive default. */
export function defaultWeight(trace: Trace): WeightRef {
  let best: WeightRef = { l: 0, j: 0, i: 0 };
  let size = -1;
  trace.updates.W.forEach((layer, l) => {
    const nIn = trace.net.sizes[l]!;
    layer.forEach((u, k) => {
      if (Math.abs(u.gradient) > size) {
        size = Math.abs(u.gradient);
        best = { l, j: Math.floor(k / nIn), i: k % nIn };
      }
    });
  });
  return best;
}
