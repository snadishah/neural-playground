import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { Trainer } from '../../src/engine/trainer.ts';
import { makeCheckpoint, parseCheckpoint, parseCheckpointText, type Checkpoint } from '../../src/records/checkpoint.ts';
import { changedKeys, DEFAULT_SETUP, formatSetting, type Setup } from '../../src/setup/schema.ts';
import { decodeSetup, encodeSetup } from '../../src/setup/share.ts';
import { DATASETS } from '../../src/datasets/index.ts';
import { ACTIVATIONS } from '../../src/engine/activations.ts';
import { OPTIMIZERS } from '../../src/engine/optimizer.ts';
import { setup, trainEpochs } from './helpers.ts';

const anySetup: fc.Arbitrary<Setup> = fc.record({
  dataset: fc.constantFrom(...DATASETS),
  n: fc.integer({ min: 40, max: 1000 }),
  noise: fc.double({ min: 0, max: 0.6, noNaN: true }),
  trainFrac: fc.double({ min: 0.5, max: 0.9, noNaN: true }),
  seed: fc.integer({ min: 0, max: 999999 }),
  hidden: fc.array(fc.integer({ min: 1, max: 32 }), { maxLength: 5 }),
  activation: fc.constantFrom(...ACTIVATIONS),
  optimizer: fc.constantFrom(...OPTIMIZERS),
  lr: fc.double({ min: 0.0001, max: 10, noNaN: true }),
  l2: fc.double({ min: 0, max: 0.3, noNaN: true }),
  batchSize: fc.integer({ min: 1, max: 256 }),
});

describe('share links', () => {
  it('round-trips every valid setup', () => {
    fc.assert(fc.property(anySetup, (s) => {
      const back = decodeSetup(encodeSetup(s));
      expect(back.kind === 'ok' && changedKeys(back.setup, s)).toEqual([]);
    }));
  });
  it('stays under 200 characters for the default', () => {
    expect(encodeSetup(DEFAULT_SETUP).length).toBeLessThan(200);
  });
  it.each([
    ['#setup=1&n=99999', 'Number of dots must be at most 1000'],
    ['#setup=1&n=abc', 'Number of dots must be a number'],
    ['#setup=1&lr=Infinity', 'Correction size must be finite'],
    ['#setup=1&lr=', 'Correction size must be a number'],
    ['#setup=1&layers=4-4-4-4-4-4', 'Use at most 5 layers'],
    ['#setup=1&layers=99', 'Neurons in a layer must be at most 32'],
    ['#setup=1&layers=4--4', 'Neurons in a layer must be a number'],
    ['#setup=1&data=__proto__', 'Pattern must be one of moons, xor, circles, blobs, spirals'],
    ['#setup=9', 'The link uses setup version 9; this app reads version 1'],
    [`#setup=1&x=${'a'.repeat(500)}`, 'The link is too long to be a setup link'],
  ])('rejects %s', (hash, error) => {
    expect(decodeSetup(hash)).toEqual({ kind: 'invalid', error });
  });
  it('ignores unrelated fragments', () => {
    expect(decodeSetup('#about')).toEqual({ kind: 'none' });
    expect(decodeSetup('')).toEqual({ kind: 'none' });
  });
});

describe('checkpoints', () => {
  const make = (): Checkpoint => {
    const t = trainEpochs(setup({ n: 60, hidden: [3] }), 2);
    return makeCheckpoint(t.state, [t.historyPoint()], [{ step: 1, epoch: 0.2, key: 'lr', from: '0.01', to: '0.1' }]);
  };
  const mutate = (edit: (c: any) => void) => {
    const c = JSON.parse(JSON.stringify(make()));
    edit(c);
    return parseCheckpoint(c);
  };
  it('text round trip restores bit-identical numbers', () => {
    const c = make();
    const back = parseCheckpointText(JSON.stringify(c));
    expect(back).toEqual({ ok: true, value: c });
    if (back.ok) expect(Trainer.from(back.value.state).evaluate()).toEqual(Trainer.from(c.state).evaluate());
  });
  it('migrates version 1 files', () => {
    const r = mutate((c) => { c.version = 1; delete c.events; });
    expect(r.ok && r.value.version).toBe(2);
    expect(r.ok && r.value.events).toEqual([]);
  });
  it.each<[string, (c: any) => void, RegExp]>([
    ['future version', (c) => (c.version = 99), /format 99/],
    ['unknown old version', (c) => (c.version = 0), /not supported/],
    ['missing version', (c) => delete c.version, /no version/],
    ['foreign file', (c) => (c.format = 'other'), /not a run saved by/],
    ['null weight', (c) => (c.state.weights[0][0] = null), /weights/],
    ['wrong weight count', (c) => c.state.weights[0].pop(), /Weight shapes/],
    ['wrong bias count', (c) => c.state.biases[1].push(0), /Bias shapes/],
    ['negative second moment', (c) => (c.state.moments.vW[0][0] = -1), /negative/],
    ['altered split', (c) => c.split.train.reverse(), /split/],
    ['cursor past end', (c) => (c.state.cursor = 1e6), /cursor/],
    ['duplicate order', (c) => (c.state.order[0] = c.state.order[1]), /order/],
    ['setup out of range', (c) => (c.state.setup.n = 1e9), /Number of dots/],
    ['huge layer', (c) => (c.state.setup.hidden = [1e9]), /Neurons/],
  ])('rejects %s', (_name, edit, pattern) => {
    const r = mutate(edit);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(pattern);
  });
  it.each(['', '{', '[]', 'null', '42', '"x"'])('rejects text %j', (text) => {
    expect(parseCheckpointText(text).ok).toBe(false);
  });
  it('rejects oversized text before parsing it', () => {
    expect(parseCheckpointText('x'.repeat(5_000_001))).toEqual({ ok: false, error: expect.stringContaining('5 MB') });
  });
});

it('formats settings for people', () => {
  expect(formatSetting('hidden', [])).toBe('none');
  expect(formatSetting('hidden', [4, 3])).toBe('4 × 3');
  expect(formatSetting('trainFrac', 0.7)).toBe('70%');
});
