import type { HistoryPoint } from '../engine/history.ts';
import { createWorkspace } from '../engine/network.ts';
import { blankUnitFields, fillSurfaceRows, type Domain, type Surface } from '../engine/surface.ts';
import { Tape } from '../engine/tape.ts';
import { buildTrace } from '../engine/trace.ts';
import { Trainer, type Metrics, type TrainerState } from '../engine/trainer.ts';
import { parseCommand, type EngineEvent, type EnginePhase, type EventBody } from './protocol.ts';

/** Longest uninterrupted stretch of work. Bounds how late a pause can be seen. */
const SLICE_MS = 8;
/** About 15 visual updates per second. */
const FRAME_MS = 1000 / 15;
/** Each is a multiple of 20, plus 1, so unit pictures fall exactly on samples. */
const COARSE_RES = [21, 41, 61, 81] as const;
const COARSE_BUDGET_MS = 6;
export const REFINED_RES = 161;
const HEALTHY_EVERY_EPOCHS = 50;

export interface Host {
  readonly post: (event: EngineEvent, transfer: ArrayBuffer[]) => void;
  readonly now: () => number;
  /** Runs `task` later, after pending messages have had a chance to arrive. */
  readonly defer: (task: () => void, delayMs: number) => void;
}

/** Owns one experiment at a time. Contains no worker globals, so it is unit-tested directly. */
export class Controller {
  private trainer: Trainer | null = null;
  /** An earlier recorded state on show. The live trainer is untouched while it is set. */
  private rewound: Trainer | null = null;
  private tape = new Tape();
  private phase: EnginePhase = 'idle';
  private runId = -1;
  private lastSeq = -1;
  private eventSeq = 0;
  private domain: Domain = { x0: -2, x1: 2, y0: -2, y1: 2 };
  private epochsPerSecond: number | null = null;
  private until: number | null = null;
  /** Changes whenever scheduled work becomes obsolete. */
  private generation = 0;
  private pending: HistoryPoint[] = [];
  private healthy: { state: TrainerState; loss: number } | null = null;
  private frameAt = 0;
  private frameStep = 0;
  private paceAt = 0;
  private paceEpoch = 0;
  private cellMs = 0;
  private readonly host: Host;

  constructor(host: Host) {
    this.host = host;
  }

  receive(data: unknown): void {
    const command = parseCommand(data);
    if (!command) {
      this.send({ type: 'rejected', reason: 'The engine received a malformed command' });
      return;
    }
    // Pace belongs to the worker, not to a run, so it also applies before the first one.
    if (command.type === 'pace') {
      if (command.seq <= this.lastSeq) return;
      this.lastSeq = command.seq;
      this.epochsPerSecond = command.epochsPerSecond;
      this.anchorPace();
      return;
    }
    const opens = command.type === 'init' || command.type === 'restore' || command.type === 'reset';
    const stale = command.seq <= this.lastSeq || (opens ? command.runId < this.runId : command.runId !== this.runId);
    if (stale) return;
    this.lastSeq = command.seq;

    if (opens) {
      if (command.type === 'reset') {
        if (!this.trainer) return;
        this.runId = command.runId;
        this.open(new Trainer(this.trainer.setup));
        return;
      }
      this.runId = command.runId;
      this.open(command.type === 'init' ? new Trainer(command.setup) : Trainer.from(command.state));
      return;
    }
    const trainer = this.trainer;
    if (!trainer) return;
    const changes = command.type === 'train' || command.type === 'stepBatch' || command.type === 'stepEpoch' || command.type === 'tune';
    if (this.rewound && changes) {
      this.send({ type: 'rejected', reason: 'Return to the newest step, or continue from this one, before changing the run' });
      return;
    }

    switch (command.type) {
      case 'train':
        if (this.phase === 'training' || this.phase === 'halted') break;
        if (command.until !== null && trainer.epoch >= command.until) {
          this.publish();
          break;
        }
        this.startTraining(command.until);
        break;
      case 'pause':
        if (this.phase === 'training') this.stop('paused');
        else this.publish();
        break;
      case 'stepBatch':
      case 'stepEpoch': {
        if (this.phase === 'training' || this.phase === 'halted') {
          this.send({ type: 'rejected', reason: 'Pause before stepping' });
          break;
        }
        this.remember();
        this.record(true);
        const result = command.type === 'stepBatch' ? trainer.stepBatch() : trainer.stepEpoch();
        if (result.ok) {
          this.pending.push(trainer.historyPoint());
          this.stop('paused');
        } else {
          this.halt();
        }
        break;
      }
      case 'tune':
        trainer.tune(command.patch);
        this.anchorPace();
        this.tape.record(trainer.state);
        if (this.phase !== 'training') this.publish();
        break;
      case 'view':
        this.domain = command.domain;
        if (this.phase !== 'training') this.refine();
        break;
      case 'inspect':
        if (this.phase === 'training') {
          this.send({ type: 'rejected', reason: 'Pause before tracing' });
        } else if (command.index >= trainer.data.n) {
          this.send({ type: 'rejected', reason: `Point ${command.index} does not exist` });
        } else {
          this.send({ type: 'trace', trace: buildTrace(this.shown, command.index) });
        }
        break;
      case 'snapshot':
        this.send({ type: 'state', state: trainer.state });
        break;
      case 'rewind': {
        if (this.phase !== 'paused') {
          this.send({ type: 'rejected', reason: 'Pause before rewinding' });
          break;
        }
        const state = command.step === null || command.step >= trainer.step ? null : this.tape.nearest(command.step);
        this.rewound = state && state.step < trainer.step ? Trainer.from(state) : null;
        this.publish();
        this.preview();
        this.refine();
        break;
      }
      case 'fork':
        if (!this.rewound) break;
        this.trainer = this.rewound;
        this.rewound = null;
        this.tape.cut(this.trainer.step);
        this.healthy = null;
        this.stop(this.trainer.step === 0 ? 'idle' : 'paused');
        break;
    }
  }

