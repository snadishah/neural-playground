import { actions, useStore } from '../state/store.ts';
import { Button } from './ui.tsx';
import { PAGES } from './words.ts';

export function Mark() {
  return (
    <svg className="mark" viewBox="0 0 32 32" width="30" height="30" aria-hidden="true">
      <path className="mark-contour" d="M3 23.5C9 23.5 9.5 9 16.5 9S23 21 29 21" />
      <circle className="mark-a" cx="21.6" cy="7.6" r="4" />
      <path className="mark-b" d="M10 20.4l4.4 7.6H5.6z" />
    </svg>
  );
}

const NEXT_THEME = { system: 'light', light: 'dark', dark: 'system' } as const;
const THEME_NAME = { system: 'Auto', light: 'Light', dark: 'Dark' } as const;

export function TopBar() {
  const tab = useStore((s) => s.tab);
  const theme = useStore((s) => s.prefs.theme);
  const training = useStore((s) => s.phase === 'training');
  return (
    <header className="topbar">
      <div className="topbar-in">
        <div className="brand"><Mark /><h1>Neural Playground</h1></div>
        <nav className="tabs" aria-label="Pages">
          {PAGES.map((p) => (
            <a key={p.tab} href={`#${p.tab}`} aria-current={p.tab === tab ? 'page' : undefined}
              ref={(node) => { if (node && p.tab === tab) node.parentElement!.scrollLeft = node.offsetLeft - 60; }}>
              {p.name}{p.tab === 'train' && training && tab !== 'train' && <i className="live" title="Still training" />}
            </a>
          ))}
        </nav>
        <div className="utilities">
          <Button look="quiet" icon="help" onClick={() => actions.set({ dialog: 'help' })}>Help</Button>
          <Button look="quiet" icon="theme" aria-label={`Colors: ${THEME_NAME[theme]}. Switch to ${THEME_NAME[NEXT_THEME[theme]]}`}
            title={`Colors: ${THEME_NAME[theme]}`} onClick={() => actions.setTheme(NEXT_THEME[theme])} />
        </div>
      </div>
    </header>
  );
}
