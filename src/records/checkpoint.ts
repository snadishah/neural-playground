import * as v from 'valibot';
import { generate } from '../datasets/index.ts';
import { networkSizes } from '../engine/network.ts';
import type { HistoryPoint } from '../engine/history.ts';
import { HISTORY_LIMIT } from '../engine/history.ts';
import type { TrainerState } from '../engine/trainer.ts';
import { SetupSchema } from '../setup/schema.ts';

export const CHECKPOINT_FORMAT = 'neural-playground/checkpoint';
export const CHECKPOINT_VERSION = 2;
/** Largest legitimate file is about 1.5 MB. */
export const MAX_FILE_BYTES = 5_000_000;

const finite = v.pipe(v.number(), v.finite());
const count = v.pipe(v.number(), v.integer(), v.minValue(0));
const uint32 = v.pipe(count, v.maxValue(0xffffffff));
const vectors = v.array(v.array(finite));
const share = v.pipe(finite, v.minValue(0), v.maxValue(1));

const HistoryPointSchema = v.object({
  step: count, epoch: finite, trainLoss: finite, valLoss: finite,
  trainAcc: share, valAcc: share, gradNorm: finite,
});

export const TuningEventSchema = v.object({
  step: count, epoch: finite,
  key: v.picklist(['optimizer', 'lr', 'l2', 'batchSize']),
  from: v.string(), to: v.string(),
});
/** A live change recorded because it affects comparability. */
export type TuningEvent = Readonly<v.InferOutput<typeof TuningEventSchema>>;

export const CheckpointSchema = v.object({
  format: v.literal(CHECKPOINT_FORMAT, 'This is not a run saved by Neural Playground'),
  version: v.literal(CHECKPOINT_VERSION),
  state: v.object({
    setup: SetupSchema,
    step: count, epoch: count, cursor: count,
    order: v.array(uint32),
    shuffleRng: v.tuple([uint32, uint32, uint32, uint32]),
    weights: vectors, biases: vectors,
    moments: v.object({ t: count, mW: vectors, vW: vectors, mb: vectors, vb: vectors }),
  }),
  split: v.object({ train: v.array(uint32), validation: v.array(uint32) }),
  history: v.pipe(v.array(HistoryPointSchema), v.maxLength(HISTORY_LIMIT + 1)),
  events: v.pipe(v.array(TuningEventSchema), v.maxLength(500)),
});
export type Checkpoint = Readonly<v.InferOutput<typeof CheckpointSchema>>;

export function makeCheckpoint(
  state: TrainerState, history: readonly HistoryPoint[], events: readonly TuningEvent[],
): Checkpoint {
  const { train, val } = generate(state.setup);
  return structuredClone({
    format: CHECKPOINT_FORMAT, version: CHECKPOINT_VERSION, state,
    split: { train: [...train], validation: [...val] },
    history, events,
  }) as unknown as Checkpoint;
}

type Raw = Record<string, unknown>;

/** Version 1 (pre-release) had no record of live changes. */
const MIGRATIONS: Record<number, (raw: Raw) => Raw> = {
  1: (raw) => ({ ...raw, version: 2, events: [] }),
};

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

/** Accepts untrusted data. Never evaluates anything it contains. */
export function parseCheckpoint(input: unknown): Parsed<Checkpoint> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return fail('This is not a run saved by Neural Playground');
  }
  let raw = input as Raw;
  if (raw.format !== CHECKPOINT_FORMAT) return fail('This is not a run saved by Neural Playground');
  if (typeof raw.version !== 'number') return fail('The file has no version number');
  if (raw.version > CHECKPOINT_VERSION) {
    return fail(`This file uses format ${raw.version}; this app reads up to ${CHECKPOINT_VERSION}`);
  }
  while (raw.version !== CHECKPOINT_VERSION) {
    const migrate = MIGRATIONS[raw.version as number];
    if (!migrate) return fail(`File format ${String(raw.version)} is not supported`);
    raw = migrate(raw);
  }
  const result = v.safeParse(CheckpointSchema, raw);
  if (!result.success) {
    const issue = result.issues[0];
    return fail(`${v.getDotPath(issue) ?? 'file'}: ${issue.message}`);
  }
  const shape = checkShapes(result.output);
  return shape === null ? { ok: true, value: result.output } : fail(shape);
}

export function parseCheckpointText(text: string): Parsed<Checkpoint> {
  if (text.length > MAX_FILE_BYTES) return fail('The file is larger than 5 MB, so it is not a saved run');
  try {
    return parseCheckpoint(JSON.parse(text));
  } catch {
    return fail('The file is damaged, or is not a saved run');
  }
}

function fail(error: string): { ok: false; error: string } {
  return { ok: false, error };
}

/** Cross-field checks a schema cannot express. Returns a problem or null. */
function checkShapes({ state, split }: Checkpoint): string | null {
  const sizes = networkSizes(state.setup.hidden);
  const layers = sizes.length - 1;
  const matches = (arrays: number[][], weights: boolean) =>
    arrays.length === layers &&
    arrays.every((a, l) => a.length === sizes[l + 1]! * (weights ? sizes[l]! : 1));
  const { mW, vW, mb, vb } = state.moments;
  if (![state.weights, mW, vW].every((a) => matches(a, true))) return 'Weight shapes do not match the hidden layers';
  if (![state.biases, mb, vb].every((a) => matches(a, false))) return 'Bias shapes do not match the hidden layers';
  if ([...vW, ...vb].some((a) => a.some((x) => x < 0))) return 'Adam second moments cannot be negative';

  const data = generate(state.setup);
  if (split.train.join() !== data.train.join() || split.validation.join() !== data.val.join()) {
    return 'The stored split does not match the one its seed produces';
  }
  if (state.cursor >= data.train.length) return 'The batch cursor is past the end of the training set';
  if ([...state.order].sort((a, b) => a - b).join() !== data.train.join()) {
    return 'The shuffled order does not contain each training point once';
  }
  return null;
}
