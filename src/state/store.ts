import { create } from 'zustand';
import { generate, type Dataset } from '../datasets/index.ts';
import { sigmoid } from '../engine/activations.ts';
import { appendHistory, type HistoryPoint, type Series } from '../engine/history.ts';
import { type Network } from '../engine/network.ts';
import type { Surface, UnitFields } from '../engine/surface.ts';
import { defaultWeight, type Trace, type WeightRef } from '../engine/trace.ts';
import type { TrainerState } from '../engine/trainer.ts';
import { makeCheckpoint, MAX_FILE_BYTES, parseCheckpointText, type TuningEvent } from '../records/checkpoint.ts';
import {
  advanceJourney, DEFAULT_PREFS, JOURNEY, loadPrefs, NO_COUNTS, PACES, savePrefs,
  type JourneyEvent, type LessonProgress, type Pace, type Prefs, type Theme,
} from '../records/prefs.ts';
import { memoryLibrary, openLibrary, runTitle, surplus, type RunLibrary, type RunRecord } from '../records/runs.ts';
import {
  changedKeys, DEFAULT_SETUP, formatSetting, LIVE_KEYS, type LivePatch, type Setup,
} from '../setup/schema.ts';
import { decodeSetup, encodeSetup } from '../setup/share.ts';
import { EngineClient, type Port } from '../worker/client.ts';
import type { EngineEvent, EnginePhase, Frame } from '../worker/protocol.ts';
import { fitView, viewDomain, type View } from './view.ts';

export type Phase = 'starting' | EnginePhase | 'crashed';
export type Panel = 'curves' | 'compare';
export type PointFilter = 'all' | 'wrong' | 'train' | 'validation';
export type Metric = 'loss' | 'accuracy' | 'gradient';
export type Dialog = 'runs' | 'help' | 'points' | 'share' | 'labs' | 'setup' | null;
export interface UnitRef { readonly l: number; readonly j: number }
export interface Toast {
  readonly id: number;
  readonly text: string;
  readonly tone: 'info' | 'error';
  readonly action?: { readonly label: string; readonly run: () => void };
}
export interface Applied { readonly matched: number; readonly total: number; readonly from: number; readonly to: number }
export const TRACE_FRAMES = [
  'Inputs', 'Weighted sum', 'Activation', 'Prediction', 'Loss', 'Backward', 'Batch gradient', 'Update',
] as const;

export interface State {
  phase: Phase;
  problem: string | null;
  setup: Setup;
  data: Dataset;
  frame: Frame | null;
  surface: Surface | null;
  /** What every unit outputs across the plane, computed with the surface. */
  units: UnitFields | null;
  /** The boundary before the last step, drawn as a ghost so one update is visible. */
  ghost: Surface | null;
  history: HistoryPoint[];
  events: TuningEvent[];
  recordId: string;
  halted: { step: number; healthy: TrainerState } | null;

  view: View;
  point: number | null;
  unit: UnitRef | null;
  filter: PointFilter;
  /** A unit whose response fills the surface instead of the prediction. */
  peek: UnitRef | null;
  relief: boolean;
  layers: { train: boolean; validation: boolean };

  trace: Trace | null;
  traceFrame: number;
  weight: WeightRef | null;
  applied: Applied | null;

  runs: RunRecord[];
  durable: boolean;
  baseline: RunRecord | null;

  panel: Panel;
  /** Whether recorded states are being played back. */
  replaying: boolean;
  lessonsOpen: boolean;
  lesson: string | null;
  metric: Metric;
  hiddenSeries: readonly (Series | 'baseline')[];
  diagram: 'diagram' | 'table';
  dialog: Dialog;
  proposal: { next: Setup; changed: (keyof Setup)[] } | null;
  shareUrl: string;
  toast: Toast | null;
  prefs: Prefs;
  journey: number;
  /** Milliseconds from the last Pause press to the frozen frame. Used by the UI benchmark. */
  pauseLatency: number | null;
}

