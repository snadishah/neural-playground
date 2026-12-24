import { useEffect, useRef, useState } from 'react';
import { DEFAULT_SETUP, formatSetting, SETUP_LABELS } from '../setup/schema.ts';
import { actions, filteredPoints, isWrong, probability, useStore } from '../state/store.ts';
import { fixed, percent, whole } from './format.ts';
import { PointFilterSelect } from './SurfaceView.tsx';
import { Button, Check, Icon, Modal } from './ui.tsx';
import { BUTTONS, PAGES, WORDS } from './words.ts';

const close = () => actions.set({ dialog: null });

export function Dialogs() {
  return <><ProposalDialog /><HelpDialog /><PointsDialog /><ShareDialog /></>;
}

function ProposalDialog() {
  const proposal = useStore((s) => s.proposal);
  const setup = useStore((s) => s.setup);
  const step = useStore((s) => s.frame?.step ?? 0);
  // A double-click must not start two runs.
  const [busy, setBusy] = useState(false);
  return (
    <Modal open={proposal !== null} onClose={actions.dismissProposal} title="Start a new run?"
      description={`With this change the network has to start learning again. Your current run, at small step ${whole(step)}, is saved first.`}>
      {proposal && (
        <>
          <ul className="diff">
            {proposal.changed.map((key) => (
              <li key={key}><span>{SETUP_LABELS[key]}</span><span className="num">{formatSetting(key, setup[key])} → {formatSetting(key, proposal.next[key])}</span></li>
            ))}
          </ul>
          <div className="modal-actions">
            <Button onClick={actions.dismissProposal}>Keep this run</Button>
            <Button look="primary" disabled={busy} why="Saving…" onClick={() => {
              setBusy(true);
              void actions.startNew(proposal.next).finally(() => setBusy(false));
            }}>Save it and start new</Button>
          </div>
        </>
      )}
    </Modal>
  );
}

export const SHORTCUTS: readonly [key: string, name: string][] = [
  ['Space', 'Train or pause'], ['S', 'One small step'], ['E', 'One full round'], ['T', 'Follow a dot, or stop following it'],
  ['[ and ]', 'Previous or next dot'], [', and .', 'Back or forward while following a dot'], ['Arrow keys', 'On the time slider, go back or forward one moment'], ['?', 'Open this help'],
];

function HelpDialog() {
  const open = useStore((s) => s.dialog === 'help');
  const shortcuts = useStore((s) => s.prefs.shortcuts);
  const counters = useStore((s) => s.prefs.counters);
  const [sure, setSure] = useState(false);
  return (
    <Modal open={open} onClose={() => { setSure(false); close(); }} title="Help" kind="side"
      description="This program teaches a small network to tell blue circles from orange triangles, and shows you everything that happens inside it.">
      <div className="row-actions"><Button icon="play" onClick={() => { close(); actions.go('start'); }}>Show me the introduction again</Button></div>
      <h3>What each button does</h3>
      <ul className="meanings">
        {Object.values(BUTTONS).map((b) => <li key={b.name}><Icon name={b.icon} size={20} /><span><strong>{b.name}</strong>{b.about}</span></li>)}
      </ul>
      <h3>What each page is for</h3>
      <ul className="meanings">
        {PAGES.map((p) => <li key={p.tab}><Icon name={p.icon} size={20} /><span><strong>{p.name}</strong>{p.about}</span></li>)}
      </ul>
      <h3>Words used here</h3>
      <dl className="glossary">{WORDS.map(([word, meaning, textbook]) => <div key={word}><dt>{word}</dt><dd>{meaning}{textbook && ` Textbooks say “${textbook}”.`}</dd></div>)}</dl>
      <h3>Keyboard</h3>
      <dl className="shortcuts">{SHORTCUTS.map(([key, name]) => <div key={key}><dt><kbd>{key}</kbd></dt><dd>{name}</dd></div>)}</dl>
      <Check checked={shortcuts} onChange={() => actions.setShortcuts(!shortcuts)}>Use these keys</Check>
      <h3>Your data</h3>
      <p className="prose">Saved runs, progress and settings stay in this browser. Nothing is ever sent anywhere. These four totals are kept here too. A full journey means you trained, paused, looked at a dot and then took one small step.</p>
      <dl className="ledger counters">
        <div><dt>Full journeys</dt><dd data-testid="count-journeys">{counters.journeys}</dd></div>
        <div><dt>Runs started</dt><dd data-testid="count-runs">{counters.runs}</dd></div>
        <div><dt>Experiments completed</dt><dd data-testid="count-lessons">{counters.lessons}</dd></div>
        <div><dt>Days with a run</dt><dd data-testid="count-days">{counters.days}</dd></div>
      </dl>
      <div className="row-actions">
        <Button icon="download" onClick={actions.exportCounters}>Save totals as a file</Button>
        <Button onClick={actions.resetCounters}>Set totals to zero</Button>
      </div>
      {sure ? (
        <div className="confirm" role="group" aria-label="Confirm deletion">
          <p>Delete every saved run, all progress and all totals? This cannot be undone.</p>
          <Button look="danger" onClick={() => { setSure(false); void actions.eraseAll(); }}>Delete everything</Button>
          <Button onClick={() => setSure(false)}>Keep my data</Button>
        </div>
      ) : <div className="row-actions"><Button icon="trash" onClick={() => setSure(true)}>Delete all my data</Button></div>}
    </Modal>
  );
}

