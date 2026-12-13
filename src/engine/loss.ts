import { sigmoid } from './activations.ts';

/** Binary cross entropy from a logit: max(z,0) − y·z + log1p(exp(−|z|)). */
export function bceWithLogit(z: number, y: number): number {
  return Math.max(z, 0) - y * z + Math.log1p(Math.exp(-Math.abs(z)));
}

/** ∂loss/∂z for one sample, before the batch mean is taken. */
export function bceGradient(z: number, y: number): number {
  return sigmoid(z) - y;
}
