import { generate, type Dataset } from '../datasets/index.ts';
import type { LivePatch, Setup } from '../setup/schema.ts';
import type { HistoryPoint } from './history.ts';
import { bceWithLogit } from './loss.ts';
import {
  backward, createGradients, createWorkspace, forward, initNetwork,
  type Gradients, type Network, type Workspace,
} from './network.ts';
import {
  applyUpdate, createMoments, updateParameter,
  type Moments, type ParameterUpdate, type Staged,
} from './optimizer.ts';
import { Rng, type RngState } from './rng.ts';

/** Everything needed to continue a run exactly where it stopped. */
export interface TrainerState {
  readonly setup: Setup;
  readonly step: number;
  readonly epoch: number;
  /** Training samples already consumed in the current epoch. */
  readonly cursor: number;
  readonly order: readonly number[];
  readonly shuffleRng: RngState;
  readonly weights: readonly (readonly number[])[];
  readonly biases: readonly (readonly number[])[];
  readonly moments: {
    readonly t: number;
    readonly mW: readonly (readonly number[])[];
    readonly vW: readonly (readonly number[])[];
    readonly mb: readonly (readonly number[])[];
    readonly vb: readonly (readonly number[])[];
  };
}

export interface Metrics {
  readonly trainLoss: number;
  readonly valLoss: number;
  readonly trainAcc: number;
  readonly valAcc: number;
}

/** Per-unit statistics over the training set. */
export interface UnitStats {
  readonly mean: Float64Array[];
  /** Share of training points whose pre-activation is positive. */
  readonly active: Float64Array[];
}

export interface BatchPreview {
  /** Dataset indices in the batch, in the order they are consumed. */
  readonly indices: number[];
  readonly loss: number;
  readonly gradients: Gradients;
}

export type StepResult =
  | { readonly ok: true; readonly loss: number; readonly size: number; readonly gradNorm: number }
  | { readonly ok: false; readonly step: number };

export class Trainer {
  readonly data: Dataset;
  readonly net: Network;
  setup: Setup;
  step = 0;
  epoch = 0;
  cursor = 0;
  gradNorm = 0;
  private moments: Moments;
  private readonly order: Uint32Array;
  private shuffleRng: Rng;
  private readonly grads: Gradients;
  private readonly staged: Staged;
  private readonly batchWs: Workspace;
  private readonly batchX: Float64Array;
  private readonly batchY: Uint8Array;
  private readonly evalWs: Workspace;
  private readonly splits: Record<'train' | 'val', { X: Float64Array; y: Uint8Array }>;

  constructor(setup: Setup) {
    this.setup = setup;
    this.data = generate(setup);
    this.net = initNetwork(setup.hidden, setup.activation, Rng.stream(setup.seed, 'weights'));
    this.moments = createMoments(this.net);
    this.grads = createGradients(this.net);
    this.staged = createGradients(this.net);
    const { train, val, x, y } = this.data;
    const largest = Math.max(train.length, val.length);
    this.batchWs = createWorkspace(this.net, train.length);
    this.evalWs = createWorkspace(this.net, largest);
    this.batchX = new Float64Array(train.length * 2);
    this.batchY = new Uint8Array(train.length);
    const gather = (rows: Uint32Array) => {
      const X = new Float64Array(rows.length * 2);
      const labels = new Uint8Array(rows.length);
      rows.forEach((row, k) => {
        X[k * 2] = x[row * 2]!;
        X[k * 2 + 1] = x[row * 2 + 1]!;
        labels[k] = y[row]!;
      });
      return { X, y: labels };
    };
    this.splits = { train: gather(train), val: gather(val) };
    this.shuffleRng = Rng.stream(setup.seed, 'shuffle');
    this.order = this.shuffleRng.shuffle(train.slice());
  }

  /** Copies the next batch into the batch buffers without moving the cursor. */
  private loadBatch(): number {
    const size = Math.min(this.setup.batchSize, this.order.length - this.cursor);
    const { x, y } = this.data;
    for (let k = 0; k < size; k++) {
      const row = this.order[this.cursor + k]!;
      this.batchX[k * 2] = x[row * 2]!;
      this.batchX[k * 2 + 1] = x[row * 2 + 1]!;
      this.batchY[k] = y[row]!;
    }
    return size;
  }

  /** One optimizer update. On a nonfinite result nothing at all is changed. */
  stepBatch(): StepResult {
    const size = this.loadBatch();
    forward(this.net, this.batchX, size, this.batchWs);
    const loss = backward(this.net, this.batchX, this.batchY, size, this.batchWs, this.grads);
    if (!Number.isFinite(loss) || !applyUpdate(this.net, this.grads, this.moments, this.setup, this.staged)) {
      return { ok: false, step: this.step };
    }
    this.gradNorm = norm(this.grads);
    this.step++;
    this.cursor += size;
    if (this.cursor >= this.order.length) {
      this.epoch++;
      this.cursor = 0;
      this.order.set(this.data.train);
      this.shuffleRng.shuffle(this.order);
    }
    return { ok: true, loss, size, gradNorm: this.gradNorm };
  }

  /** Runs batches until the current epoch ends. */
  stepEpoch(): StepResult {
    const target = this.epoch + 1;
    let result = this.stepBatch();
    while (result.ok && this.epoch < target) result = this.stepBatch();
    return result;
  }

