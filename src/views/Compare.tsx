import { useEffect, useMemo, useRef } from 'react';
import { generate, type Dataset } from '../datasets/index.ts';
import { createWorkspace, emptyNetwork, type Network } from '../engine/network.ts';
import { fillSurfaceRows, type Surface } from '../engine/surface.ts';
import { runTitle, type RunRecord } from '../records/runs.ts';
import { changedKeys, formatSetting, SETUP_LABELS, type Setup } from '../setup/schema.ts';
import { actions, frameNetwork, useStore } from '../state/store.ts';
import { fitView, viewDomain, type View } from '../state/view.ts';
import { tokens } from '../theme/tokens.ts';
import { drawSurface, MARGIN } from './drawSurface.ts';
import { fixed, percent } from './format.ts';
import { Button, Icon } from './ui.tsx';

const DATA_KEYS: readonly (keyof Setup)[] = ['dataset', 'n', 'noise', 'trainFrac', 'seed'];

function recordNetwork(record: RunRecord): Network {
  const { setup, weights, biases } = record.checkpoint.state;
  const net = emptyNetwork(setup.hidden, setup.activation);
  net.layers.forEach((layer, l) => {
    layer.W.set(weights[l]!);
    layer.b.set(biases[l]!);
  });
  return net;
}

export function Compare() {
  const baseline = useStore((s) => s.baseline);
  const history = useStore((s) => s.history);
  const setup = useStore((s) => s.setup);
  const events = useStore((s) => s.events);
  const started = useStore((s) => (s.frame?.step ?? 0) > 0);
  const phase = useStore((s) => s.phase);
  if (!baseline) {
    return (
      <div className="empty">
        <p className="prose">Pin a run, change one setting, train again. Both runs share the same chart axes, so you can see what that one change did.</p>
        <Button look="primary" icon="pin" disabled={!started || phase === 'training'} why={started ? 'Pause first' : 'Train at least one step first'}
          onClick={() => void actions.pinBaseline()}>Pin this run as baseline</Button>
        <Button onClick={() => actions.set({ dialog: 'runs' })}>Choose a saved run</Button>
      </div>
    );
  }
  const { checkpoint } = baseline;
  const base = checkpoint.state.setup;
  const changed = changedKeys(base, setup);
  const differentData = changed.some((key) => DATA_KEYS.includes(key));
  const tuned = events.length > 0 || checkpoint.events.length > 0;
  // Compare at the last epoch both runs reached, never beyond either.
  const shared = Math.min(history.at(-1)?.epoch ?? 0, checkpoint.history.at(-1)?.epoch ?? 0);
  const at = (points: typeof history) => points.findLast((p) => p.epoch <= shared + 1e-9) ?? points[0];
  const [a, b] = [at([...checkpoint.history]), at(history)];
  const rows = a && b ? [
    ['Training loss', fixed(a.trainLoss), fixed(b.trainLoss), fixed(b.trainLoss - a.trainLoss)],
    ['Validation loss', fixed(a.valLoss), fixed(b.valLoss), fixed(b.valLoss - a.valLoss)],
    ['Training correct', percent(a.trainAcc, 1), percent(b.trainAcc, 1), `${fixed((b.trainAcc - a.trainAcc) * 100, 1)} pts`],
    ['Validation correct', percent(a.valAcc, 1), percent(b.valAcc, 1), `${fixed((b.valAcc - a.valAcc) * 100, 1)} pts`],
  ] : [];

  return (
    <div className="compare">
      <div className="compare-diff">
        <h3>What changed</h3>
        {changed.length === 0
          ? <p className="note">Nothing. With the same setup and seed, both runs follow the same path.</p>
          : (
            <ul>
              {changed.map((key) => (
                <li key={key}><span>{SETUP_LABELS[key]}</span><span className="num">{formatSetting(key, base[key])} → {formatSetting(key, setup[key])}</span></li>
              ))}
            </ul>
          )}
        {differentData && <p className="caution"><Icon name="alert" />The data or split differs, so the losses are measured on different points.</p>}
        {changed.length > 1 && !differentData && <p className="caution"><Icon name="alert" />{changed.length} settings changed, so no single one explains the difference.</p>}
        {tuned && <p className="caution"><Icon name="alert" />Settings were changed mid-run. See the marks on the chart.</p>}
        <div className="row-actions">
          <Button disabled={!started || phase === 'training'} why={started ? 'Pause first' : 'Train at least one step first'} icon="pin" onClick={() => void actions.pinBaseline()}>Pin current</Button>
          <Button look="quiet" onClick={actions.clearBaseline}>Unpin</Button>
        </div>
      </div>
      <div className="compare-table">
        <table>
          <caption>At epoch {fixed(shared, 1)}, the last point both runs reached</caption>
          <thead><tr><td /><th scope="col">Baseline</th><th scope="col">Current</th><th scope="col">Difference</th></tr></thead>
          <tbody>{rows.map(([name, ...cells]) => <tr key={name}><th scope="row">{name}</th>{cells.map((c, i) => <td key={i}>{c}</td>)}</tr>)}</tbody>
        </table>
      </div>
      <Pair baseline={baseline} />
    </div>
  );
}

function Pair({ baseline }: { baseline: RunRecord }) {
  const frame = useStore((s) => (s.phase === 'training' ? null : s.frame));
  const data = useStore((s) => s.data);
  const base = useMemo(() => ({ net: recordNetwork(baseline), data: generate(baseline.checkpoint.state.setup) }), [baseline]);
  const current = useMemo(() => (frame ? { net: frameNetwork(frame), data } : null), [frame, data]);
  return (
    <div className="compare-pair">
      <figure><MiniSurface {...base} label={`Baseline boundary, ${runTitle(baseline.checkpoint.state.setup)}`} /><figcaption>Baseline</figcaption></figure>
      <figure>{current ? <MiniSurface {...current} label="Current boundary" /> : <p className="muted mini-wait">Pause to compare</p>}<figcaption>Current</figcaption></figure>
    </div>
  );
}

const MINI = 188;
function MiniSurface({ net, data, label }: { net: Network; data: Dataset; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const theme = useStore((s) => s.prefs.theme);
  useEffect(() => {
    const view: View = fitView(data);
    const res = 64;
    const surface: Surface = { domain: viewDomain(view), res, p: new Float32Array(res * res) };
    fillSurfaceRows(net, data.norm, surface, 0, res, createWorkspace(net, res), new Float64Array(res * 2));
    const node = canvas.current!;
    const ratio = window.devicePixelRatio || 1;
    const inner = MINI - MARGIN.left - MARGIN.right;
    node.width = inner * ratio;
    node.height = inner * ratio;
    const ctx = node.getContext('2d')!;
    ctx.setTransform(ratio, 0, 0, ratio, -MARGIN.left * ratio, -MARGIN.top * ratio);
    drawSurface(ctx, MINI, { view, surface, ghost: null, data, logits: null, layers: { train: false, validation: false }, point: null, batch: null }, tokens());
  }, [net, data, theme]);
  return <canvas ref={canvas} role="img" aria-label={label} style={{ width: MINI - MARGIN.left - MARGIN.right, height: MINI - MARGIN.left - MARGIN.right }} />;
}
