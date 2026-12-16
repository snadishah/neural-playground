import { beforeEach, describe, expect, it } from 'vitest';
import { Trainer } from '../../src/engine/trainer.ts';
import { EngineClient, type Port } from '../../src/worker/client.ts';
import { Controller } from '../../src/worker/controller.ts';
import type { CommandBody, EngineEvent, Frame } from '../../src/worker/protocol.ts';
import { setup, trainEpochs } from './helpers.ts';

/** Virtual clock and queue: each `now()` call costs 0.05 ms, deferred work runs on demand. */
class Bench {
  time = 0;
  tasks: { at: number; run: () => void }[] = [];
  events: EngineEvent[] = [];
  seq = 0;
  controller = new Controller({
    post: (e) => void this.events.push(structuredClone(e)),
    now: () => (this.time += 0.05),
    defer: (run, delay) => void this.tasks.push({ at: this.time + delay, run }),
  });
  send(body: CommandBody, runId = 1, seq = this.seq++) {
    this.controller.receive({ runId, seq, ...body });
  }
  run(ms: number) {
    const end = this.time + ms;
    while (this.tasks.length && this.time < end) {
      this.tasks.sort((a, b) => a.at - b.at);
      const t = this.tasks.shift()!;
      this.time = Math.max(this.time, t.at);
      t.run();
    }
  }
  settle() { this.run(1e5); }
  frames(): Frame[] { return this.events.flatMap((e) => (e.type === 'frame' ? [e.frame] : [])); }
  get last(): Frame { return this.frames().at(-1)!; }
}

let b: Bench;
beforeEach(() => {
  b = new Bench();
  b.send({ type: 'init', setup: setup() });
  b.settle();
});

