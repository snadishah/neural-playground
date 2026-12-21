import { MODES, requestedMode } from './fixtures.ts';

const NAMES = { worst: 'Worst case', one: 'Just one', empty: 'Empty' };

/** Development only: moves between the fixtures. A reload keeps the choice. */
export function DataSwitch() {
  const mode = requestedMode();
  const look = (on: boolean) => ({ padding: '4px 10px', borderRadius: 12, color: '#111', textDecoration: 'none', background: on ? '#fff' : 'none' });
  return (
    <nav aria-label="Fixtures" style={{ position: 'fixed', bottom: 8, left: '50%', transform: 'translateX(-50%)', zIndex: 999, display: 'flex', padding: 2, borderRadius: 14, background: '#bbb', font: '12px system-ui' }}>
      <a href={location.pathname} style={look(false)}>Real data</a>
      {MODES.map((m) => <a key={m} href={`?data=${m}`} aria-current={m === mode ? 'page' : undefined} style={look(m === mode)}>{NAMES[m]}</a>)}
    </nav>
  );
}
