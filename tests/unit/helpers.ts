import { DEFAULT_SETUP, type Setup } from '../../src/setup/schema.ts';
import { Trainer } from '../../src/engine/trainer.ts';

export const setup = (patch: Partial<Setup> = {}): Setup => ({ ...DEFAULT_SETUP, ...patch });

export function trainEpochs(s: Setup, epochs: number): Trainer {
  const t = new Trainer(s);
  for (let e = 0; e < epochs; e++) if (!t.stepEpoch().ok) throw new Error(`nonfinite at step ${t.step}`);
  return t;
}
