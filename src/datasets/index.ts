import type { Normalization } from '../engine/surface.ts';
import { Rng } from '../engine/rng.ts';

export const DATASETS = ['moons', 'xor', 'circles', 'blobs', 'spirals'] as const;
export type DatasetKind = (typeof DATASETS)[number];

export interface DatasetSpec {
  readonly dataset: DatasetKind;
  readonly n: number;
  readonly noise: number;
  readonly trainFrac: number;
  readonly seed: number;
}

export interface Dataset {
  readonly n: number;
  /** Raw coordinates, (n × 2). */
  readonly raw: Float64Array;
  /** The same points normalized with training statistics, (n × 2). */
  readonly x: Float64Array;
  /** 0 = circle class, 1 = triangle class. */
  readonly y: Uint8Array;
  readonly train: Uint32Array;
  readonly val: Uint32Array;
  readonly norm: Normalization;
}

type Place = (i: number, perClass: number, label: 0 | 1, rng: Rng) => [number, number];

const PLACE: Record<DatasetKind, Place> = {
  moons: (_i, _m, label, rng) => {
    const t = Math.PI * rng.uniform();
    return label === 0
      ? [Math.cos(t) - 0.5, Math.sin(t) - 0.25]
      : [0.5 - Math.cos(t), 0.25 - Math.sin(t)];
  },
  // Four squares, equal counts, with a clear margin around both axes.
  xor: (i, _m, label, rng) => {
    const side = i % 2 === 0 ? 1 : -1;
    const x = side * rng.between(0.2, 1.2);
    const y = (label === 0 ? side : -side) * rng.between(0.2, 1.2);
    return [x, y];
  },
  circles: (_i, _m, label, rng) => {
    const angle = 2 * Math.PI * rng.uniform();
    const radius = label === 0 ? rng.between(0.95, 1.2) : 0.55 * Math.sqrt(rng.uniform());
    return [radius * Math.cos(angle), radius * Math.sin(angle)];
  },
  blobs: (_i, _m, label, rng) => {
    const c = label === 0 ? -0.65 : 0.65;
    return [c + 0.22 * rng.normal(), c + 0.22 * rng.normal()];
  },
  spirals: (i, m, label, rng) => {
    const t = (i + rng.uniform()) / m;
    const radius = 0.12 + 1.1 * t;
    const angle = 1.25 * 2 * Math.PI * t + (label === 0 ? 0 : Math.PI);
    return [radius * Math.sin(angle), radius * Math.cos(angle)];
  },
};

/** Deterministic: the same spec always yields the same points and split. */
export function generate(spec: DatasetSpec): Dataset {
  const { n, seed } = spec;
  const place = Rng.stream(seed, 'position');
  const noise = Rng.stream(seed, 'noise');
  const splitter = Rng.stream(seed, 'split');
  const raw = new Float64Array(n * 2);
  const y = new Uint8Array(n);
  const perClass = Math.ceil(n / 2);

  for (let k = 0; k < n; k++) {
    const label = (k % 2) as 0 | 1;
    const [px, py] = PLACE[spec.dataset](k >> 1, perClass, label, place);
    raw[k * 2] = px + spec.noise * noise.normal();
    raw[k * 2 + 1] = py + spec.noise * noise.normal();
    y[k] = label;
  }

  // Stratified: each class is shuffled and cut separately.
  const train: number[] = [];
  const val: number[] = [];
  for (const label of [0, 1]) {
    const members: number[] = [];
    for (let k = 0; k < n; k++) if (y[k] === label) members.push(k);
    splitter.shuffle(members);
    const cut = Math.min(members.length - 1, Math.max(1, Math.round(members.length * spec.trainFrac)));
    train.push(...members.slice(0, cut));
    val.push(...members.slice(cut));
  }
  train.sort((a, b) => a - b);
  val.sort((a, b) => a - b);

  const norm = normalization(raw, train);
  const x = new Float64Array(n * 2);
  for (let k = 0; k < n * 2; k++) x[k] = (raw[k]! - norm.mean[k & 1]!) / norm.std[k & 1]!;
  return { n, raw, x, y, train: Uint32Array.from(train), val: Uint32Array.from(val), norm };
}

/** Mean and population standard deviation of the given rows only. */
export function normalization(raw: Float64Array, rows: ArrayLike<number>): Normalization {
  const mean: [number, number] = [0, 0];
  const std: [number, number] = [0, 0];
  for (const axis of [0, 1] as const) {
    for (let r = 0; r < rows.length; r++) mean[axis] += raw[rows[r]! * 2 + axis]!;
    mean[axis] /= rows.length;
    for (let r = 0; r < rows.length; r++) std[axis] += (raw[rows[r]! * 2 + axis]! - mean[axis]) ** 2;
    std[axis] = Math.sqrt(std[axis] / rows.length) || 1;
  }
  return { mean, std };
}