const initial = (): State => {
  const data = generate(DEFAULT_SETUP);
  return {
    phase: 'starting', problem: null, setup: DEFAULT_SETUP, data, frame: null, surface: null, units: null, ghost: null,
    history: [], events: [], recordId: newId(), halted: null,
    view: fitView(data), point: null, unit: null, filter: 'all', peek: null, relief: false, layers: { train: true, validation: true },
    trace: null, traceFrame: 0, weight: null, applied: null,
    runs: [], durable: true, baseline: null,
    panel: 'curves', replaying: false, lessonsOpen: false, lesson: null, metric: 'loss', hiddenSeries: [], diagram: 'diagram',
    dialog: null, proposal: null, shareUrl: '', toast: null, prefs: DEFAULT_PREFS, journey: 0, pauseLatency: null,
  };
};

function newId(): string {
  return crypto.getRandomValues(new Uint32Array(3)).reduce((s, x) => s + x.toString(36).padStart(7, '0'), '');
}

export const useStore = create<State>(initial);
const { getState: get, setState: set } = useStore;

/* ---------------------------------------------------------------- engine */

let library: RunLibrary = memoryLibrary();
let pausedAt: number | null = null;
let ghostNext: Surface | null = null;

const client = new EngineClient(
  () => new Worker(new URL('../worker/engine.worker.ts', import.meta.url), { type: 'module' }) as unknown as Port,
  receive,
  (problem) => set({ phase: 'crashed', problem }),
);

function receive(event: EngineEvent): void {
  switch (event.type) {
    case 'frame': {
      const s = get();
      const { frame } = event;
      const patch: Partial<State> = {
        frame, phase: frame.phase, setup: frame.setup, problem: null,
        history: event.points.length ? mergeHistory(s.history, event.points) : s.history,
      };
      if (frame.phase === 'paused' && pausedAt !== null) {
        patch.pauseLatency = performance.now() - pausedAt;
        pausedAt = null;
      }
      const { trace, weight } = s;
      if (trace && weight && !s.applied && frame.step === trace.step + 1) {
        patch.applied = compareWithTrace(trace, frame, weight);
      }
      set(patch);
      settleSeek();
      if (frame.phase === 'paused' && frame.step > 0 && frame.rewoundFrom === null) scheduleSave();
      break;
    }
    case 'surface':
      if (event.refined) {
        set({ surface: event.surface, units: event.units, ghost: ghostNext });
        ghostNext = null;
      } else {
        set({ surface: event.surface, units: event.units });
      }
      break;
    case 'trace': {
      const { weight, traceFrame, trace: before } = get();
      const { trace } = event;
      const fits = weight && weight.l < trace.net.sizes.length - 1
        && weight.i < trace.net.sizes[weight.l]! && weight.j < trace.net.sizes[weight.l + 1]!;
      set({
        trace, applied: null,
        weight: fits ? weight : defaultWeight(trace),
        traceFrame: before ? traceFrame : 0,
      });
      travel('inspect');
      break;
    }
    case 'halted':
      set({ halted: { step: event.step, healthy: event.healthy } });
      break;
    case 'rejected':
      settleSeek();
      notify(event.reason, 'error');
      break;
  }
}

/** A restored run reports its current point again; do not record it twice. */
function mergeHistory(history: HistoryPoint[], points: readonly HistoryPoint[]): HistoryPoint[] {
  const last = history.at(-1)?.step ?? -1;
  return appendHistory(history, points.filter((p) => p.step > last));
}

/** Checks the prediction made by Trace against what the optimizer really wrote. */
function compareWithTrace(trace: Trace, frame: Frame, ref: WeightRef): Applied {
  let matched = 0;
  let total = 0;
  for (const [updates, actual] of [[trace.updates.W, frame.weights], [trace.updates.b, frame.biases]] as const) {
    updates.forEach((layer, l) => layer.forEach((u, k) => {
      total++;
      if (actual[l]![k] === u.next) matched++;
    }));
  }
  const k = ref.j * trace.net.sizes[ref.l]! + ref.i;
  return { matched, total, from: trace.net.weights[ref.l]![k]!, to: frame.weights[ref.l]![k]! };
}

/* ------------------------------------------------------------ housekeeping */

