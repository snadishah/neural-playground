import type { TrainerState } from './trainer.ts';

/** A place on the tape that training can be rewound to. */
export interface Mark {
  readonly step: number;
  readonly epoch: number;
}

/** Every step up to here is kept; after it, gaps grow with the run. */
const DENSE_STEPS = 12;
const GROWTH = 1.07;

/**
 * Real training states, kept so a run can be rewound exactly. The gap between
 * two states grows by 7%, so early learning is dense and memory grows only with
 * the logarithm of the run: about 250 states after a hundred million steps.
 */
export class Tape {
  private states: TrainerState[] = [];
  private next = 0;
  /** The last state is only there because it is the newest; the next one replaces it. */
  private passing = false;

  /** True when `step` is far enough from the last recorded state to be worth keeping. */
  wants(step: number): boolean {
    return step >= this.next;
  }

  /** Always leaves `state` as the newest entry. States recorded before they are due are temporary. */
  record(state: TrainerState): void {
    const due = this.wants(state.step);
    if (this.states.at(-1)?.step === state.step) {
      this.states[this.states.length - 1] = state; // the settings changed, not the step
      return;
    }
    if (this.passing) this.states.pop();
    this.states.push(state);
    this.passing = !due;
    if (due) this.next = state.step < DENSE_STEPS ? state.step + 1 : Math.ceil(state.step * GROWTH);
  }

  /** The recorded state closest to `step`. */
  nearest(step: number): TrainerState | null {
    let best: TrainerState | null = null;
    for (const s of this.states) if (!best || Math.abs(s.step - step) <= Math.abs(best.step - step)) best = s;
    return best;
  }

  /** Forgets everything after `step`, for a run that branches there. */
  cut(step: number): void {
    this.states = this.states.filter((s) => s.step <= step);
    this.passing = false;
    this.next = step < DENSE_STEPS ? step + 1 : Math.ceil(step * GROWTH);
  }

  get marks(): Mark[] {
    return this.states.map((s) => ({ step: s.step, epoch: s.epoch + s.cursor / s.order.length }));
  }
}
