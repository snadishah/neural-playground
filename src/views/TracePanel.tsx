import { lazy, Suspense } from 'react';
import { actions, TRACE_FRAMES, useStore } from '../state/store.ts';
import { fixed, precise, whole } from './format.ts';
import { explain, plain, TITLES } from './traceText.ts';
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

  const { formula, numbers, text } = explain(trace, ref, at, setup);
  const k = ref.j * trace.net.sizes[ref.l]! + ref.i;
  const update = trace.updates.W[ref.l]![k]!;
  const moved = step !== trace.step;
  const lastFrame = at === TRACE_FRAMES.length - 1;

  return (
    <section className="trace panel" aria-label="Step by step">
      <ol className="frames" aria-label="Steps">
        {TITLES.map((name, f) => (
          <li key={name} className={f < at ? 'past' : ''}>
            <button type="button" aria-label={`${f + 1} ${name}`} title={name} aria-current={f === at ? 'step' : undefined} onClick={() => actions.goToFrame(f)}><i /></button>
          </li>
        ))}
      </ol>
      <div className="trace-story" aria-live="polite" key={at}>
        <p className="note">Step {at + 1} of {TITLES.length}</p>
        <h3>{TITLES[at]}</h3>
        <p className="lead" data-testid="trace-plain">{plain(trace, ref, at, setup)}</p>
      </div>
      <p className={`trace-status ${applied && applied.matched === applied.total ? 'ok' : ''}`} role="status">
        {applied
          ? <><Icon name={applied.matched === applied.total ? 'check' : 'alert'} />
            <span>{applied.matched === applied.total ? 'Done, and it matches.' : 'Mismatch.'} The line went from {precise(applied.from, 6)} to {precise(applied.to, 6)}. {applied.matched} of {applied.total} numbers in the network changed exactly as predicted.</span></>
          : moved
            ? <><Icon name="alert" /><span>The network has moved on to small step {whole(step)}. This story is still about step {whole(trace.step)}.</span></>
            : null}
      </p>
      <div className="trace-actions">
        <Button icon="previous" disabled={at === 0} why="This is the first step" onClick={() => actions.goToFrame(at - 1)}>Back</Button>
        {!lastFrame && <Button icon="next" className="icon-end" look="primary" onClick={() => actions.goToFrame(at + 1)}>Next</Button>}
        {lastFrame && !moved && <Button look="primary" icon="batch" onClick={() => actions.step('stepBatch')}>Make this change</Button>}
        {moved && <Button look={applied ? 'primary' : 'plain'} onClick={actions.retrace} disabled={phase !== 'paused' && phase !== 'idle'} why="Pause first">Follow it again from here</Button>}
      </div>
      <div className="trace-math">
        <Check checked={math} onChange={() => actions.setMath(!math)}>Show the math</Check>
        {math && (
          <>
            <p className="note">Textbooks call this step: {TRACE_FRAMES[at]!.toLowerCase()}. Frozen at step {whole(trace.step)}, round {fixed(trace.epoch, 1)}.</p>
            <Suspense fallback={<p className="muted">Loading equations…</p>}>
              <Equation tex={formula} />
              <Equation tex={numbers} />
            </Suspense>
            <p className="note">{text}</p>
            <WeightPicker />
            <dl className="ledger">
              <div><dt>Old strength</dt><dd>{precise(update.old, 6)}</dd></div>
              <div><dt>Blame from this dot</dt><dd>{precise(trace.point.gradW[ref.l]![k]!)}</dd></div>
              <div><dt>Average blame</dt><dd data-testid="batch-gradient">{precise(update.gradient)}</dd></div>
              <div><dt>Change</dt><dd>{precise(update.delta)}</dd></div>
              <div className="total"><dt>New strength</dt><dd data-testid="new-weight">{precise(update.next, 6)}</dd></div>
            </dl>
          </>
        )}
      </div>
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
    <div className="weight-picker" role="group" aria-label="Line being followed">
      <span className="note">Follow a different line</span>
      {select('From', ref.i, sizes[ref.l]!, (n) => (ref.l === 0 ? ['across', 'up'][n]! : `neuron ${n + 1}`), (i) => actions.selectWeight({ ...ref, i }))}
      <span aria-hidden="true">→</span>
      {select('To neuron', ref.j, sizes[ref.l + 1]!, (n) => (ref.l === layers - 1 ? 'last neuron' : `neuron ${n + 1}`), (j) => actions.selectWeight({ ...ref, j }))}
      {select('In layer', ref.l, layers, (n) => (n === layers - 1 ? 'answer' : `layer ${n + 1}`), (l) => actions.selectWeight({ l, i: 0, j: 0 }))}
    </div>
  );
}
