import * as v from 'valibot';
import type { Metrics } from '../engine/trainer.ts';
import { ACTIVATION_NAMES, DATASET_NAMES, formatSetting, type Setup } from '../setup/schema.ts';
import { parseCheckpoint, type Checkpoint } from './checkpoint.ts';

export interface RunRecord {
  readonly id: string;
  readonly savedAt: number;
  readonly checkpoint: Checkpoint;
}

export const RUN_LIMIT = 40;
const DB = 'neural-playground';
const STORE = 'runs';

export function runTitle(setup: Setup): string {
  const shape = setup.hidden.length === 0 ? 'no hidden neurons' : `${formatSetting('hidden', setup.hidden)} ${ACTIVATION_NAMES[setup.activation]}`;
  return `${setup.dataset === 'moons' ? 'Two moons' : DATASET_NAMES[setup.dataset]}, ${shape}`;
}

export function lastMetrics(checkpoint: Checkpoint): Metrics | null {
  return checkpoint.history.at(-1) ?? null;
}

const EnvelopeSchema = v.object({ id: v.pipe(v.string(), v.minLength(1)), savedAt: v.number(), checkpoint: v.unknown() });

/** Stored records are validated on the way out, exactly like imported files. */
export function parseRecord(raw: unknown): RunRecord | null {
  const envelope = v.safeParse(EnvelopeSchema, raw);
  if (!envelope.success) return null;
  const checkpoint = parseCheckpoint(envelope.output.checkpoint);
  return checkpoint.ok ? { ...envelope.output, checkpoint: checkpoint.value } : null;
}

export interface RunLibrary {
  /** False when the browser refuses storage and runs live only in memory. */
  readonly durable: boolean;
  list(): Promise<{ runs: RunRecord[]; damaged: number }>;
  put(record: RunRecord): Promise<void>;
  remove(id: string): Promise<void>;
  clear(): Promise<void>;
}

const newestFirst = (a: RunRecord, b: RunRecord) => b.savedAt - a.savedAt;

let seeded: readonly RunRecord[] | null = null;
/** Development only: serves these runs from memory instead of the browser's storage. */
export function seedLibrary(runs: readonly RunRecord[]): void {
  seeded = runs;
}

export function memoryLibrary(initial: readonly RunRecord[] = [], durable = false): RunLibrary {
  const runs = new Map(initial.map((r) => [r.id, r]));
  return {
    durable,
    list: async () => ({ runs: [...runs.values()].sort(newestFirst), damaged: 0 }),
    put: async (record) => void runs.set(record.id, record),
    remove: async (id) => void runs.delete(id),
    clear: async () => runs.clear(),
  };
}

export async function openLibrary(): Promise<RunLibrary> {
  if (seeded) return memoryLibrary(seeded, true);
  try {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open(DB, 1);
      open.onupgradeneeded = () => open.result.createObjectStore(STORE);
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
      open.onblocked = () => reject(new Error('Storage is blocked'));
    });
    const run = <T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const request = work(tx.objectStore(STORE));
        tx.oncomplete = () => resolve(request.result);
        tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('Storage failed'));
      });
    const list = async () => {
      const raw = await run('readonly', (s) => s.getAll() as IDBRequest<unknown[]>);
      const runs = raw.map(parseRecord).filter((r) => r !== null);
      return { runs: runs.sort(newestFirst), damaged: raw.length - runs.length };
    };
    return {
      durable: true,
      list,
      put: async (record) => void (await run('readwrite', (s) => s.put(record, record.id))),
      remove: async (id) => void (await run('readwrite', (s) => s.delete(id))),
      clear: async () => void (await run('readwrite', (s) => s.clear())),
    };
  } catch {
    return memoryLibrary();
  }
}

/** Oldest runs beyond the limit, never including protected ones. */
export function surplus(runs: readonly RunRecord[], keep: readonly (string | null)[]): string[] {
  return [...runs].sort(newestFirst).slice(RUN_LIMIT).map((r) => r.id).filter((id) => !keep.includes(id));
}