  /** The gradient the next `stepBatch` will use. Mutates nothing observable. */
  previewBatch(): BatchPreview {
    const size = this.loadBatch();
    const ws = createWorkspace(this.net, size);
    const gradients = createGradients(this.net);
    forward(this.net, this.batchX, size, ws);
    const loss = backward(this.net, this.batchX, this.batchY, size, ws, gradients);
    return { indices: [...this.order.subarray(this.cursor, this.cursor + size)], loss, gradients };
  }

  /** The update `stepBatch` will make to one parameter, with every intermediate. */
  previewUpdate(preview: BatchPreview, kind: 'W' | 'b', l: number, k: number): ParameterUpdate {
    const layer = this.net.layers[l]!;
    const old = layer[kind][k]!;
    const m = (kind === 'W' ? this.moments.mW : this.moments.mb)[l]!;
    const v = (kind === 'W' ? this.moments.vW : this.moments.vb)[l]!;
    const penalty = kind === 'W' ? this.setup.l2 * old : 0;
    return updateParameter(
      this.setup, this.moments.t + 1, old, preview.gradients[kind][l]![k]!, penalty, m[k]!, v[k]!,
    );
  }

  get adamStep(): number {
    return this.moments.t;
  }

  /** Loss and accuracy per split. Also writes every point's logit into `out`, by dataset index. */
  evaluate(out?: Float64Array): Metrics {
    const measure = (split: 'train' | 'val') => {
      const rows = this.data[split];
      const { X, y } = this.splits[split];
      const logits = forward(this.net, X, y.length, this.evalWs);
      let loss = 0;
      let hits = 0;
      for (let k = 0; k < y.length; k++) {
        if (out) out[rows[k]!] = logits[k]!;
        loss += bceWithLogit(logits[k]!, y[k]!);
        if ((logits[k]! >= 0 ? 1 : 0) === y[k]) hits++;
      }
      return { loss: loss / y.length, acc: hits / y.length };
    };
    const val = measure('val');
    const train = measure('train'); // last, so evalWs holds training activations
    return { trainLoss: train.loss, valLoss: val.loss, trainAcc: train.acc, valAcc: val.acc };
  }

  unitStats(): UnitStats {
    const { X, y } = this.splits.train;
    forward(this.net, X, y.length, this.evalWs);
    const mean: Float64Array[] = [];
    const active: Float64Array[] = [];
    this.net.layers.forEach((layer, l) => {
      const mu = new Float64Array(layer.nOut);
      const on = new Float64Array(layer.nOut);
      for (let s = 0; s < y.length; s++) {
        for (let j = 0; j < layer.nOut; j++) {
          mu[j]! += this.evalWs.a[l]![s * layer.nOut + j]! / y.length;
          if (this.evalWs.z[l]![s * layer.nOut + j]! > 0) on[j]! += 1 / y.length;
        }
      }
      mean.push(mu);
      active.push(on);
    });
    return { mean, active };
  }

  /** Fractional epoch used as the shared x-axis. */
  get progress(): number {
    return this.epoch + this.cursor / this.order.length;
  }

  historyPoint(metrics: Metrics = this.evaluate()): HistoryPoint {
    return { step: this.step, epoch: this.progress, ...metrics, gradNorm: this.gradNorm };
  }

  /** Applies a mid-run change. Switching optimizer clears its moments. */
  tune(patch: LivePatch): void {
    const switched = patch.optimizer !== undefined && patch.optimizer !== this.setup.optimizer;
    this.setup = { ...this.setup, ...patch };
    if (switched) this.moments = createMoments(this.net);
  }

  get state(): TrainerState {
    const lists = (arrays: readonly Float64Array[]) => arrays.map((a) => Array.from(a));
    const { t, mW, vW, mb, vb } = this.moments;
    return {
      setup: this.setup,
      step: this.step,
      epoch: this.epoch,
      cursor: this.cursor,
      order: Array.from(this.order),
      shuffleRng: this.shuffleRng.state,
      weights: this.net.layers.map((l) => Array.from(l.W)),
      biases: this.net.layers.map((l) => Array.from(l.b)),
      moments: { t, mW: lists(mW), vW: lists(vW), mb: lists(mb), vb: lists(vb) },
    };
  }

  /** Expects a state whose shapes were already checked against its setup. */
  static from(state: TrainerState): Trainer {
    const trainer = new Trainer(state.setup);
    trainer.step = state.step;
    trainer.epoch = state.epoch;
    trainer.cursor = state.cursor;
    trainer.order.set(state.order);
    trainer.shuffleRng = new Rng(state.shuffleRng);
    trainer.net.layers.forEach((layer, l) => {
      layer.W.set(state.weights[l]!);
      layer.b.set(state.biases[l]!);
      trainer.moments.mW[l]!.set(state.moments.mW[l]!);
      trainer.moments.vW[l]!.set(state.moments.vW[l]!);
      trainer.moments.mb[l]!.set(state.moments.mb[l]!);
      trainer.moments.vb[l]!.set(state.moments.vb[l]!);
    });
    trainer.moments.t = state.moments.t;
    return trainer;
  }
}

function norm(grads: Gradients): number {
  let sum = 0;
  for (const group of [grads.W, grads.b]) for (const g of group) for (let k = 0; k < g.length; k++) sum += g[k]! * g[k]!;
  return Math.sqrt(sum);
}
