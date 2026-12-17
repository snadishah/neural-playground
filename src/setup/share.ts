import * as v from 'valibot';
import { DEFAULT_SETUP, SetupSchema, type Setup } from './schema.ts';

/** Fragment form: #setup=1&data=moons&n=240… The value of `setup` is the version. */
const VERSION = '1';
const MAX_LENGTH = 400;
const NUMERIC = { n: 'n', noise: 'noise', train: 'trainFrac', seed: 'seed', lr: 'lr', l2: 'l2', batch: 'batchSize' } as const;

export function encodeSetup(setup: Setup): string {
  const q = new URLSearchParams({ setup: VERSION, data: setup.dataset });
  for (const [key, field] of Object.entries(NUMERIC)) q.set(key, String(setup[field]));
  q.set('layers', setup.hidden.length ? setup.hidden.join('-') : '0');
  q.set('act', setup.activation);
  q.set('opt', setup.optimizer);
  return `#${q}`;
}

export type SharedSetup =
  | { kind: 'none' }
  | { kind: 'ok'; setup: Setup }
  | { kind: 'invalid'; error: string };

export function decodeSetup(hash: string): SharedSetup {
  const q = new URLSearchParams(hash.replace(/^#/, ''));
  if (!q.has('setup')) return { kind: 'none' };
  if (hash.length > MAX_LENGTH) return { kind: 'invalid', error: 'The link is too long to be a setup link' };
  if (q.get('setup') !== VERSION) {
    return { kind: 'invalid', error: `The link uses setup version ${q.get('setup')?.slice(0, 12)}; this app reads version ${VERSION}` };
  }
  const candidate: Record<string, unknown> = { ...DEFAULT_SETUP };
  if (q.has('data')) candidate.dataset = q.get('data');
  if (q.has('act')) candidate.activation = q.get('act');
  if (q.has('opt')) candidate.optimizer = q.get('opt');
  for (const [key, field] of Object.entries(NUMERIC)) {
    const text = q.get(key);
    if (text !== null) candidate[field] = text.trim() === '' ? Number.NaN : Number(text);
  }
  const layers = q.get('layers');
  if (layers !== null) candidate.hidden = layers === '0' ? [] : layers.split('-').map((t) => (t === '' ? Number.NaN : Number(t)));
  const result = v.safeParse(SetupSchema, candidate);
  return result.success
    ? { kind: 'ok', setup: result.output }
    : { kind: 'invalid', error: result.issues[0].message };
}