  /** The state every picture and number describes. */
  private get shown(): Trainer {
    return this.rewound ?? this.trainer!;
  }

  private open(trainer: Trainer): void {
    this.trainer = trainer;
    this.rewound = null;
    this.tape = new Tape();
    this.record(true);
    this.healthy = null;
    this.pending = [trainer.historyPoint()];
    this.stop(trainer.step === 0 ? 'idle' : 'paused');
  }

  private startTraining(until: number | null): void {
    this.remember();
    this.phase = 'training';
    this.until = until;
    this.frameStep = this.trainer!.step;
    this.frameAt = this.host.now();
    this.anchorPace();
    const generation = ++this.generation;
    this.publish();
    this.host.defer(() => this.tick(generation), 0);
  }

  private anchorPace(): void {
    this.paceAt = this.host.now();
    this.paceEpoch = this.trainer?.progress ?? 0;
  }

  private tick(generation: number): void {
    if (generation !== this.generation) return;
    const trainer = this.trainer!;
    const { now } = this.host;
    const started = now();
    const allowed = this.epochsPerSecond === null
      ? Infinity
      : this.paceEpoch + ((started - this.paceAt) / 1000) * this.epochsPerSecond;

    while (trainer.progress < allowed && now() - started < SLICE_MS) {
      const epoch = trainer.epoch;
      if (!trainer.stepBatch().ok) {
        this.halt();
        return;
      }
      this.record();
      if (trainer.epoch === epoch) continue;
      const metrics = trainer.evaluate();
      this.pending.push(trainer.historyPoint(metrics));
      if (trainer.epoch % HEALTHY_EVERY_EPOCHS === 0) this.remember(metrics);
      if (this.until !== null && trainer.epoch >= this.until) {
        this.stop('paused');
        return;
      }
    }

    if (now() - this.frameAt >= FRAME_MS) {
      this.publish();
      this.preview();
    }
    this.host.defer(() => this.tick(generation), trainer.progress >= allowed ? 4 : 0);
  }

  /** Leaves training (or stays stopped), reports exact numbers, then refines the surface. */
  private stop(phase: 'idle' | 'paused'): void {
    this.generation++;
    this.phase = phase;
    this.record(true);
    this.publish();
    this.refine();
  }

