import { useCallback, useEffect, useRef, useState } from 'react';
import { createWorkspace } from '../engine/network.ts';
import { blankUnitFields, fillSurfaceRows, type Surface, type UnitFields } from '../engine/surface.ts';
import { Trainer, type Metrics } from '../engine/trainer.ts';
import { DEFAULT_SETUP, type Setup } from '../setup/schema.ts';
import { fitView, viewDomain } from '../state/view.ts';

/**
 * A small network of its own for the introduction. It uses the same engine as the
 * rest of the app and really learns, but never touches the visitor's own run.
 */
export const DEMO_SETUP: Setup = { ...DEFAULT_SETUP, n: 120, hidden: [5, 5], lr: 0.015, seed: 23 };
/** By then it has long settled, so the demo stops by itself. */
const DEMO_ROUNDS = 90;
const ROUND_MS = 60;
const RES = 61;

export interface DemoShot {
  readonly surface: Surface;
  readonly units: UnitFields;
  readonly logits: Float64Array;
  readonly metrics: Metrics;
  readonly step: number;
  readonly round: number;
}

export function shoot(trainer: Trainer): DemoShot {
  const { net, data } = trainer;
  const surface: Surface = { domain: viewDomain(fitView(data)), res: RES, p: new Float32Array(RES * RES) };
  const units = blankUnitFields(net);
  fillSurfaceRows(net, data.norm, surface, 0, RES, createWorkspace(net, RES), new Float64Array(RES * 2), units);
  const logits = new Float64Array(data.n);
  const metrics = trainer.evaluate(logits);
  return { surface, units, logits, metrics, step: trainer.step, round: trainer.epoch };
}

export interface Demo {
  readonly trainer: Trainer;
  readonly shot: DemoShot;
  readonly running: boolean;
  readonly toggle: () => void;
  readonly step: () => void;
  readonly round: () => void;
  readonly reset: () => void;
}

export function useDemo(): Demo {
  const [trainer, setTrainer] = useState(() => new Trainer(DEMO_SETUP));
  const [shot, setShot] = useState(() => shoot(trainer));
  const [running, setRunning] = useState(false);
  const last = useRef(0);

  useEffect(() => {
    if (!running) return;
    let queued = 0;
    const end = Math.max(DEMO_ROUNDS, trainer.epoch + 30);
    const tick = (now: number) => {
      if (now - last.current >= ROUND_MS) {
        last.current = now;
        trainer.stepEpoch();
        setShot(shoot(trainer));
        if (trainer.epoch >= end) return setRunning(false);
      }
      queued = requestAnimationFrame(tick);
    };
    queued = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(queued);
  }, [running, trainer]);

  const toggle = useCallback(() => setRunning((r) => !r), []);
  const once = (act: () => void) => () => {
    setRunning(false);
    act();
    setShot(shoot(trainer));
  };
  return {
    trainer, shot, running, toggle,
    step: once(() => trainer.stepBatch()),
    round: once(() => trainer.stepEpoch()),
    reset: () => {
      setRunning(false);
      const fresh = new Trainer(DEMO_SETUP);
      setTrainer(fresh);
      setShot(shoot(fresh));
    },
  };
}
