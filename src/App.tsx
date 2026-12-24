import { useEffect, type ComponentType } from 'react';
import { Change } from './pages/Change.tsx';
import { Experiments } from './pages/Experiments.tsx';
import { Inside } from './pages/Inside.tsx';
import { Start } from './pages/Start.tsx';
import { Train } from './pages/Train.tsx';
import { Why } from './pages/Why.tsx';
import { actions, useStore, type Tab } from './state/store.ts';
import { Compare } from './views/Compare.tsx';
import { Dialogs, Fault } from './views/dialogs.tsx';
import { percent, whole } from './views/format.ts';
import { TopBar } from './views/TopBar.tsx';
import { loadTex } from './views/TracePanel.tsx';
import { Toaster, useMedia } from './views/ui.tsx';
import { PAGES } from './views/words.ts';

const VIEWS: Record<Tab, ComponentType> = {
  start: Start, train: Train, inside: Inside, why: Why, change: Change, experiments: Experiments, compare: Compare,
};

export function App() {
  const tab = useStore((s) => s.tab);
  useEffect(() => {
    void actions.boot();
    void loadTex(); // so the math still works if the network drops later
  }, []);
  useTheme();
  useShortcuts();
  useEffect(() => {
    document.title = `${PAGES.find((p) => p.tab === tab)!.name} | Neural Playground`;
  }, [tab]);

  const Page = VIEWS[tab];
  return (
    <>
      <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>Skip to the page</a>
      <TopBar />
      <main id="main" tabIndex={-1}>
        {tab !== 'start' && <Fault />}
        <Page key={tab} />
      </main>
      <Dialogs />
      <Toaster />
      <Announcer />
    </>
  );
}

/** Speaks phase changes and final numbers, never individual frames. */
function Announcer() {
  const text = useStore((s) => {
    if (s.phase === 'training') return 'Training.';
    if (s.phase === 'halted') return 'Training stopped.';
    if (s.phase !== 'paused' || !s.frame) return '';
    const { metrics, step, rewoundFrom } = s.frame;
    if (s.replaying) return 'Playing the run back.';
    if (rewoundFrom !== null) return '';
    return `Paused at small step ${whole(step)}. ${percent(metrics.trainAcc)} of practice dots right, ${percent(metrics.valAcc)} of test dots right.`;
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
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#101215' : '#FFFFFF');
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
        t: () => (s.trace ? actions.closeTrace() : actions.follow()),
        '[': () => actions.cyclePoint(-1),
        ']': () => actions.cyclePoint(1),
        ',': () => s.trace && actions.goToFrame(s.traceFrame - 1),
        '.': () => s.trace && actions.goToFrame(s.traceFrame + 1),
        '?': () => actions.set({ dialog: 'help' }),
      };
      // The introduction has a small network of its own, so these keys would act out of sight.
      if (s.tab === 'start' && e.key !== '?') return;
      const action = run[e.key.toLowerCase()];
      if (!action || (e.repeat && e.key === ' ')) return;
      e.preventDefault();
      action();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
