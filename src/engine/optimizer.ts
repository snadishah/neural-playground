import type { Gradients, Network } from './network.ts';

export const OPTIMIZERS = ['sgd', 'adam'] as const;
export type OptimizerKind = (typeof OPTIMIZERS)[number];

/** Same defaults as torch.optim.Adam. Epsilon is added after the square root. */
export const ADAM = { beta1: 0.9, beta2: 0.999, epsilon: 1e-8 } as const;

export interface Hyper {
  readonly optimizer: OptimizerKind;
  readonly lr: number;
  readonly l2: number;
}

export interface Moments {
  t: number;
  readonly mW: Float64Array[];
  readonly vW: Float64Array[];
  readonly mb: Float64Array[];
  readonly vb: Float64Array[];
}

export function createMoments(net: Network): Moments {
  const zeros = (key: 'W' | 'b') => net.layers.map((l) => new Float64Array(l[key].length));
  return { t: 0, mW: zeros('W'), vW: zeros('W'), mb: zeros('b'), vb: zeros('b') };
}

/** Every quantity behind one parameter's update. This is what Trace displays. */
export interface ParameterUpdate {
  readonly old: number;
  /** Gradient of the mean data loss. */
  readonly dataGradient: number;
  /** λW for weights, 0 for biases. */
  readonly penaltyGradient: number;
  readonly gradient: number;
  readonly m: number;
  readonly v: number;
  readonly mHat: number;
  readonly vHat: number;
  /** Amount added to the old value. */
  readonly delta: number;
  readonly next: number;
}

/** The single definition of the update rule. Training and Trace both use it. */
export function updateParameter(
  hyper: Hyper,
  t: number,
  old: number,
  dataGradient: number,
  penaltyGradient: number,
  mPrev: number,
  vPrev: number,
): ParameterUpdate {
  const gradient = dataGradient + penaltyGradient;
  if (hyper.optimizer === 'sgd') {
    const delta = -hyper.lr * gradient;
    return {
      old, dataGradient, penaltyGradient, gradient,
      m: 0, v: 0, mHat: 0, vHat: 0, delta, next: old + delta,
    };
  }
  const m = ADAM.beta1 * mPrev + (1 - ADAM.beta1) * gradient;
  const v = ADAM.beta2 * vPrev + (1 - ADAM.beta2) * gradient * gradient;
  const mHat = m / (1 - ADAM.beta1 ** t);
  const vHat = v / (1 - ADAM.beta2 ** t);
  const delta = (-hyper.lr * mHat) / (Math.sqrt(vHat) + ADAM.epsilon);
  return { old, dataGradient, penaltyGradient, gradient, m, v, mHat, vHat, delta, next: old + delta };
}

/** Staged results, committed only when every value is finite. */
export interface Staged {
  readonly W: Float64Array[];
  readonly b: Float64Array[];
}

/**
 * Computes the whole update into `staged` using pre-update weights, then writes
 * it back. Returns false and leaves the network and moments untouched if any
 * result is not finite.
 */
export function applyUpdate(
  net: Network,
  grads: Gradients,
  moments: Moments,
  hyper: Hyper,
  staged: Staged,
): boolean {
  const adam = hyper.optimizer === 'adam';
  const t = moments.t + 1;
  const c1 = 1 - ADAM.beta1 ** t;
  const c2 = 1 - ADAM.beta2 ** t;
  const stage = (
    param: Float64Array, grad: Float64Array, m: Float64Array, v: Float64Array,
    out: Float64Array, l2: number,
  ): boolean => {
    for (let k = 0; k < param.length; k++) {
      const g = grad[k]! + l2 * param[k]!;
      let delta: number;
      if (adam) {
        const mk = ADAM.beta1 * m[k]! + (1 - ADAM.beta1) * g;
        const vk = ADAM.beta2 * v[k]! + (1 - ADAM.beta2) * g * g;
        delta = (-hyper.lr * (mk / c1)) / (Math.sqrt(vk / c2) + ADAM.epsilon);
      } else {
        delta = -hyper.lr * g;
      }
      const next = param[k]! + delta;
      if (!Number.isFinite(next)) return false;
      out[k] = next;
    }
    return true;
  };

  for (let l = 0; l < net.layers.length; l++) {
    const layer = net.layers[l]!;
    const okW = stage(layer.W, grads.W[l]!, moments.mW[l]!, moments.vW[l]!, staged.W[l]!, hyper.l2);
    const okB = okW && stage(layer.b, grads.b[l]!, moments.mb[l]!, moments.vb[l]!, staged.b[l]!, 0);
    if (!okB) return false;
  }

  if (adam) {
    const roll = (param: Float64Array, grad: Float64Array, m: Float64Array, v: Float64Array, l2: number) => {
      for (let k = 0; k < param.length; k++) {
        const g = grad[k]! + l2 * param[k]!;
        m[k] = ADAM.beta1 * m[k]! + (1 - ADAM.beta1) * g;
        v[k] = ADAM.beta2 * v[k]! + (1 - ADAM.beta2) * g * g;
      }
    };
    net.layers.forEach((layer, l) => {
      roll(layer.W, grads.W[l]!, moments.mW[l]!, moments.vW[l]!, hyper.l2);
      roll(layer.b, grads.b[l]!, moments.mb[l]!, moments.vb[l]!, 0);
    });
  }
  moments.t = t;
  net.layers.forEach((layer, l) => {
    layer.W.set(staged.W[l]!);
    layer.b.set(staged.b[l]!);
  });
  return true;
}