let toastId = 0;
export function notify(text: string, tone: Toast['tone'] = 'info', action?: Toast['action']): void {
  set({ toast: { id: ++toastId, text, tone, ...(action ? { action } : {}) } });
}

function setPrefs(patch: Partial<Prefs>): void {
  const prefs = { ...get().prefs, ...patch };
  set({ prefs });
  savePrefs(prefs);
}

function bump(key: keyof Prefs['counters']): void {
  const { counters } = get().prefs;
  setPrefs({ counters: { ...counters, [key]: counters[key] + 1 } });
}

function travel(event: JourneyEvent): void {
  const journey = advanceJourney(get().journey, event);
  set({ journey });
  if (journey === JOURNEY.length) bump('journeys');
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;
function scheduleSave(): void {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void saveCurrent(), 400);
}

/** Saves the open run if it has made progress. Resolves once it is stored. */
async function saveCurrent(): Promise<RunRecord | null> {
  clearTimeout(saveTimer);
  const { frame, recordId, history, events } = get();
  if (!frame || frame.step === 0 || get().phase === 'crashed') return null;
  try {
    const state = await client.snapshot();
    const upTo = history.filter((p) => p.step <= state.step);
    const record: RunRecord = { id: recordId, savedAt: Date.now(), checkpoint: makeCheckpoint(state, upTo, events) };
    await library.put(record);
    for (const id of surplus((await library.list()).runs, [recordId, get().prefs.baseline])) await library.remove(id);
    await refreshRuns();
    setPrefs({ lastRun: recordId });
    return record;
  } catch (error) {
    // A newer run replaced this one while it was being read. That run was saved before opening.
    if (error instanceof Error && /new run|restarted/.test(error.message)) return null;
    notify('This run could not be saved in the browser. Export a checkpoint to keep it.', 'error');
    return null;
  }
}

async function refreshRuns(): Promise<number> {
  const { runs, damaged } = await library.list();
  set({ runs });
  return damaged;
}

function sendView(): void {
  client.send({ type: 'view', domain: viewDomain(get().view, 0.15) });
}

/** Shared by every way of opening a run. */
function open(setup: Setup, state: TrainerState | null, record?: RunRecord): void {
  const before = get();
  const data = generate(setup);
  const sameData = changedKeys(before.setup, setup).every((k) => !['dataset', 'n', 'noise', 'trainFrac', 'seed'].includes(k));
  ghostNext = null;
  pausedAt = null;
  stopReplay();
  set({
    setup, data, frame: null, surface: null, units: null, peek: null, ghost: null, halted: null, proposal: null,
    history: record ? [...record.checkpoint.history] : [],
    events: record ? [...record.checkpoint.events] : [],
    recordId: record?.id ?? newId(),
    view: sameData ? before.view : fitView(data),
    point: sameData ? before.point : null,
    unit: null, weight: null, trace: null, applied: null, traceFrame: 0,
  });
  client.open(state ? { type: 'restore', state } : { type: 'init', setup });
  sendView();
}

/* ---------------------------------------------------------------- rewind */

let seeking = false;
/** The latest place asked for while the worker was still answering the previous request. */
let wanted: { step: number | null } | null = null;
let replayTimer: ReturnType<typeof setTimeout> | undefined;

function seek(step: number | null): void {
  if (seeking) {
    wanted = { step };
    return;
  }
  seeking = true;
  client.send({ type: 'rewind', step });
}

function settleSeek(): void {
  seeking = false;
  if (!wanted) return;
  const { step } = wanted;
  wanted = null;
  seek(step);
}

function stopReplayTimer(): void {
  clearTimeout(replayTimer);
  if (get().replaying) set({ replaying: false });
}

function stopReplay(): void {
  stopReplayTimer();
  seeking = false;
  wanted = null;
}

let forking: Promise<void> | null = null;
/**
 * Continues from the earlier state on show. The longer run is saved first, so
 * nothing is lost. Resolves at once when the newest state is already showing.
 */
