import type { ReactNode } from 'react';
import type { Pace } from '../records/prefs.ts';
import { actions, useStore } from '../state/store.ts';
import { percent, whole } from './format.ts';
import { Button, Choice } from './ui.tsx';
import { BUTTONS } from './words.ts';

/** Every page opens the same way: its name, one sentence on what it is for, and at most one action. */
export function PageHead({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <header className="page-head">
      <div>
        <h2 className="page-title">{title}</h2>
        <p className="page-intro">{children}</p>
      </div>
      {action && <div className="page-action">{action}</div>}
    </header>
  );
}

export function Meter({ name, value, hollow = false, id }: { name: string; value: number | null; hollow?: boolean; id?: string }) {
  return (
    <div className={`meter ${hollow ? 'hollow' : ''}`}>
      <span>{name}</span>
      <strong className="num" data-testid={id}>{value === null ? '–' : percent(value)}</strong>
      <i aria-hidden="true"><b style={{ transform: `scaleX(${value ?? 0})` }} /></i>
    </div>
  );
}

function useRun() {
  const phase = useStore((s) => s.phase);
  const training = phase === 'training';
  const ready = phase === 'idle' || phase === 'paused';
  const why = training ? 'Pause first' : phase === 'halted' ? 'Go back to a working state first' : 'The engine is not ready';
  return { phase, training, ready, why };
}

export function TrainButton({ className = '' }: { className?: string }) {
  const { training, ready, why } = useRun();
  const rewound = useStore((s) => s.frame?.rewoundFrom != null);
  return (
    <Button look="primary" className={`train ${className}`} icon={training ? 'pause' : 'play'} onClick={actions.toggle}
      disabled={!ready && !training} why={why} title={rewound ? 'Continue from the moment on show. The longer run is saved.' : undefined}>{training ? 'Pause' : 'Train'}</Button>
  );
}

/** The other three buttons, each beside a sentence that says what it does. */
export function StepButtons() {
  const { phase, ready, why } = useRun();
  const started = useStore((s) => (s.frame?.step ?? 0) > 0 || s.frame?.rewoundFrom != null);
  return (
    <ul className="explained">
      <li><Button icon="batch" onClick={() => actions.step('stepBatch')} disabled={!ready} why={why}>{BUTTONS.step.name}</Button><p>{BUTTONS.step.about}</p></li>
      <li><Button icon="epoch" onClick={() => actions.step('stepEpoch')} disabled={!ready} why={why}>{BUTTONS.round.name}</Button><p>{BUTTONS.round.about}</p></li>
      <li><Button icon="reset" onClick={() => void actions.reset()} disabled={phase === 'starting' || phase === 'crashed' || (!started && phase !== 'halted')}
        why="It has not learned anything yet">{BUTTONS.reset.name}</Button><p>{BUTTONS.reset.about}</p></li>
    </ul>
  );
}

export function SpeedChoice() {
  const pace = useStore((s) => s.prefs.pace);
  return (
    <Choice<Pace> label="Speed" value={pace} onChange={actions.setPace}
      options={[{ value: 'slow', label: 'Slow, easy to follow' }, { value: 'steady', label: 'Normal' }, { value: 'max', label: 'As fast as possible' }]} />
  );
}

export function Scores() {
  const metrics = useStore((s) => s.frame?.metrics);
  const round = useStore((s) => s.frame?.completedEpochs ?? 0);
  return (
    <div className="scores">
      <Meter name="Practice dots right" value={metrics?.trainAcc ?? null} id="readout-train" />
      <Meter name="Test dots right" value={metrics?.valAcc ?? null} id="readout-val" hollow />
      <p className="rounds"><span>Rounds finished</span><strong className="num" data-testid="readout-epoch">{whole(round)}</strong></p>
    </div>
  );
}

/** One sentence on what is going on and what to do next. It follows what the visitor has really done. */
export function Now() {
  const text = useStore((s) => {
    const { frame, phase } = s;
    if (!frame || phase === 'starting') return 'Getting ready…';
    if (phase === 'halted' || phase === 'crashed') return 'Training has stopped. The message above says why.';
    if (frame.rewoundFrom !== null) return s.replaying ? 'This is your own run, played back from its saved moments.' : 'You went back in time. Press Train to take a new path from here.';
    if (phase === 'training') return 'It is practising. Watch the border bend toward the right place, then press Pause.';
    if (frame.step === 0) return 'It knows nothing yet. Press Train and watch the colors move.';
    const { trainAcc, valAcc } = frame.metrics;
    if (trainAcc < 0.9) return 'It still makes many mistakes. The dots in brackets are the ones it gets wrong. Let it train longer.';
    if (trainAcc - valAcc > 0.08) return 'It does better on practice dots than on test dots, so it has partly memorized them.';
    return 'It has learned the pattern, because it does well on test dots it never practised on.';
  });
  return <p className="now" data-testid="now">{text}</p>;
}