describe('worker controller', () => {
  it('starts idle with metrics and a refined surface', () => {
    expect(b.last).toMatchObject({ phase: 'idle', step: 0 });
    expect(b.events.at(-1)).toMatchObject({ type: 'surface', refined: true });
  });
  it('one step command performs exactly one unit', () => {
    b.send({ type: 'stepBatch' });
    expect(b.last).toMatchObject({ step: 1, phase: 'paused' });
    b.send({ type: 'stepEpoch' });
    expect(b.last).toMatchObject({ step: 11, completedEpochs: 1, epoch: 1 }); // 168 points / 16
    b.send({ type: 'stepEpoch' });
    expect(b.last).toMatchObject({ step: 22, completedEpochs: 2 });
  });
  it('pause freezes the model', () => {
    b.send({ type: 'train', until: null });
    b.run(300);
    b.send({ type: 'pause' });
    const frozen = b.last;
    expect(frozen.step).toBeGreaterThan(0);
    expect(frozen.phase).toBe('paused');
    b.settle();
    b.send({ type: 'snapshot' });
    const state = b.events.at(-1)!;
    expect(state.type === 'state' && state.state.step).toBe(frozen.step);
  });
  it('training in slices equals training in one go', () => {
    b.send({ type: 'train', until: 7 });
    b.settle();
    b.send({ type: 'snapshot' });
    const e = b.events.at(-1)!;
    expect(e.type === 'state' && e.state).toEqual(trainEpochs(setup(), 7).state);
  });
  it('throttles frames to about 15 per second', () => {
    b.events = [];
    b.send({ type: 'train', until: null });
    b.run(2000);
    b.send({ type: 'pause' });
    expect(b.frames().length).toBeGreaterThan(20);
    expect(b.frames().length).toBeLessThanOrEqual(33);
  });
  it('honours the chosen pace', () => {
    b.send({ type: 'pace', epochsPerSecond: 4 });
    b.send({ type: 'train', until: null });
    b.run(3000);
    b.send({ type: 'pause' });
    expect(b.last.epoch).toBeGreaterThan(11);
    expect(b.last.epoch).toBeLessThan(13);
  });
  it('applies a pace chosen before the first run', () => {
    b = new Bench();
    b.send({ type: 'pace', epochsPerSecond: 4 }, 0);
    b.send({ type: 'init', setup: setup() });
    b.send({ type: 'train', until: null });
    b.run(3000);
    b.send({ type: 'pause' });
    expect(b.last.epoch).toBeGreaterThan(11);
    expect(b.last.epoch).toBeLessThan(13);
  });
  it('ignores stale runs, replayed sequence numbers and repeated Train', () => {
    b.send({ type: 'stepBatch' }, 0);
    expect(b.last.step).toBe(0);
    b.send({ type: 'stepBatch' }, 1, 0);
    expect(b.last.step).toBe(0);
    b.send({ type: 'train', until: 2 });
    b.send({ type: 'train', until: null });
    b.settle();
    expect(b.last).toMatchObject({ completedEpochs: 2, phase: 'paused' });
  });
  it('rejects malformed commands without changing state', () => {
    for (const bad of [null, 'x', {}, { runId: 1, seq: 99, type: 'eval' }, { runId: 1, seq: 99, type: 'init', setup: { n: 1e9 } }]) {
      b.controller.receive(bad);
      expect(b.events.at(-1)!.type).toBe('rejected');
    }
    b.send({ type: 'inspect', index: 900 });
    expect(b.events.at(-1)).toMatchObject({ type: 'rejected', reason: 'Point 900 does not exist' });
  });
  it('refuses to step or trace while training', () => {
    b.send({ type: 'train', until: null });
    b.send({ type: 'inspect', index: 0 });
    expect(b.events.at(-1)).toMatchObject({ type: 'rejected', reason: 'Pause before tracing' });
    b.send({ type: 'stepBatch' });
    expect(b.events.at(-1)).toMatchObject({ type: 'rejected', reason: 'Pause before stepping' });
  });
  it('tracing leaves the model untouched', () => {
    b.send({ type: 'stepBatch' });
    b.send({ type: 'snapshot' });
    const before = b.events.at(-1)!;
    b.send({ type: 'inspect', index: 3 });
    b.send({ type: 'inspect', index: 4 });
    b.send({ type: 'snapshot' });
    const after = b.events.at(-1)!;
    expect(after.type === 'state' && after.state).toEqual(before.type === 'state' && before.state);
  });
  it('halts on divergence and offers a finite state to restore', () => {
    b.send({ type: 'init', setup: setup({ activation: 'relu', hidden: [32, 32, 32], optimizer: 'sgd', lr: 10, l2: 0.3 }) }, 2);
    b.send({ type: 'train', until: null }, 2);
    b.settle();
    const halted = b.events.find((e) => e.type === 'halted')!;
    expect(b.last.phase).toBe('halted');
    const healthy = halted.type === 'halted' ? halted.healthy : null!;
    expect(Number.isFinite(Trainer.from(healthy).evaluate().trainLoss)).toBe(true);
    b.send({ type: 'restore', state: healthy }, 3);
    expect(['idle', 'paused']).toContain(b.last.phase);
  });
  it('reset returns to the seeded starting weights and clears moments', () => {
    b.send({ type: 'train', until: 3 });
    b.settle();
    b.send({ type: 'reset' });
    b.send({ type: 'snapshot' });
    const e = b.events.at(-1)!;
    expect(e.type === 'state' && e.state).toEqual(new Trainer(setup()).state);
  });
});

describe('engine client', () => {
  it('drops events from an older run and rejects its snapshots', async () => {
    const posted: any[] = [];
    const port: Port = { postMessage: (m) => posted.push(m), onmessage: null, onerror: null, onmessageerror: null, terminate() {} };
    const seen: EngineEvent[] = [];
    let crash = '';
    const client = new EngineClient(() => port, (e) => seen.push(e), (m) => (crash = m));
    client.start();
    client.open({ type: 'init', setup: setup() });
    const old = client.snapshot();
    client.open({ type: 'init', setup: setup({ seed: 2 }) });
    await expect(old).rejects.toThrow('new run');
    const deliver = (data: unknown) => port.onmessage!({ data } as MessageEvent);
    deliver({ runId: 1, seq: 0, ack: 0, type: 'rejected', reason: 'old' });
    deliver({ runId: 2, seq: 5, ack: 0, type: 'rejected', reason: 'new' });
    deliver({ runId: 2, seq: 5, ack: 0, type: 'rejected', reason: 'replay' });
    expect(seen.map((e) => e.type === 'rejected' && e.reason)).toEqual(['new']);
    expect(posted.map((p) => p.seq)).toEqual([0, 1, 2]);
    deliver({ nonsense: true });
    expect(crash).toMatch(/unreadable/);
  });
});