function fork(): Promise<void> {
  if (get().frame?.rewoundFrom == null) return Promise.resolve();
  forking ??= (async () => {
    stopReplay();
    const saved = await saveCurrent();
    const { frame, history, events } = get();
    if (!frame || frame.rewoundFrom === null) return;
    const { step } = frame;
    set({
      recordId: newId(), phase: step === 0 ? 'idle' : 'paused', frame: { ...frame, rewoundFrom: null },
      history: history.filter((p) => p.step <= step), events: events.filter((e) => e.step <= step),
    });
    client.send({ type: 'fork' });
    if (saved) notify(`Continuing from step ${step}. The longer run is saved.`, 'info', { label: 'Open longer run', run: () => void actions.openRun(saved.id) });
  })().finally(() => (forking = null));
  return forking;
}

const isRewound = () => get().frame?.rewoundFrom != null;

/** How long a full replay takes, however many states were recorded. */
const REPLAY_MS = 7000;

function countActivity(): void {
  const today = new Date().toLocaleDateString('en-CA');
  bump('runs');
  if (get().prefs.lastDay !== today) {
    setPrefs({ lastDay: today });
    bump('days');
  }
}

function download(name: string, value: unknown): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* --------------------------------------------------------------- actions */

let booted = false;

export const actions = {
  async boot(): Promise<void> {
    if (booted) return;
    booted = true;
    set({ prefs: loadPrefs() });
    client.start();
    const { prefs } = get();
    client.send({ type: 'pace', epochsPerSecond: PACES[prefs.pace] });

    library = await openLibrary();
    set({ durable: library.durable });
    const damaged = await refreshRuns().catch(() => {
      library = memoryLibrary();
      set({ durable: false });
      return 0;
    });
    const { runs } = get();
    set({ baseline: runs.find((r) => r.id === prefs.baseline) ?? null });

    if (!actions.openLink(location.hash)) {
      const last = runs.find((r) => r.id === prefs.lastRun);
      if (last) {
        open(last.checkpoint.state.setup, last.checkpoint.state, last);
        notify('Continued from your last run, saved in this browser.');
      } else {
        open(DEFAULT_SETUP, null);
      }
    }
    if (damaged > 0) notify(`${damaged} saved run${damaged === 1 ? ' was' : 's were'} damaged and could not be opened.`, 'error');

    window.addEventListener('hashchange', () => actions.openLink(location.hash));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') void saveCurrent();
    });
    setInterval(() => {
      if (get().phase === 'training') void saveCurrent();
    }, 15_000);
  },

  /** Returns true when the fragment decided what to open. */
  openLink(hash: string): boolean {
    const shared = decodeSetup(hash);
    if (shared.kind === 'none') return false;
    history.replaceState(null, '', location.pathname + location.search);
    if (shared.kind === 'invalid') {
      notify(`That setup link could not be used. ${shared.error}.`, 'error');
      return false;
    }
    void actions.startNew(shared.setup).then(() => notify('Opened a shared setup. Press Train to run it.'));
    return true;
  },

  restartEngine(): void {
    const saved = get().runs.find((r) => r.id === get().recordId);
    client.start();
    client.send({ type: 'pace', epochsPerSecond: PACES[get().prefs.pace] });
    set({ phase: 'starting', problem: null });
    if (saved) open(saved.checkpoint.state.setup, saved.checkpoint.state, saved);
    else open(get().setup, null);
  },

  /* training */
  train(until: number | null = null): void {
    const { phase } = get();
    if (phase !== 'idle' && phase !== 'paused') return;
    if (isRewound()) return void fork().then(() => actions.train(until));
    if (phase === 'idle') countActivity();
    pausedAt = null;
    set({ ghost: null, phase: 'training' });
    if (!get().prefs.welcomed) setPrefs({ welcomed: true });
    client.send({ type: 'train', until });
    travel('train');
  },
  pause(): void {
    if (get().phase !== 'training') return;
    pausedAt = performance.now();
    client.send({ type: 'pause' });
    travel('pause');
  },
  toggle(): void {
    if (get().phase === 'training') actions.pause();
    else actions.train();
  },
  step(unit: 'stepBatch' | 'stepEpoch'): void {
    const { phase, surface } = get();
    if (phase !== 'idle' && phase !== 'paused') return;
    if (isRewound()) return void fork().then(() => actions.step(unit));
    if (phase === 'idle') countActivity();
    ghostNext = surface;
    set({ phase: 'paused' });
    client.send({ type: unit });
    travel('step');
  },
  async reset(): Promise<void> {
    stopReplay();
    const saved = await saveCurrent();
    const { setup } = get();
    set({
      history: [], events: [], frame: null, surface: null, units: null, ghost: null, halted: null, recordId: newId(),
      trace: null, applied: null,
    });
    ghostNext = null;
    client.open({ type: 'reset' });
    sendView();
    if (saved) {
      notify(`Back to the starting weights for seed ${setup.seed}. The earlier run is saved.`, 'info', {
        label: 'Undo reset', run: () => void actions.openRun(saved.id),
      });
    }
  },
  restoreHealthy(): void {
    const { halted, history, events, recordId } = get();
    if (!halted) return;
    const { healthy } = halted;
    open(healthy.setup, healthy);
    set({ recordId, events, history: history.filter((p) => p.step < healthy.step) });
    notify(`Restored step ${healthy.step}. Lower the learning rate before training again.`);
  },
  /** Shows the recorded state nearest to `step`, or the newest one for null. */
  rewind(step: number | null): void {
    stopReplayTimer();
    if (get().phase === 'training') actions.pause();
    if (get().phase === 'idle' || get().phase === 'halted' || get().phase === 'crashed') return;
    set({ ghost: null });
    seek(step);
  },
  /** Plays the recorded states from the one on show, or from the start when the newest is showing. */
  replay(): void {
    const { frame, phase, replaying } = get();
    if (replaying) return stopReplayTimer();
    if (!frame || phase !== 'paused' || frame.tape.length < 2) return;
    const { tape } = frame;
    let at = frame.rewoundFrom === null ? 0 : tape.findIndex((m) => m.step >= frame.step) + 1;
    const beat = Math.min(220, Math.max(40, REPLAY_MS / tape.length));
    set({ replaying: true, ghost: null });
    const next = () => {
      const mark = tape[at++];
      if (!mark || at >= tape.length) {
        seek(null);
        set({ replaying: false });
        return;
      }
      seek(mark.step);
      replayTimer = setTimeout(next, beat);
    };
    next();
  },
  setPace(pace: Pace): void {
    setPrefs({ pace });
    client.send({ type: 'pace', epochsPerSecond: PACES[pace] });
  },

  /* setup */
  change(patch: Partial<Setup>): void {
    const { setup, frame, phase } = get();
    const next = { ...setup, ...patch };
    const changed = changedKeys(setup, next);
    if (changed.length === 0) return;
    const live = changed.every((k) => (LIVE_KEYS as readonly string[]).includes(k));
    if (live && isRewound()) return void fork().then(() => actions.change(patch));
    if (live && phase !== 'halted') {
      if (frame && frame.step > 0) {
        const added = changed.map((key): TuningEvent => ({
          step: frame.step, epoch: frame.epoch, key: key as TuningEvent['key'],
          from: formatSetting(key, setup[key]), to: formatSetting(key, next[key]),
        }));
        set({ events: [...get().events, ...added].slice(-500) });
      }
      set({ setup: next });
      client.send({ type: 'tune', patch: patch as LivePatch });
      if (get().trace && phase !== 'training') actions.retrace();
    } else if (frame && (frame.step > 0 || frame.rewoundFrom !== null)) {
      if (phase === 'training') actions.pause();
      set({ proposal: { next, changed } });
    } else {
      open(next, null);
    }
  },
  dismissProposal(): void {
    set({ proposal: null });
  },
  /** Saves the open run first, then starts `setup` from its seeded weights. */
  async startNew(setup: Setup): Promise<void> {
    if (get().phase === 'training') actions.pause();
    await saveCurrent();
    open(setup, null);
  },

  /* surface */
  setView(view: View): void {
    set({ view });
    sendView();
  },
  fit(): void {
    actions.setView(fitView(get().data));
  },
  toggleLayer(layer: 'train' | 'validation'): void {
    const { layers } = get();
    set({ layers: { ...layers, [layer]: !layers[layer] } });
  },
  selectPoint(point: number | null): void {
    if (point !== null && (point < 0 || point >= get().data.n)) return;
    set({ point });
    if (point !== null) {
      if (get().trace && get().phase !== 'training') actions.retrace();
      else travel('inspect');
    }
  },
  setFilter(filter: PointFilter): void {
    set({ filter });
  },
  /** Moves through the filtered points, wrapping at the ends. */
  cyclePoint(direction: 1 | -1): void {
    const list = filteredPoints(get());
    if (list.length === 0) return;
    const { point } = get();
    if (point === null) return actions.selectPoint(direction === 1 ? list[0]! : list.at(-1)!);
    const next = direction === 1 ? list.find((k) => k > point) ?? list[0]! : list.findLast((k) => k < point) ?? list.at(-1)!;
    actions.selectPoint(next);
  },
  setRelief(relief: boolean): void {
    set({ relief });
  },
  setPeek(peek: UnitRef | null): void {
    set({ peek });
  },
  selectUnit(unit: UnitRef | null): void {
    set({ unit });
  },

  /* trace */
  openTrace(): void {
    const { phase, data } = get();
    if (phase === 'halted' || phase === 'crashed' || phase === 'starting') return;
    if (phase === 'training') actions.pause();
    let { point } = get();
    if (point === null) {
      point = filteredPoints({ ...get(), filter: 'wrong' })[0] ?? data.train[0]!;
      set({ point });
    }
    client.send({ type: 'inspect', index: point });
  },
  retrace(): void {
    const { point } = get();
    if (point !== null) client.send({ type: 'inspect', index: point });
  },
  goToFrame(index: number): void {
    set({ traceFrame: Math.min(TRACE_FRAMES.length - 1, Math.max(0, index)) });
  },
  selectWeight(weight: WeightRef): void {
    set({ weight });
  },
  closeTrace(): void {
    set({ trace: null, applied: null, traceFrame: 0 });
  },
  setPanel(panel: Panel): void {
    set({ panel });
  },

  /* runs */
  async pinBaseline(id?: string): Promise<void> {
    const record = id ? get().runs.find((r) => r.id === id) : await saveCurrent();
    if (!record) return notify('Train at least one step before pinning a baseline.', 'error');
    // A copy, so the baseline stays fixed while the original run continues.
    const baseline: RunRecord = id ? record : { ...record, id: newId() };
    if (!id) await library.put(baseline);
    set({ baseline });
    setPrefs({ baseline: baseline.id });
    await refreshRuns();
  },
  clearBaseline(): void {
    set({ baseline: null });
    setPrefs({ baseline: null });
  },
  async openRun(id: string): Promise<void> {
    const record = get().runs.find((r) => r.id === id);
    if (!record) return;
    if (get().phase === 'training') actions.pause();
    if (id !== get().recordId) await saveCurrent();
    open(record.checkpoint.state.setup, record.checkpoint.state, record);
    setPrefs({ lastRun: id });
    set({ dialog: null });
  },
  async deleteRun(id: string): Promise<void> {
    const record = get().runs.find((r) => r.id === id);
    if (!record) return;
    const wasBaseline = get().baseline?.id === id;
    await library.remove(id);
    if (wasBaseline) actions.clearBaseline();
    await refreshRuns();
    notify(`Deleted ${runTitle(record.checkpoint.state.setup)}.`, 'info', {
      label: 'Undo delete',
      run: () => void library.put(record).then(refreshRuns).then(() => {
        if (wasBaseline) {
          set({ baseline: record });
          setPrefs({ baseline: id });
        }
      }),
    });
  },
  async exportRun(id?: string): Promise<void> {
    let checkpoint = get().runs.find((r) => r.id === id)?.checkpoint;
    if (!id) checkpoint = makeCheckpoint(await client.snapshot(), get().history, get().events);
    if (!checkpoint) return;
    const { setup, step } = checkpoint.state;
    download(`neural-playground-${setup.dataset}-seed${setup.seed}-step${step}.json`, checkpoint);
  },
  async importFile(file: File): Promise<void> {
    if (file.size > MAX_FILE_BYTES) return notify('The file is larger than 5 MB, so it is not a checkpoint.', 'error');
    const parsed = parseCheckpointText(await file.text());
    if (!parsed.ok) return notify(`Could not import ${file.name}. ${parsed.error}.`, 'error');
    if (get().phase === 'training') actions.pause();
    await saveCurrent();
    const record: RunRecord = { id: newId(), savedAt: Date.now(), checkpoint: parsed.value };
    open(parsed.value.state.setup, parsed.value.state, record);
    set({ dialog: null });
    notify(`Imported ${file.name} at step ${parsed.value.state.step}.`);
  },
  async share(): Promise<void> {
    const url = location.href.split('#')[0] + encodeSetup(get().setup);
    set({ shareUrl: url });
    try {
      await navigator.clipboard.writeText(url);
      notify('Setup link copied. It recreates the data, network and settings, not the trained weights.');
    } catch {
      set({ dialog: 'share' });
    }
  },

  /* interface */
  set(patch: Partial<Pick<State, 'dialog' | 'lessonsOpen' | 'lesson' | 'metric' | 'diagram' | 'toast'>>): void {
    set(patch);
  },
  toggleSeries(series: Series | 'baseline'): void {
    const { hiddenSeries } = get();
    set({ hiddenSeries: hiddenSeries.includes(series) ? hiddenSeries.filter((s) => s !== series) : [...hiddenSeries, series] });
  },
  setTheme(theme: Theme): void {
    setPrefs({ theme });
  },
  setTips(tips: boolean): void {
    setPrefs({ tips });
  },
  setMath(math: boolean): void {
    setPrefs({ math });
  },
  setShortcuts(shortcuts: boolean): void {
    setPrefs({ shortcuts });
  },
  setLesson(id: string, progress: LessonProgress): void {
    const { lessons } = get().prefs;
    const finished = progress.done && !lessons[id]?.done;
    setPrefs({ lessons: { ...lessons, [id]: progress } });
    if (finished) bump('lessons');
  },
  resetLessons(): void {
    setPrefs({ lessons: {} });
    notify('Lesson progress cleared.');
  },
  resetCounters(): void {
    setPrefs({ counters: NO_COUNTS, lastDay: null });
    notify('Local counters set to zero.');
  },
  exportCounters(): void {
    download('neural-playground-counters.json', { format: 'neural-playground/counters', version: 1, ...get().prefs.counters });
  },
  async eraseAll(): Promise<void> {
    const keep = get().prefs;
    await library.clear();
    set({ baseline: null });
    setPrefs({ ...DEFAULT_PREFS, theme: keep.theme, welcomed: true });
    await refreshRuns();
    notify('Deleted all saved runs, lesson progress and counters from this browser.');
  },
};

