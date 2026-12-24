import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { advanceJourney, DEFAULT_PREFS, JOURNEY, loadPrefs, parsePrefs, savePrefs } from '../../src/records/prefs.ts';
import { openLibrary, RUN_LIMIT, runTitle, surplus, type RunRecord } from '../../src/records/runs.ts';
import { makeCheckpoint } from '../../src/records/checkpoint.ts';
import { Trainer } from '../../src/engine/trainer.ts';
import { setup } from './helpers.ts';

const record = (id: string, savedAt: number): RunRecord => {
  const t = new Trainer(setup());
  t.stepBatch();
  return { id, savedAt, checkpoint: makeCheckpoint(t.state, [], []) };
};

describe('preferences', () => {
  test('bad fields fall back one at a time', () => {
    const prefs = parsePrefs(JSON.stringify({ version: 1, theme: 'dark', pace: 'warp', counters: { journeys: 3, runs: -1, lessons: 1.5, days: '2' } }));
    expect(prefs).toMatchObject({ theme: 'dark', pace: 'steady', counters: { journeys: 3, runs: 0, lessons: 0, days: 0 } });
  });
  test.each([null, '', '{', '[]', '{"version":2}'])('unreadable record %s gives the defaults', (text) => {
    expect(parsePrefs(text)).toEqual(DEFAULT_PREFS);
  });
  test('blocked storage never throws', () => {
    vi.stubGlobal('localStorage', { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } });
    expect(loadPrefs()).toEqual(DEFAULT_PREFS);
    expect(savePrefs(DEFAULT_PREFS)).toBe(false);
    vi.unstubAllGlobals();
  });
});

describe('activation journey', () => {
  const walk = (events: string) => [...events].reduce((at, e) => advanceJourney(at, JOURNEY['tpis'.indexOf(e)]!), 0);
  test('completes only in order', () => {
    expect(walk('tpis')).toBe(4);
    expect(walk('tppiis')).toBe(4);
    expect(walk('spit')).toBe(1);
    expect(walk('tpt')).toBe(1);
    expect(walk('tpispis')).not.toBe(4);
    expect(walk('tpistpis')).toBe(4);
  });
});

describe('run library', () => {
  let library: Awaited<ReturnType<typeof openLibrary>>;
  beforeEach(async () => { library = await openLibrary(); await library.clear(); });
  afterEach(() => vi.unstubAllGlobals());
  test('stores, replaces, orders and deletes by id', async () => {
    expect(library.durable).toBe(true);
    for (const [id, at] of [['a', 1], ['c', 3], ['b', 2], ['a', 9]] as const) await library.put(record(id, at));
    expect((await library.list()).runs.map((r) => r.id)).toEqual(['a', 'c', 'b']);
    await library.remove('c');
    const { runs, damaged } = await library.list();
    expect([runs.map((r) => r.id), damaged]).toEqual([['a', 'b'], 0]);
    expect(runs[1]).toEqual(record('b', 2));
  });
  test('falls back to memory when IndexedDB is refused', async () => {
    vi.stubGlobal('indexedDB', { open() { throw new Error('denied'); } });
    const memory = await openLibrary();
    expect(memory.durable).toBe(false);
    await memory.put(record('m', 1));
    expect((await memory.list()).runs).toHaveLength(1);
  });
  test('pruning drops the oldest and never a protected run', () => {
    const runs = Array.from({ length: RUN_LIMIT + 3 }, (_, i) => ({ id: String(i), savedAt: i }) as RunRecord);
    expect(surplus(runs, []).sort()).toEqual(['0', '1', '2']);
    expect(surplus(runs, ['1', null]).sort()).toEqual(['0', '2']);
    expect(surplus(runs.slice(0, RUN_LIMIT), [])).toEqual([]);
  });
  test('titles describe the network', () => {
    expect(runTitle(setup({ dataset: 'xor', hidden: [] }))).toBe('Corners, no hidden neurons');
    expect(runTitle(setup())).toContain('Tanh');
  });
});
