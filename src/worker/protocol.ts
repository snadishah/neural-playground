import * as v from 'valibot';
import type { HistoryPoint } from '../engine/history.ts';
import type { Domain, Surface, UnitFields } from '../engine/surface.ts';
import type { Mark } from '../engine/tape.ts';
import type { Trace } from '../engine/trace.ts';
import type { Metrics, TrainerState } from '../engine/trainer.ts';
import { LIMITS, SetupSchema, type LivePatch, type Setup } from '../setup/schema.ts';

/**
 * Main → worker. `runId` names the experiment a command is meant for and `seq`
 * increases with every command, so either side can discard what is stale.
 */
export type Command = { readonly runId: number; readonly seq: number } & (
  | { readonly type: 'init'; readonly setup: Setup }
  | { readonly type: 'restore'; readonly state: TrainerState }
  | { readonly type: 'reset' }
  | { readonly type: 'train'; readonly until: number | null }
  | { readonly type: 'pause' }
  | { readonly type: 'stepBatch' }
  | { readonly type: 'stepEpoch' }
  | { readonly type: 'tune'; readonly patch: LivePatch }
  | { readonly type: 'pace'; readonly epochsPerSecond: number | null }
  | { readonly type: 'view'; readonly domain: Domain }
  | { readonly type: 'inspect'; readonly index: number }
  | { readonly type: 'snapshot' }
  /** Shows the recorded state nearest to `step`. Null returns to the newest one. */
  | { readonly type: 'rewind'; readonly step: number | null }
  /** Makes the state on show the live one and forgets everything after it. */
  | { readonly type: 'fork' }
);
export type CommandBody = Command extends infer C ? (C extends Command ? Omit<C, 'runId' | 'seq'> : never) : never;

export type EnginePhase = 'idle' | 'training' | 'paused' | 'halted';

export interface Frame {
  readonly phase: EnginePhase;
  readonly setup: Setup;
  readonly step: number;
  readonly epoch: number;
  readonly completedEpochs: number;
  readonly metrics: Metrics;
  /** Raw output for every point, by dataset index, under exactly these weights. */
  readonly logits: Float64Array;
  readonly weights: readonly Float64Array[];
  readonly biases: readonly Float64Array[];
  readonly unitMean: readonly Float64Array[];
  readonly unitActive: readonly Float64Array[];
  /** Measured over the last frame interval while training, otherwise 0. */
  readonly updatesPerSecond: number;
  /** The newest step when an earlier, recorded state is on show, otherwise null. */
  readonly rewoundFrom: number | null;
  /** Where the run can be rewound to. Empty while training. */
  readonly tape: readonly Mark[];
}

/** Worker → main. `ack` is the last command the worker had handled. */
export type EngineEvent = { readonly runId: number; readonly seq: number; readonly ack: number } & (
  | { readonly type: 'frame'; readonly frame: Frame; readonly points: readonly HistoryPoint[] }
  | { readonly type: 'surface'; readonly surface: Surface; readonly units: UnitFields; readonly refined: boolean }
  | { readonly type: 'trace'; readonly trace: Trace }
  | { readonly type: 'state'; readonly state: TrainerState }
  | { readonly type: 'halted'; readonly step: number; readonly healthy: TrainerState }
  | { readonly type: 'rejected'; readonly reason: string }
);
export type EventBody = EngineEvent extends infer E ? (E extends EngineEvent ? Omit<E, 'runId' | 'seq' | 'ack'> : never) : never;

const id = v.pipe(v.number(), v.integer(), v.minValue(0));
const finite = v.pipe(v.number(), v.finite());
const envelope = { runId: id, seq: id };
const DomainSchema = v.pipe(
  v.object({ x0: finite, x1: finite, y0: finite, y1: finite }),
  v.check((d) => d.x1 > d.x0 && d.y1 > d.y0, 'Domain must have a positive area'),
);
const { lr, l2, batchSize, optimizer } = SetupSchema.entries;

const CommandSchema = v.variant('type', [
  v.object({ ...envelope, type: v.literal('init'), setup: SetupSchema }),
  // Shapes were validated by parseCheckpoint or produced by this worker.
  v.object({ ...envelope, type: v.literal('restore'), state: v.looseObject({ setup: SetupSchema }) }),
  v.object({ ...envelope, type: v.literal('reset') }),
  v.object({ ...envelope, type: v.literal('train'), until: v.nullable(id) }),
  v.object({ ...envelope, type: v.literal('pause') }),
  v.object({ ...envelope, type: v.literal('stepBatch') }),
  v.object({ ...envelope, type: v.literal('stepEpoch') }),
  v.object({
    ...envelope, type: v.literal('tune'),
    patch: v.partial(v.object({ lr, l2, batchSize, optimizer })),
  }),
  v.object({ ...envelope, type: v.literal('pace'), epochsPerSecond: v.nullable(v.pipe(finite, v.gtValue(0))) }),
  v.object({ ...envelope, type: v.literal('view'), domain: DomainSchema }),
  v.object({ ...envelope, type: v.literal('inspect'), index: v.pipe(id, v.maxValue(LIMITS.n.max - 1)) }),
  v.object({ ...envelope, type: v.literal('snapshot') }),
  v.object({ ...envelope, type: v.literal('rewind'), step: v.nullable(id) }),
  v.object({ ...envelope, type: v.literal('fork') }),
]);

export function parseCommand(data: unknown): Command | null {
  const result = v.safeParse(CommandSchema, data);
  return result.success ? (result.output as unknown as Command) : null;
}

const floats = v.array(v.instance(Float64Array));
const EventSchema = v.variant('type', [
  v.object({
    ...envelope, ack: id, type: v.literal('frame'), points: v.array(v.looseObject({ step: id })),
    frame: v.looseObject({
      phase: v.picklist(['idle', 'training', 'paused', 'halted']), setup: SetupSchema, step: id, epoch: finite,
      logits: v.instance(Float64Array), weights: floats, biases: floats, unitMean: floats, unitActive: floats,
      rewoundFrom: v.nullable(id), tape: v.array(v.object({ step: id, epoch: finite })),
    }),
  }),
  v.object({
    ...envelope, ack: id, type: v.literal('surface'), refined: v.boolean(), units: v.instance(Float32Array),
    surface: v.object({ domain: DomainSchema, res: id, p: v.instance(Float32Array) }),
  }),
  v.object({ ...envelope, ack: id, type: v.literal('trace'), trace: v.looseObject({ step: id }) }),
  v.object({ ...envelope, ack: id, type: v.literal('state'), state: v.looseObject({ setup: SetupSchema }) }),
  v.object({
    ...envelope, ack: id, type: v.literal('halted'), step: id, healthy: v.looseObject({ setup: SetupSchema }),
  }),
  v.object({ ...envelope, ack: id, type: v.literal('rejected'), reason: v.string() }),
]);

export function parseEvent(data: unknown): EngineEvent | null {
  const result = v.safeParse(EventSchema, data);
  return result.success ? (result.output as unknown as EngineEvent) : null;
}