/* ------------------------------------------------------------- selectors */

export function frameNetwork(frame: Frame): Network {
  const sizes = [2, ...frame.setup.hidden, 1];
  return {
    sizes, activation: frame.setup.activation,
    layers: frame.weights.map((W, l) => ({ nIn: sizes[l]!, nOut: sizes[l + 1]!, W, b: frame.biases[l]! })),
  };
}

export function isWrong(logits: Float64Array, data: Dataset, k: number): boolean {
  return (logits[k]! >= 0 ? 1 : 0) !== data.y[k];
}

export function filteredPoints({ frame, data, filter }: Pick<State, 'frame' | 'data' | 'filter'>): number[] {
  if (filter === 'train') return [...data.train];
  if (filter === 'validation') return [...data.val];
  const all = Array.from({ length: data.n }, (_, k) => k);
  if (filter === 'all' || !frame) return filter === 'all' ? all : [];
  const logits = frame.logits;
  return all.filter((k) => isWrong(logits, data, k));
}

export function probability(logit: number): number {
  return sigmoid(logit);
}

/** Read-only window onto the live state, for the browser console and the UI tests. */
declare global {
  interface Window { neuralPlayground?: { readonly state: State } }
}
if (typeof window !== 'undefined') {
  Object.defineProperty(window, 'neuralPlayground', { value: { get state() { return get(); } }, configurable: true });
}
