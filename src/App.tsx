import { useEffect, useState } from 'react';
import { LabsDialog } from './labs/Labs.tsx';
import { LessonPanel } from './lessons/LessonPanel.tsx';
import { actions, useStore, type Panel } from './state/store.ts';
import { Compare } from './views/Compare.tsx';
import { Curves, RewindStatus } from './views/Curves.tsx';
import { Dialogs, Fault, MenuDialog } from './views/dialogs.tsx';
import { fixed, whole } from './views/format.ts';
import { NetworkView } from './views/NetworkView.tsx';
import { SetupBar, SetupPanel, SpeedChoice } from './views/SetupPanel.tsx';
import { PointBar, SurfaceView } from './views/SurfaceView.tsx';
import { Readouts, RunControls, TopBar } from './views/TopBar.tsx';
import { loadTex, TracePanel } from './views/TracePanel.tsx';
import { Button, Modal, Segmented, Toaster, useMedia } from './views/ui.tsx';

const PANELS = [{ value: 'curves', label: 'Learning curve' }, { value: 'compare', label: 'Compare runs' }] as const;

export function App() {
  const small = useMedia('(max-width: 759px)');
  const wide = useMedia('(min-width: 1180px)');
  const [menu, setMenu] = useState(false);
  const panel = useStore((s) => s.panel);
  const lessonsOpen = useStore((s) => s.lessonsOpen);
  const tracing = useStore((s) => s.trace !== null && s.weight !== null);
  const setupOpen = useStore((s) => s.dialog === 'setup');

  useEffect(() => {
    void actions.boot();
    void loadTex(); // so the math still works if the network drops later
  }, []);
  useTheme();
  useShortcuts();

  const docked = lessonsOpen && wide;
  return (
    <div className={`app ${docked ? 'with-lessons' : ''}`}>
      <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>Skip to the experiment</a>
      <TopBar small={small} onMenu={() => setMenu(true)} />
      <div className="controls" role="region" aria-label="Controls">
        {!small && <><RunControls /><SetupBar /></>}
        <Readouts />
      </div>
      {docked && (
        <aside className="rail" aria-label="Experiments">
          <Button look="quiet" icon="close" className="rail-close" aria-label="Close Experiments" title="Close" onClick={() => actions.set({ lessonsOpen: false })} />
          <LessonPanel />
        </aside>
      )}
      <main id="main" tabIndex={-1}>
        <Fault />
        <div className={`stage ${tracing ? 'tracing' : ''}`}>
          <SurfaceView />
          <PointBar />
          <NetworkView />
          {tracing && <TracePanel />}
        </div>
        <section className="strip" aria-label="Results">
          <div className="strip-head">
            <Segmented<Panel> label="Results view" value={panel} onChange={actions.setPanel} options={PANELS} />
            <RewindStatus />
            <div className="pace"><Speed />{!small && <SpeedChoice />}</div>
          </div>
          {panel === 'curves' ? <Curves /> : <Compare />}
        </section>
      </main>
      {small && (
        <div className="action-bar">
          <RunControls compact />
          <Button look="quiet" icon="setup" onClick={() => actions.set({ dialog: 'setup' })}>Setup</Button>
        </div>
      )}
      {small && <Modal open={setupOpen} onClose={() => actions.set({ dialog: null })} title="Setup" kind="sheet"><SetupPanel /></Modal>}
      {!wide && (
        <Modal open={lessonsOpen} onClose={() => actions.set({ lessonsOpen: false })} title="Experiments" kind={small ? 'sheet' : 'side'}><LessonPanel /></Modal>
      )}
      <Dialogs />
      <LabsDialog />
      <MenuDialog open={menu} onClose={() => setMenu(false)} />
      <Toaster />
      <Announcer />
    </div>
  );
}

function Speed() {
  const rate = useStore((s) => (s.phase === 'training' ? s.frame?.updatesPerSecond ?? 0 : null));
  return rate === null ? null : <span className="muted num" data-testid="speed">{Math.round(rate).toLocaleString('en')} updates/s</span>;
}

/** Speaks phase changes and final numbers, never individual frames. */
function Announcer() {
  const text = useStore((s) => {
    if (s.phase === 'training') return 'Training.';
    if (s.phase === 'halted') return 'Training stopped.';
    if (s.phase !== 'paused' || !s.frame) return '';
    const { metrics, epoch, step, rewoundFrom } = s.frame;
    if (s.replaying) return 'Replaying the run.';
    if (rewoundFrom !== null) return '';
    return `Paused at step ${whole(step)}, epoch ${fixed(epoch, 1)}. Training loss ${fixed(metrics.trainLoss)}, validation loss ${fixed(metrics.valLoss)}.`;
  });
  return <p className="sr-only" role="status" data-testid="announcer">{text}</p>;
}

function useTheme(): void {
  const theme = useStore((s) => s.prefs.theme);
  const phase = useStore((s) => s.phase);
  const systemDark = useMedia('(prefers-color-scheme: dark)');
  useEffect(() => {
    if (phase === 'starting') return; // preferences are not loaded yet
    const dark = theme === 'dark' || (theme === 'system' && systemDark);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0E1013' : '#EEF1F5');
  }, [theme, systemDark, phase]);
}

function useShortcuts(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useStore.getState();
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || !s.prefs.shortcuts) return;
      if (s.dialog || s.proposal || document.querySelector('[role="dialog"]')) return;
      const target = e.target as HTMLElement;
      if (target.closest('input:not([type=checkbox], [type=radio], [type=range]), select, textarea')) return;
      if (e.key === ' ' && target.closest('button, input, [role=button], a')) return;
      const run: Record<string, () => void> = {
        ' ': actions.toggle,
        s: () => actions.step('stepBatch'),
        e: () => actions.step('stepEpoch'),
        t: () => (s.trace ? actions.closeTrace() : actions.openTrace()),
        '[': () => actions.cyclePoint(-1),
        ']': () => actions.cyclePoint(1),
        ',': () => s.trace && actions.goToFrame(s.traceFrame - 1),
        '.': () => s.trace && actions.goToFrame(s.traceFrame + 1),
        '?': () => actions.set({ dialog: 'help' }),
      };
      const action = run[e.key.toLowerCase()];
      if (!action || (e.repeat && e.key === ' ')) return;
      e.preventDefault();
      action();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
