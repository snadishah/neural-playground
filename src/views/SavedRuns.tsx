import { useRef } from 'react';
import { lastMetrics, RUN_LIMIT, runTitle } from '../records/runs.ts';
import { actions, useStore } from '../state/store.ts';
import { percent, whole } from './format.ts';
import { Button } from './ui.tsx';

/** Every run this browser has kept, and the way in and out for files. */
export function SavedRuns() {
  const runs = useStore((s) => s.runs);
  const current = useStore((s) => s.recordId);
  const baseline = useStore((s) => s.baseline?.id);
  const durable = useStore((s) => s.durable);
  const ready = useStore((s) => s.frame !== null);
  const file = useRef<HTMLInputElement>(null);
  return (
    <section className="saved" aria-labelledby="saved-title">
      <header className="section-head"><h3 id="saved-title">Saved runs</h3></header>
      <p className="note">{durable
        ? `Every run you train is saved in this browser. The ${RUN_LIMIT} most recent are kept.`
        : 'This browser is blocking storage, so runs last only until you close the tab. Save one as a file to keep it.'}</p>
      <div className="row-actions">
        <Button icon="upload" onClick={() => file.current!.click()}>Open a run from a file</Button>
        <Button icon="download" disabled={!ready} why="The engine is not ready" onClick={() => void actions.exportRun()}>Save this run as a file</Button>
        <input ref={file} type="file" accept="application/json,.json" className="sr-only" tabIndex={-1} aria-label="Run file"
          onChange={(e) => {
            const picked = e.target.files?.[0];
            e.target.value = '';
            if (picked) void actions.importFile(picked);
          }} />
      </div>
      {runs.length === 0
        ? <p className="muted">No saved runs yet. Train the network and it appears here.</p>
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
                    {run.id === baseline && <span className="tag">Kept</span>}
                    <p className="note">{metrics && `${percent(metrics.valAcc)} of test dots right, after `}{whole(step)} small {step === 1 ? 'step' : 'steps'}. Correction size {setup.lr}, shuffle number {setup.seed}. {when}</p>
                  </div>
                  <div className="row-actions">
                    <Button onClick={() => void actions.openRun(run.id)} aria-label={`Open ${title}, step ${whole(step)}`}>Open</Button>
                    <Button look="quiet" icon="pin" onClick={() => void actions.pinBaseline(run.id)} aria-label={`Compare ${title}, step ${whole(step)}`}>Compare</Button>
                    <Button look="quiet" icon="download" onClick={() => void actions.exportRun(run.id)} aria-label={`Save as file ${title}, step ${whole(step)}`}>Save as file</Button>
                    <Button look="quiet" icon="trash" onClick={() => void actions.deleteRun(run.id)} aria-label={`Delete ${title}, step ${whole(step)}`}>Delete</Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
    </section>
  );
}
