import type { HistoryPoint } from '../engine/history.ts';
import { Trainer } from '../engine/trainer.ts';
import { makeCheckpoint, type TuningEvent } from '../records/checkpoint.ts';
import { DEFAULT_PREFS } from '../records/prefs.ts';
import { RUN_LIMIT, seedLibrary, type RunRecord } from '../records/runs.ts';
import { DEFAULT_SETUP, type Setup } from '../setup/schema.ts';

/**
 * Worst realistic data, for looking at the interface in development with
 * `?data=worst`, `?data=one` or `?data=empty`. Runs are trained for real; `days`
 * then relabels their steps as a run left on for that long. Nothing here is in a
 * production build, and the browser's own saved runs are never read or written.
 */
export const MODES = ['worst', 'one', 'empty'] as const;
export type Mode = (typeof MODES)[number];

const NOW = Date.now();

function record(id: string, patch: Partial<Setup>, options: { steps: number; stretch?: number; agoMs?: number; events?: TuningEvent[] }): RunRecord {
  const trainer = new Trainer({ ...DEFAULT_SETUP, ...patch });
  const { steps, stretch = 1, agoMs = 0, events = [] } = options;
  const history: HistoryPoint[] = [trainer.historyPoint()];
  for (let i = 0; i < steps; i++) {
    if (!trainer.stepBatch().ok) break;
    history.push(trainer.historyPoint());
  }
  const state = trainer.state;
  const long = { ...state, step: state.step * stretch, epoch: Math.floor((state.step * stretch) / Math.ceil(state.order.length / state.setup.batchSize)) };
  const points = history.map((p) => ({ ...p, step: p.step * stretch, epoch: p.epoch * stretch }));
  return { id, savedAt: NOW - agoMs, checkpoint: makeCheckpoint(long, points, events) };
}

function worst(): RunRecord[] {
  const huge: Partial<Setup> = {
    dataset: 'spirals', n: 1000, noise: 0.6, trainFrac: 0.9, seed: 999999, hidden: [32, 32, 32, 32, 32],
    activation: 'sigmoid', lr: 0.0001, l2: 0.0001, batchSize: 1,
  };
  const events: TuningEvent[] = Array.from({ length: 12 }, (_, i) => ({
    step: (i + 4) * 90000, epoch: (i + 4) * 100, key: 'batchSize', from: String(256 - i), to: String(255 - i),
  }));
  const runs = [
    record('overnight', huge, { steps: 40, stretch: 90000, events }),
    record('wild', { dataset: 'circles', hidden: [32, 32, 32], activation: 'relu', optimizer: 'sgd', lr: 4, seed: 999998, batchSize: 256 }, { steps: 6, agoMs: 60_000 }),
  ];
  while (runs.length < RUN_LIMIT) {
    const i = runs.length;
    runs.push(record(`run-${i}`, i % 2 ? { ...huge, seed: 999000 + i, n: 200, hidden: [32, 32, 32, 32, 32] } : { dataset: 'xor', hidden: [], seed: i }, { steps: 2, stretch: 1000 ** (i % 3), agoMs: i * 86_400_000 }));
  }
  return runs;
}

const PICTURES: Record<Mode, () => RunRecord[]> = {
  worst,
  one: () => [record('single', { n: 40, hidden: [1], batchSize: 1, trainFrac: 0.9 }, { steps: 1 })],
  empty: () => [],
};

export function requestedMode(): Mode | null {
  return MODES.find((m) => m === new URLSearchParams(location.search).get('data')) ?? null;
}

export function installFixtures(mode: Mode): void {
  const runs = PICTURES[mode]();
  seedLibrary(runs);
  // Preferences live in memory for this visit, so looking at fixtures changes nothing on disk.
  const memory = new Map([['neural-playground:prefs', JSON.stringify({
    ...DEFAULT_PREFS, version: 1, lastRun: runs[0]?.id ?? null, baseline: runs[1]?.id ?? null,
    counters: mode === 'worst' ? { ...DEFAULT_PREFS.counters, runs: 1284, journeys: 1000000, days: 365 } : DEFAULT_PREFS.counters,
  })]]);
  Storage.prototype.getItem = (key) => memory.get(key) ?? null;
  Storage.prototype.setItem = (key, value) => void memory.set(key, value);
}
