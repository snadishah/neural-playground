import { beforeEach, describe, expect, it } from 'vitest';
import { activate, sigmoid } from '../../src/engine/activations.ts';
import { createWorkspace, forward } from '../../src/engine/network.ts';
import { blankUnitFields, fillSurfaceRows, TILE_RES, type Surface } from '../../src/engine/surface.ts';
import { Tape } from '../../src/engine/tape.ts';
import { Trainer } from '../../src/engine/trainer.ts';
import { Controller } from '../../src/worker/controller.ts';
import type { CommandBody, EngineEvent } from '../../src/worker/protocol.ts';
import { setup, trainEpochs } from './helpers.ts';

describe('unit pictures', () => {
  it('hold exactly what each unit outputs at each sampled place', () => {
    const { net, data } = trainEpochs(setup({ hidden: [5, 3] }), 4);
    const domain = { x0: -2, x1: 3, y0: -1, y1: 2 };
    for (const res of [21, 41, 161]) {
      const surface: Surface = { domain, res, p: new Float32Array(res * res) };
      const units = blankUnitFields(net);
      const ws = createWorkspace(net, res);
      const row = new Float64Array(res * 2);
      // In uneven slices, as the worker does it.
      for (let r = 0; r < res;) fillSurfaceRows(net, data.norm, surface, r, r = Math.min(res, r + 7), ws, row, units);
      expect(units.length).toBe(9 * TILE_RES ** 2);
      const one = createWorkspace(net, 1);
      for (const [r, c] of [[0, 0], [3, 17], [20, 20], [11, 4]] as const) {
        const raw = [domain.x0 + (5 * c) / 20, domain.y0 + (3 * r) / 20];
        const input = Float64Array.from(raw, (v, d) => (v - data.norm.mean[d]!) / data.norm.std[d]!);
        const logit = forward(net, input, 1, one)[0]!;
        const at = (unit: number) => units[unit * TILE_RES ** 2 + r * TILE_RES + c]!;
        expect(at(2)).toBeCloseTo(one.a[0]![2]!, 5);
        expect(at(2)).toBeCloseTo(activate('tanh', one.z[0]![2]!), 5);
        expect(at(5 + 1)).toBeCloseTo(one.a[1]![1]!, 5);
        expect(at(8)).toBeCloseTo(sigmoid(logit), 5);
      }
    }
  });
});

describe('tape', () => {
  it('keeps every early step, stays small and always ends at the newest state', () => {
    const tape = new Tape();
    const base = new Trainer(setup()).state;
    for (let step = 0; step <= 200_000; step++) if (tape.wants(step)) tape.record({ ...base, step });
    tape.record({ ...base, step: 200_000 });
    const steps = tape.marks.map((m) => m.step);
    expect(steps.slice(0, 13)).toEqual(Array.from({ length: 13 }, (_, k) => k));
    expect(steps.at(-1)).toBe(200_000);
    expect(steps.length).toBeLessThan(170);
    expect(steps).toEqual([...new Set(steps)].sort((a, b) => a - b));
  });
  it('stepping by hand does not make it grow without bound', () => {
    const tape = new Tape();
    const base = new Trainer(setup()).state;
    for (let step = 0; step <= 5000; step++) {
      tape.record({ ...base, step });
      expect(tape.marks.at(-1)!.step).toBe(step);
    }
    expect(tape.marks.length).toBeLessThan(120);
  });
});

describe('rewinding', () => {
  let events: EngineEvent[];
  let tasks: (() => void)[];
  let controller: Controller;
  let time = 0;
  let seq = 0;
  const send = (body: CommandBody) => {
    controller.receive({ runId: 1, seq: seq++, ...body });
    while (tasks.length) tasks.shift()!();
  };
  const frame = () => events.flatMap((e) => (e.type === 'frame' ? [e.frame] : [])).at(-1)!;
  const live = () => {
    send({ type: 'snapshot' });
    const e = events.at(-1)!;
    return e.type === 'state' ? e.state : null!;
  };
  beforeEach(() => {
    events = [];
    tasks = [];
    seq = 0;
    controller = new Controller({ post: (e) => void events.push(structuredClone(e)), now: () => (time += 0.05), defer: (run) => void tasks.push(run) });
    send({ type: 'init', setup: setup() });
    send({ type: 'train', until: 6 });
  });

  it('shows the real network from that step and leaves the live one alone', () => {
    const before = live();
    const mark = frame().tape.find((m) => m.step > 25)!;
    send({ type: 'rewind', step: mark.step });
    const replay = new Trainer(setup());
    for (let s = 0; s < mark.step; s++) replay.stepBatch();
    expect(frame()).toMatchObject({ step: mark.step, epoch: mark.epoch, rewoundFrom: before.step, metrics: replay.evaluate() });
    expect(frame().weights.map((w) => [...w])).toEqual(replay.state.weights);
    const surface = events.at(-1)!;
    expect(surface).toMatchObject({ type: 'surface', refined: true });
    const expected = new Float32Array(161 * 161);
    if (surface.type === 'surface') {
      fillSurfaceRows(replay.net, replay.data.norm, { ...surface.surface, p: expected }, 0, 161, createWorkspace(replay.net, 161), new Float64Array(322));
      expect(surface.surface.p).toEqual(expected);
    }
    expect(live()).toEqual(before);
    send({ type: 'rewind', step: null });
    expect(frame()).toMatchObject({ step: before.step, rewoundFrom: null });
    expect(live()).toEqual(before);
  });
  it('refuses to change the run until it is told which one to continue', () => {
    send({ type: 'rewind', step: 5 });
    for (const body of [{ type: 'stepBatch' }, { type: 'train', until: null }, { type: 'tune', patch: { lr: 1 } }] as const) {
      send(body);
      expect(events.at(-1)!.type).toBe('rejected');
    }
  });
  it('continuing from an earlier state repeats the same future exactly', () => {
    const end = live();
    send({ type: 'rewind', step: 9 });
    send({ type: 'fork' });
    expect(frame()).toMatchObject({ step: 9, rewoundFrom: null });
    expect(frame().tape.at(-1)!.step).toBe(9);
    send({ type: 'train', until: 6 });
    expect(live()).toEqual(end);
  });
  it('can rewind to the untrained start', () => {
    send({ type: 'rewind', step: 0 });
    expect(frame().weights.map((w) => [...w])).toEqual(new Trainer(setup()).state.weights);
    send({ type: 'fork' });
    expect(frame().phase).toBe('idle');
  });
  it('is refused while training', () => {
    controller.receive({ runId: 1, seq: seq++, type: 'train', until: null });
    controller.receive({ runId: 1, seq: seq++, type: 'rewind', step: 2 });
    expect(events.at(-1)).toMatchObject({ type: 'rejected', reason: 'Pause before rewinding' });
  });
});