  private halt(): void {
    this.generation++;
    this.phase = 'halted';
    this.publish();
    this.send({ type: 'halted', step: this.trainer!.step, healthy: this.healthy!.state });
  }

  /** Keeps the latest state whose loss is no worse than the one training started from. */
  private remember(metrics: Metrics = this.trainer!.evaluate()): void {
    const loss = metrics.trainLoss;
    if (!Number.isFinite(loss)) return;
    if (this.healthy && loss > this.healthy.loss) return;
    this.healthy = { state: this.trainer!.state, loss };
  }

  /** Adds the live state to the tape when it is due, or always when `now`. */
  private record(now = false): void {
    if (now || this.tape.wants(this.trainer!.step)) this.tape.record(this.trainer!.state);
  }

  private publish(): void {
    const trainer = this.shown;
    const now = this.host.now();
    const elapsed = now - this.frameAt;
    const rate = this.phase === 'training' && elapsed > 0 ? ((trainer.step - this.frameStep) * 1000) / elapsed : 0;
    this.frameAt = now;
    this.frameStep = trainer.step;
    const stats = trainer.unitStats();
    const logits = new Float64Array(trainer.data.n);
    const metrics = trainer.evaluate(logits);
    const points = this.pending;
    this.pending = [];
    this.send({
      type: 'frame',
      points: points.filter((p) => Object.values(p).every(Number.isFinite)),
      frame: {
        phase: this.phase,
        setup: trainer.setup,
        step: trainer.step,
        epoch: trainer.progress,
        completedEpochs: trainer.epoch,
        metrics,
        logits,
        weights: trainer.net.layers.map((l) => l.W.slice()),
        biases: trainer.net.layers.map((l) => l.b.slice()),
        unitMean: stats.mean,
        unitActive: stats.active,
        updatesPerSecond: rate,
        rewoundFrom: this.rewound ? this.trainer!.step : null,
        tape: this.phase === 'training' ? [] : this.tape.marks,
      },
    });
  }

  private blankSurface(res: number): Surface {
    return { domain: this.domain, res, p: new Float32Array(res * res) };
  }

  /** One coarse surface, sized so this network fits the time budget. */
  private preview(): void {
    const { net, data } = this.shown;
    const affordable = this.cellMs > 0 ? COARSE_BUDGET_MS / this.cellMs : 0;
    const res = [...COARSE_RES].reverse().find((r) => r * r <= affordable) ?? COARSE_RES[0];
    const surface = this.blankSurface(res);
    const units = blankUnitFields(net);
    const started = this.host.now();
    fillSurfaceRows(net, data.norm, surface, 0, res, createWorkspace(net, res), new Float64Array(res * 2), units);
    const measured = (this.host.now() - started) / (res * res);
    this.cellMs = this.cellMs > 0 ? 0.7 * this.cellMs + 0.3 * measured : Math.max(measured, 1e-6);
    this.send({ type: 'surface', surface, units, refined: false }, [surface.p.buffer as ArrayBuffer, units.buffer as ArrayBuffer]);
  }

  /** Full-resolution surface, computed in slices that any later command cancels. */
  private refine(): void {
    const generation = ++this.generation;
    const { net, data } = this.shown;
    const units = blankUnitFields(net);
    const surface = this.blankSurface(REFINED_RES);
    const ws = createWorkspace(net, REFINED_RES);
    const row = new Float64Array(REFINED_RES * 2);
    let next = 0;
    const work = () => {
      if (generation !== this.generation) return;
      const started = this.host.now();
      while (next < REFINED_RES && this.host.now() - started < SLICE_MS) {
        fillSurfaceRows(net, data.norm, surface, next, ++next, ws, row, units);
      }
      if (next < REFINED_RES) this.host.defer(work, 0);
      else this.send({ type: 'surface', surface, units, refined: true }, [surface.p.buffer as ArrayBuffer, units.buffer as ArrayBuffer]);
    };
    work();
  }

  private send(body: EventBody, transfer: ArrayBuffer[] = []): void {
    const envelope = { runId: Math.max(0, this.runId), seq: this.eventSeq++, ack: Math.max(0, this.lastSeq) };
    this.host.post({ ...envelope, ...body } as EngineEvent, transfer);
  }
}
