import * as v from 'valibot';
import { ACTIVATIONS } from '../engine/activations.ts';
import { OPTIMIZERS } from '../engine/optimizer.ts';
import { DATASETS } from '../datasets/index.ts';

/** Accepted range for every numeric setting. The UI, URLs and files all use it. */
export const LIMITS = {
  n: { min: 40, max: 1000, step: 20, label: 'Points' },
  noise: { min: 0, max: 0.6, step: 0.01, label: 'Noise' },
  trainFrac: { min: 0.5, max: 0.9, step: 0.05, label: 'Training share' },
  seed: { min: 0, max: 999999, step: 1, label: 'Seed' },
  lr: { min: 0.0001, max: 10, step: 0.0001, label: 'Learning rate' },
  l2: { min: 0, max: 0.3, step: 0.0001, label: 'L2 penalty' },
  batchSize: { min: 1, max: 256, step: 1, label: 'Batch size' },
  units: { min: 1, max: 32, step: 1, label: 'Units' },
  layers: { min: 0, max: 5, step: 1, label: 'Hidden layers' },
} as const;

type LimitKey = keyof typeof LIMITS;

const real = (key: LimitKey) =>
  v.pipe(
    v.number(`${LIMITS[key].label} must be a number`),
    v.finite(`${LIMITS[key].label} must be finite`),
    v.minValue(LIMITS[key].min, `${LIMITS[key].label} must be at least ${LIMITS[key].min}`),
    v.maxValue(LIMITS[key].max, `${LIMITS[key].label} must be at most ${LIMITS[key].max}`),
  );
const whole = (key: LimitKey) =>
  v.pipe(real(key), v.integer(`${LIMITS[key].label} must be a whole number`));

export const SetupSchema = v.object({
  dataset: v.picklist(DATASETS, `Dataset must be one of ${DATASETS.join(', ')}`),
  n: whole('n'),
  noise: real('noise'),
  trainFrac: real('trainFrac'),
  seed: whole('seed'),
  hidden: v.pipe(
    v.array(whole('units'), 'Hidden layers must be a list'),
    v.maxLength(LIMITS.layers.max, `Use at most ${LIMITS.layers.max} hidden layers`),
  ),
  activation: v.picklist(ACTIVATIONS, `Activation must be one of ${ACTIVATIONS.join(', ')}`),
  optimizer: v.picklist(OPTIMIZERS, `Optimizer must be one of ${OPTIMIZERS.join(', ')}`),
  lr: real('lr'),
  l2: real('l2'),
  batchSize: whole('batchSize'),
});

export type Setup = Readonly<v.InferOutput<typeof SetupSchema>>;

export const DEFAULT_SETUP: Setup = {
  dataset: 'moons', n: 240, noise: 0.14, trainFrac: 0.7, seed: 42,
  hidden: [6, 6], activation: 'tanh',
  optimizer: 'adam', lr: 0.01, l2: 0, batchSize: 16,
};

/** Settings that may change mid-run. Everything else defines a new run. */
export const LIVE_KEYS = ['optimizer', 'lr', 'l2', 'batchSize'] as const satisfies readonly (keyof Setup)[];
export type LiveKey = (typeof LIVE_KEYS)[number];
export type LivePatch = Partial<Pick<Setup, LiveKey>>;

export const SETUP_LABELS: Record<keyof Setup, string> = {
  dataset: 'Dataset', n: 'Points', noise: 'Noise', trainFrac: 'Training share', seed: 'Seed',
  hidden: 'Hidden layers', activation: 'Activation', optimizer: 'Optimizer',
  lr: 'Learning rate', l2: 'L2 penalty', batchSize: 'Batch size',
};

export const DATASET_NAMES: Record<Setup['dataset'], string> = { moons: 'Moons', xor: 'XOR', circles: 'Circles', blobs: 'Blobs', spirals: 'Spirals' };
export const ACTIVATION_NAMES: Record<Setup['activation'], string> = { relu: 'ReLU', tanh: 'Tanh', sigmoid: 'Sigmoid', linear: 'Linear' };
export const OPTIMIZER_NAMES: Record<Setup['optimizer'], string> = { sgd: 'SGD', adam: 'Adam' };

export function formatSetting<K extends keyof Setup>(key: K, value: Setup[K]): string {
  if (key === 'hidden') {
    const hidden = value as Setup['hidden'];
    return hidden.length === 0 ? 'none (linear)' : hidden.join(' × ');
  }
  if (key === 'trainFrac') return `${Math.round((value as number) * 100)}%`;
  if (key === 'dataset') return DATASET_NAMES[value as Setup['dataset']];
  if (key === 'activation') return ACTIVATION_NAMES[value as Setup['activation']];
  if (key === 'optimizer') return OPTIMIZER_NAMES[value as Setup['optimizer']];
  if (key === 'n') return (value as number).toLocaleString('en');
  return String(value);
}

export function sameSetting(a: Setup, b: Setup, key: keyof Setup): boolean {
  return key === 'hidden' ? a.hidden.join() === b.hidden.join() : a[key] === b[key];
}

export function changedKeys(a: Setup, b: Setup): (keyof Setup)[] {
  return (Object.keys(SETUP_LABELS) as (keyof Setup)[]).filter((key) => !sameSetting(a, b, key));
}