const PAGE = 50;
function PointsDialog() {
  const open = useStore((s) => s.dialog === 'points');
  return (
    <Modal open={open} onClose={close} title="All dots" kind="side" description="Every dot on the map. Press a number to choose that dot.">
      <PointsTable />
    </Modal>
  );
}

function PointsTable() {
  const data = useStore((s) => s.data);
  const frame = useStore((s) => s.frame);
  const filter = useStore((s) => s.filter);
  const point = useStore((s) => s.point);
  const [page, setPage] = useState(0);
  const rows = filteredPoints({ data, frame, filter });
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const at = Math.min(page, pages - 1);
  const logits = frame ? frame.logits : null;
  const validation = new Set(data.val);
  return (
    <>
      <div className="row-actions">
        <PointFilterSelect id="points-filter" />
        <span className="muted">{rows.length} {rows.length === 1 ? 'dot' : 'dots'}</span>
        <Button icon="previous" aria-label="Previous page" disabled={at === 0} why="First page" onClick={() => setPage(at - 1)} />
        <span className="num">{at + 1} / {pages}</span>
        <Button icon="next" aria-label="Next page" disabled={at >= pages - 1} why="Last page" onClick={() => setPage(at + 1)} />
      </div>
      <table className="points">
        <thead><tr><th scope="col">Dot</th><th scope="col">Really a</th><th scope="col">Used for</th><th scope="col">Across</th><th scope="col">Up</th><th scope="col">Sure it is a triangle</th><th scope="col">Guess</th></tr></thead>
        <tbody>
          {rows.slice(at * PAGE, (at + 1) * PAGE).map((k) => (
            <tr key={k} className={k === point ? 'chosen' : ''}>
              <th scope="row"><button type="button" className="link" aria-label={`Choose dot ${k}`} onClick={() => { actions.selectPoint(k); close(); }}>{k}</button></th>
              <td>{data.y[k] === 0 ? 'circle' : 'triangle'}</td>
              <td>{validation.has(k) ? 'test' : 'practice'}</td>
              <td>{fixed(data.raw[k * 2]!, 2)}</td><td>{fixed(data.raw[k * 2 + 1]!, 2)}</td>
              <td>{logits ? percent(probability(logits[k]!)) : '–'}</td>
              <td>{logits && isWrong(logits, data, k) ? 'wrong' : 'right'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && <p className="muted">No dots match.</p>}
    </>
  );
}

function ShareDialog() {
  const open = useStore((s) => s.dialog === 'share');
  const url = useStore((s) => s.shareUrl);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open) requestAnimationFrame(() => field.current?.select());
  }, [open]);
  return (
    <Modal open={open} onClose={close} title="Copy this link" description="The browser did not allow copying. Select the link and copy it yourself. It opens the same dots, network and settings, not what the network learned.">
      <input ref={field} className="share-url" aria-label="Setup link" readOnly value={url} onFocus={(e) => e.target.select()} />
      <div className="modal-actions"><Button look="primary" onClick={() => void actions.share()}>Try copying again</Button></div>
    </Modal>
  );
}

/** Faults that stop training. They stay on screen until resolved. */
export function Fault() {
  const phase = useStore((s) => s.phase);
  const halted = useStore((s) => s.halted);
  const problem = useStore((s) => s.problem);
  if (phase === 'crashed') {
    return (
      <div className="fault" role="alert"><Icon name="alert" />
        <p>The part that does the training stopped. {problem}. Your saved runs are safe.</p>
        <Button look="primary" onClick={actions.restartEngine}>Start it again</Button>
      </div>
    );
  }
  if (phase !== 'halted' || !halted) return null;
  return (
    <div className="fault" role="alert"><Icon name="alert" />
      <p>Training stopped at small step {halted.step}. The corrections grew so large that the numbers broke. The correction size is probably too big.</p>
      <Button look="primary" onClick={actions.restoreHealthy}>Go back to step {halted.healthy.step}</Button>
      <Button onClick={() => void actions.startNew(DEFAULT_SETUP)}>Use the usual settings</Button>
    </div>
  );
}
