import { useEffect, useRef, useState } from 'react';
import { DEFAULT_SETUP, formatSetting, SETUP_LABELS } from '../setup/schema.ts';
import { lastMetrics, RUN_LIMIT, runTitle } from '../records/runs.ts';
import { actions, filteredPoints, isWrong, probability, useStore } from '../state/store.ts';
import { fixed, whole } from './format.ts';
import { PointFilterSelect } from './SurfaceView.tsx';
import { useDestinations } from './TopBar.tsx';
import { Button, Check, Icon, Modal } from './ui.tsx';

const close = () => actions.set({ dialog: null });

export function Dialogs() {
  return <><ProposalDialog /><RunsDialog /><HelpDialog /><PointsDialog /><ShareDialog /></>;
}

function ProposalDialog() {
  const proposal = useStore((s) => s.proposal);
  const setup = useStore((s) => s.setup);
  const step = useStore((s) => s.frame?.step ?? 0);
  // A double-click must not start two runs.
  const [busy, setBusy] = useState(false);
  return (
    <Modal open={proposal !== null} onClose={actions.dismissProposal} title="Start a new run?"
      description={`This change needs fresh weights. Your current run, at step ${whole(step)}, will be saved first.`}>
      {proposal && (
        <>
          <ul className="diff">
            {proposal.changed.map((key) => (
              <li key={key}><span>{SETUP_LABELS[key]}</span><span className="num">{formatSetting(key, setup[key])} → {formatSetting(key, proposal.next[key])}</span></li>
            ))}
          </ul>
          <div className="modal-actions">
            <Button onClick={actions.dismissProposal}>Keep current run</Button>
            <Button look="primary" disabled={busy} why="Saving…" onClick={() => {
              setBusy(true);
              void actions.startNew(proposal.next).finally(() => setBusy(false));
            }}>Save and start new</Button>
          </div>
        </>
      )}
    </Modal>
  );
}

