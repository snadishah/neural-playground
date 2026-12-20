import { lazy, Suspense } from 'react';
import { actions, TRACE_FRAMES, useStore } from '../state/store.ts';
import { fixed, precise, subscript, whole } from './format.ts';
import { unitName } from './NetworkView.tsx';
import { explain, plain } from './traceText.ts';
import { Button, Check, Icon } from './ui.tsx';

export const loadTex = () => import('./Tex.tsx');
export const Tex = lazy(loadTex);

export function TracePanel() {
  const trace = useStore((s) => s.trace);
  const ref = useStore((s) => s.weight);
  const at = useStore((s) => s.traceFrame);
  const setup = useStore((s) => s.setup);
  const applied = useStore((s) => s.applied);
  const step = useStore((s) => s.frame?.step ?? 0);
  const phase = useStore((s) => s.phase);
  const math = useStore((s) => s.prefs.math);

  if (!trace || !ref) return null;

  const layers = trace.net.weights.length;
  const { formula, numbers, text } = explain(trace, ref, at, setup);
  const k = ref.j * trace.net.sizes[ref.l]! + ref.i;
  const update = trace.updates.W[ref.l]![k]!;
  const moved = step !== trace.step;
  const lastFrame = at === TRACE_FRAMES.length - 1;

  return (
    <section className="trace" aria-labelledby="trace-title">
      <header className="scene-head">
        <h2 id="trace-title">Why this weight moves</h2>
        <Button look="quiet" icon="close" aria-label="Close trace panel" title="Close" onClick={actions.closeTrace} />
      </header>
      <ol className="frames" aria-label="Trace steps">
        {TRACE_FRAMES.map((name, f) => (
          <li key={name} className={f < at ? 'past' : ''}>
            <button type="button" aria-label={`${f + 1} ${name}`} title={name} aria-current={f === at ? 'step' : undefined} onClick={() => actions.goToFrame(f)}><i /></button>
          </li>
        ))}
      </ol>
      <div className="trace-main">
        <div className="trace-story" aria-live="polite" key={at}>
          <h3>{TRACE_FRAMES[at]}</h3>
          <p className="prose" data-testid="trace-plain">{plain(trace, ref, at, setup)}</p>
        </div>
        <WeightPicker />
        <Check checked={math} onChange={() => actions.setMath(!math)}>Show the math</Check>
        {math && (
          <div className="trace-math">
            <Suspense fallback={<p className="muted">Loading equations…</p>}>
              <Equation tex={formula} />
              <Equation tex={numbers} />
            </Suspense>
            <p className="note">{text}</p>
            <dl className="ledger">
              <div><dt>Old weight</dt><dd>{precise(update.old, 6)}</dd></div>
              <div><dt>This point’s gradient</dt><dd>{precise(trace.point.gradW[ref.l]![k]!)}</dd></div>
              <div><dt>Batch gradient</dt><dd data-testid="batch-gradient">{precise(update.gradient)}</dd></div>
              <div><dt>Change</dt><dd>{precise(update.delta)}</dd></div>
              <div className="total"><dt>New weight</dt><dd data-testid="new-weight">{precise(update.next, 6)}</dd></div>
            </dl>
          </div>
        )}
        <p className="note">Frozen at step {whole(trace.step)}, epoch {fixed(trace.epoch, 1)}. {unitName(ref.l, ref.j, layers)} from {ref.l === 0 ? `x${subscript(ref.i + 1)}` : `unit ${ref.i + 1}`}.</p>
      </div>
      <footer className="trace-foot">
        <p className={`trace-status ${applied && applied.matched === applied.total ? 'ok' : ''}`} role="status">
          {applied
            ? <><Icon name={applied.matched === applied.total ? 'check' : 'alert'} />
              <span>{applied.matched === applied.total ? 'Verified.' : 'Mismatch.'} Weight moved {precise(applied.from, 6)} → {precise(applied.to, 6)}. {applied.matched} of {applied.total} parameters match the prediction exactly.</span></>
            : moved
              ? <><Icon name="alert" /><span>The model is now at step {whole(step)}. This trace still shows step {whole(trace.step)}.</span></>
              : null}
        </p>
        <div className="trace-actions">
          <Button icon="previous" disabled={at === 0} why="This is the first step" aria-label="Back" title="Back" onClick={() => actions.goToFrame(at - 1)} />
          {!lastFrame && <Button icon="next" className="icon-end" look={applied ? 'plain' : 'primary'} onClick={() => actions.goToFrame(at + 1)}>Forward</Button>}
          {moved
            ? <Button look={applied ? 'primary' : 'plain'} onClick={actions.retrace} disabled={phase !== 'paused' && phase !== 'idle'} why="Pause first">Trace step {whole(step)}</Button>
            : <Button look={lastFrame ? 'primary' : 'quiet'} icon="batch" onClick={() => actions.step('stepBatch')}>Apply one batch</Button>}
        </div>
      </footer>
    </section>
  );
}

/** Each comma-separated part is its own box, so long rules wrap on narrow screens. */
function Equation({ tex }: { tex: string }) {
  const parts = tex.split(',\\quad ');
  return <div className="equation">{parts.map((part, i) => <Tex key={i} block>{i < parts.length - 1 ? `${part},` : part}</Tex>)}</div>;
}

function WeightPicker() {
  const trace = useStore((s) => s.trace)!;
  const ref = useStore((s) => s.weight)!;
  const { sizes } = trace.net;
  const layers = sizes.length - 1;
  const select = (label: string, value: number, count: number, name: (n: number) => string, pick: (n: number) => void) => (
    <label><span className="sr-only">{label}</span>
      <select value={value} onChange={(e) => pick(Number(e.target.value))}>
        {Array.from({ length: count }, (_, n) => <option key={n} value={n}>{name(n)}</option>)}
      </select>
    </label>
  );
  return (
    <div className="weight-picker" role="group" aria-label="Traced weight">
      <span className="note">Following the line</span>
      {select('From', ref.i, sizes[ref.l]!, (n) => (ref.l === 0 ? `x${subscript(n + 1)}` : `Unit ${n + 1}`), (i) => actions.selectWeight({ ...ref, i }))}
      <span aria-hidden="true">→</span>
      {select('To unit', ref.j, sizes[ref.l + 1]!, (n) => (ref.l === layers - 1 ? 'Output' : `Unit ${n + 1}`), (j) => actions.selectWeight({ ...ref, j }))}
      {select('In layer', ref.l, layers, (n) => (n === layers - 1 ? 'Output' : `Layer ${n + 1}`), (l) => actions.selectWeight({ l, i: 0, j: 0 }))}
    </div>
  );
}
