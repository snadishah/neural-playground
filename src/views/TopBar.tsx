import { actions, useStore } from '../state/store.ts';
import { fixed, percent } from './format.ts';
import { Button, Icon, type IconName } from './ui.tsx';

export function Mark() {
  return (
    <svg className="mark" viewBox="0 0 32 32" width="28" height="28" aria-hidden="true">
      <path className="mark-contour" d="M3 23.5C9 23.5 9.5 9 16.5 9S23 21 29 21" />
      <circle className="mark-a" cx="21.6" cy="7.6" r="4" />
      <path className="mark-b" d="M10 20.4l4.4 7.6H5.6z" />
    </svg>
  );
}

export function RunControls({ compact = false }: { compact?: boolean }) {
  const phase = useStore((s) => s.phase);
  const started = useStore((s) => (s.frame?.step ?? 0) > 0 || s.frame?.rewoundFrom != null);
  const rewound = useStore((s) => s.frame?.rewoundFrom != null);
  const training = phase === 'training';
  const ready = phase === 'idle' || phase === 'paused';
  const why = training ? 'Pause first' : phase === 'halted' ? 'Restore a valid state first' : 'The engine is not ready';
  return (
    <div className="run-controls" role="group" aria-label="Run">
      <Button look="primary" className="train" icon={training ? 'pause' : 'play'} onClick={actions.toggle}
        disabled={!ready && !training} why={why} title={rewound ? 'Continue from the moment on show. The longer run is saved.' : undefined}>{training ? 'Pause' : 'Train'}</Button>
      <Button look="quiet" icon="batch" onClick={() => actions.step('stepBatch')} disabled={!ready} why={why}
        aria-label="Step batch" title="Make one correction, from one small batch of points">{compact ? 'Batch' : 'Step batch'}</Button>
      <Button look="quiet" icon="epoch" onClick={() => actions.step('stepEpoch')} disabled={!ready} why={why}
        aria-label="Step epoch" title="Go once through every training point">{compact ? 'Epoch' : 'Step epoch'}</Button>
      <Button look="quiet" icon="reset" onClick={() => void actions.reset()} disabled={phase === 'starting' || phase === 'crashed' || (!started && phase !== 'halted')}
        why="Nothing to reset yet" title="Forget everything and return to the starting weights">Reset</Button>
    </div>
  );
}

export function Readouts() {
  const frame = useStore((s) => s.frame);
  const items: [id: string, name: string, value: string, title: string][] = [
    ['epoch', 'Epoch', frame ? fixed(frame.epoch, 1) : '–', 'How many times it has gone through the training points'],
    ['train', 'Seen correct', frame ? percent(frame.metrics.trainAcc) : '–', 'Training points it judges correctly'],
    ['val', 'Unseen correct', frame ? percent(frame.metrics.valAcc) : '–', 'Validation points it judges correctly. It never trains on these.'],
    ['loss', 'Loss', frame ? fixed(frame.metrics.trainLoss) : '–', 'How wrong it is on training points, counting confidence. Lower is better.'],
  ];
  return (
    <dl className="readouts">
      {items.map(([id, name, value, title]) => (
        <div key={id} title={title}>
          <dt>{name}</dt>
          <dd data-testid={`readout-${id}`}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const NEXT_THEME = { system: 'light', light: 'dark', dark: 'system' } as const;
const THEME_NAME = { system: 'Auto', light: 'Light', dark: 'Dark' } as const;

/** Shared by the desktop bar and the small-screen menu. */
export function useDestinations(): { icon: IconName; label: string; name: string; run: () => void }[] {
  const theme = useStore((s) => s.prefs.theme);
  const lessonsOpen = useStore((s) => s.lessonsOpen);
  return [
    { icon: 'flask', label: 'Experiments', name: 'Experiments', run: () => actions.set({ lessonsOpen: !lessonsOpen }) },
    { icon: 'labs', label: 'Labs', name: 'Labs', run: () => actions.set({ dialog: 'labs' }) },
    { icon: 'runs', label: 'Runs', name: 'Saved runs', run: () => actions.set({ dialog: 'runs' }) },
    { icon: 'share', label: 'Share setup', name: 'Share setup', run: () => void actions.share() },
    { icon: 'help', label: 'Help and data', name: 'Help and data', run: () => actions.set({ dialog: 'help' }) },
    { icon: 'theme', label: THEME_NAME[theme], name: `Theme: ${THEME_NAME[theme]}. Switch to ${THEME_NAME[NEXT_THEME[theme]]}`, run: () => actions.setTheme(NEXT_THEME[theme]) },
  ];
}

/** Named on the bar; the rest are icons with a tooltip. */
const WORDED: readonly IconName[] = ['flask', 'labs', 'runs'];

export function TopBar({ small, onMenu }: { small: boolean; onMenu: () => void }) {
  const destinations = useDestinations();
  const lessonsOpen = useStore((s) => s.lessonsOpen);
  return (
    <header className="topbar">
      <div className="brand"><Mark /><h1>Neural Playground</h1></div>
      <Guide />
      {small ? (
        <button type="button" className="button quiet menu-button" onClick={onMenu}><Icon name="menu" /><span>Menu</span></button>
      ) : (
        <nav className="destinations" aria-label="Tools">
          {destinations.map((d) => (
            <Button key={d.icon} look="quiet" icon={d.icon} aria-label={d.name} title={WORDED.includes(d.icon) ? undefined : d.name} onClick={d.run}
              aria-expanded={d.icon === 'flask' ? lessonsOpen : undefined}>{WORDED.includes(d.icon) ? d.label : undefined}</Button>
          ))}
        </nav>
      )}
    </header>
  );
}

/** One sentence about the next useful thing to do. It follows what the user has really done. */
function Guide() {
  const text = useStore((s) => {
    const { frame, phase, prefs, trace, applied, point, journey } = s;
    if (!prefs.tips || !frame || phase === 'starting' || phase === 'crashed' || phase === 'halted') return null;
    if (frame.rewoundFrom !== null) return s.replaying ? 'This is your real run, played back from its saved steps.' : 'You are looking at an earlier moment. Press Train to take a different path from here.';
    if (applied) return 'That was one real step of learning. Training is this, thousands of times. Try an experiment next.';
    if (trace) return s.traceFrame < 7 ? 'Press Forward to follow the number through the network, then back.' : 'Press Apply one batch to make this exact change.';
    if (phase === 'training') return 'Each square shows what one unit responds to. Watch them take shape, then press Pause.';
    if (frame.step === 0) return 'This network knows nothing yet. Press Train and watch it learn. All data stays on this device.';
    if (point === null) return journey >= 2 || !prefs.welcomed ? 'Click any point to ask about it. Ones in brackets are misjudged.' : 'Click any point, or drag the handle under the curve to rewind.';
    return 'Press Trace to see why the network judged this point the way it did.';
  });
  if (!text) return <span className="guide" />;
  return (
    <div className="guide">
      <p key={text} data-testid="guide">{text}</p>
      <Button look="quiet" icon="close" aria-label="Hide tips" title="Hide tips. Help turns them back on." onClick={() => actions.setTips(false)} />
    </div>
  );
}