function RunsDialog() {
  const open = useStore((s) => s.dialog === 'runs');
  const runs = useStore((s) => s.runs);
  const current = useStore((s) => s.recordId);
  const baseline = useStore((s) => s.baseline?.id);
  const durable = useStore((s) => s.durable);
  const ready = useStore((s) => s.frame !== null);
  const file = useRef<HTMLInputElement>(null);
  return (
    <Modal open={open} onClose={close} title="Saved runs" kind="side"
      description={durable
        ? `Every run you train is saved in this browser. The ${RUN_LIMIT} most recent are kept.`
        : 'This browser is blocking storage, so runs last only until you close the tab. Export a checkpoint to keep one.'}>
      <div className="row-actions">
        <Button icon="upload" onClick={() => file.current!.click()}>Import checkpoint</Button>
        <Button icon="download" disabled={!ready} why="The engine is not ready" onClick={() => void actions.exportRun()}>Export current</Button>
        <input ref={file} type="file" accept="application/json,.json" className="sr-only" tabIndex={-1} aria-label="Checkpoint file"
          onChange={(e) => {
            const picked = e.target.files?.[0];
            e.target.value = '';
            if (picked) void actions.importFile(picked);
          }} />
      </div>
      {runs.length === 0
        ? <p className="muted">No saved runs yet. Train a network and it appears here.</p>
        : (
          <ul className="runs">
            {runs.map((run) => {
              const { setup, step } = run.checkpoint.state;
              const metrics = lastMetrics(run.checkpoint);
              const title = runTitle(setup);
              const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(run.savedAt);
              return (
                <li key={run.id} data-run={run.id}>
                  <div>
                    <strong>{title}</strong>
                    {run.id === current && <span className="tag">Open now</span>}
                    {run.id === baseline && <span className="tag">Baseline</span>}
                    <p className="note">Seed {setup.seed}, {setup.optimizer === 'adam' ? 'Adam' : 'SGD'} at {setup.lr}, step {whole(step)}. {metrics && `Validation loss ${fixed(metrics.valLoss)}. `}{when}</p>
                  </div>
                  <div className="row-actions">
                    <Button onClick={() => void actions.openRun(run.id)} aria-label={`Open ${title}, step ${whole(step)}`}>Open</Button>
                    <Button look="quiet" icon="pin" onClick={() => void actions.pinBaseline(run.id)} aria-label={`Pin ${title}, step ${whole(step)}, as baseline`}>Pin</Button>
                    <Button look="quiet" icon="download" onClick={() => void actions.exportRun(run.id)} aria-label={`Export ${title}, step ${whole(step)}`}>Export</Button>
                    <Button look="quiet" icon="trash" onClick={() => void actions.deleteRun(run.id)} aria-label={`Delete ${title}, step ${whole(step)}`}>Delete</Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
    </Modal>
  );
}

export const SHORTCUTS: readonly [key: string, name: string][] = [
  ['Space', 'Train or pause'], ['S', 'Step one batch'], ['E', 'Step one epoch'], ['T', 'Open or close Trace'],
  ['[ and ]', 'Previous or next point'], [', and .', 'Back or forward in Trace'], ['Arrow keys', 'On the timeline, rewind or advance one saved step'], ['?', 'Open this help'],
];

const GLOSSARY: readonly [word: string, meaning: string][] = [
  ['Unit', 'A tiny calculator. It adds up what arrives, bends the total, and passes one number on.'],
  ['Weight', 'How strongly one unit listens to another. Learning means changing the weights.'],
  ['Loss', 'How wrong the network is, counting how confident it was. Lower is better.'],
  ['Batch', 'The few points it looks at before each correction.'],
  ['Epoch', 'One pass through every training point.'],
  ['Validation points', 'Points it never trains on. They show whether it learned the pattern or memorized the examples.'],
  ['Gradient', 'Which way, and how strongly, to change a weight so the loss goes down.'],
  ['Decision surface', 'The network’s guess at every spot, not only where there are points.'],
];

function HelpDialog() {
  const open = useStore((s) => s.dialog === 'help');
  const shortcuts = useStore((s) => s.prefs.shortcuts);
  const counters = useStore((s) => s.prefs.counters);
  const tips = useStore((s) => s.prefs.tips);
  const [sure, setSure] = useState(false);
  return (
    <Modal open={open} onClose={() => { setSure(false); close(); }} title="Help and data" kind="side"
      description="Train a small network, pause it, pick a point and trace why a weight moved. Everything runs on this device.">
      <h3>Keyboard</h3>
      <dl className="shortcuts">{SHORTCUTS.map(([key, name]) => <div key={key}><dt><kbd>{key}</kbd></dt><dd>{name}</dd></div>)}</dl>
      <Check checked={shortcuts} onChange={() => actions.setShortcuts(!shortcuts)}>Use single-key shortcuts</Check>
      <Check checked={tips} onChange={() => actions.setTips(!tips)}>Show tips along the top</Check>
      <h3>Words used here</h3>
      <dl className="glossary">{GLOSSARY.map(([word, meaning]) => <div key={word}><dt>{word}</dt><dd>{meaning}</dd></div>)}</dl>
      <h3>What is measured</h3>
      <p className="prose">Four totals are kept in this browser and never sent anywhere. A full journey means you trained, paused, inspected a point and then took one step.</p>
      <dl className="ledger counters">
        <div><dt>Full journeys</dt><dd data-testid="count-journeys">{counters.journeys}</dd></div>
        <div><dt>Runs started</dt><dd data-testid="count-runs">{counters.runs}</dd></div>
        <div><dt>Experiments completed</dt><dd data-testid="count-lessons">{counters.lessons}</dd></div>
        <div><dt>Days with a run</dt><dd data-testid="count-days">{counters.days}</dd></div>
      </dl>
      <div className="row-actions">
        <Button icon="download" onClick={actions.exportCounters}>Export totals</Button>
        <Button onClick={actions.resetCounters}>Reset totals</Button>
      </div>
      <h3>Your data</h3>
      <p className="prose">Saved runs, lesson progress and settings live only in this browser. The app loads no outside code and sends no requests about you.</p>
      {sure ? (
        <div className="confirm" role="group" aria-label="Confirm deletion">
          <p>Delete every saved run, lesson and total? This cannot be undone.</p>
          <Button look="danger" onClick={() => { setSure(false); void actions.eraseAll(); }}>Delete everything</Button>
          <Button onClick={() => setSure(false)}>Keep my data</Button>
        </div>
      ) : <div className="row-actions"><Button icon="trash" onClick={() => setSure(true)}>Delete all local data</Button></div>}
    </Modal>
  );
}

const PAGE = 50;
function PointsDialog() {
  const open = useStore((s) => s.dialog === 'points');
  return (
    <Modal open={open} onClose={close} title="All points" kind="side" description="The same points as on the surface. Selecting one here selects it there.">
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
        <span className="muted">{rows.length} points</span>
        <Button icon="previous" aria-label="Previous page" disabled={at === 0} why="First page" onClick={() => setPage(at - 1)} />
        <span className="num">{at + 1} / {pages}</span>
        <Button icon="next" aria-label="Next page" disabled={at >= pages - 1} why="Last page" onClick={() => setPage(at + 1)} />
      </div>
      <table className="points">
        <thead><tr><th scope="col">Point</th><th scope="col">Class</th><th scope="col">Set</th><th scope="col">x₁</th><th scope="col">x₂</th><th scope="col">P(triangle)</th><th scope="col">Result</th></tr></thead>
        <tbody>
          {rows.slice(at * PAGE, (at + 1) * PAGE).map((k) => (
            <tr key={k} className={k === point ? 'chosen' : ''}>
              <th scope="row"><button type="button" className="link" aria-label={`Select point ${k}`} onClick={() => { actions.selectPoint(k); close(); }}>{k}</button></th>
              <td>{data.y[k] === 0 ? 'circle' : 'triangle'}</td>
              <td>{validation.has(k) ? 'validation' : 'training'}</td>
              <td>{fixed(data.raw[k * 2]!, 2)}</td><td>{fixed(data.raw[k * 2 + 1]!, 2)}</td>
              <td>{logits ? fixed(probability(logits[k]!), 3) : '–'}</td>
              <td>{logits && isWrong(logits, data, k) ? 'wrong' : 'right'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && <p className="muted">No points match this filter.</p>}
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
    <Modal open={open} onClose={close} title="Share setup" description="The browser did not allow copying. Select the link and copy it yourself. It recreates the setup, not the trained weights.">
      <input ref={field} className="share-url" aria-label="Setup link" readOnly value={url} onFocus={(e) => e.target.select()} />
      <div className="modal-actions"><Button look="primary" onClick={() => void actions.share()}>Try copying again</Button></div>
    </Modal>
  );
}

export function MenuDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const destinations = useDestinations();
  return (
    <Modal open={open} onClose={onClose} title="Menu" kind="sheet">
      <ul className="menu-list">
        {destinations.map((d) => (
          <li key={d.icon}><Button look="quiet" icon={d.icon} aria-label={d.name} onClick={() => { if (d.icon !== 'theme') onClose(); d.run(); }}>{d.icon === 'theme' ? `Theme: ${d.label}` : d.label}</Button></li>
        ))}
      </ul>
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
        <p>The training engine stopped. {problem}. Your saved runs are safe.</p>
        <Button look="primary" onClick={actions.restartEngine}>Restart engine</Button>
      </div>
    );
  }
  if (phase !== 'halted' || !halted) return null;
  return (
    <div className="fault" role="alert"><Icon name="alert" />
      <p>Training stopped at step {halted.step} because the next update was not a finite number. The learning rate is probably too high.</p>
      <Button look="primary" onClick={actions.restoreHealthy}>Restore step {halted.healthy.step}</Button>
      <Button onClick={() => void actions.startNew(DEFAULT_SETUP)}>Load the default setup</Button>
    </div>
  );
}
