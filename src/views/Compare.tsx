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
import { PageHead } from './Run.tsx';
import { SavedRuns } from './SavedRuns.tsx';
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
  const cannot = started ? 'Pause first' : 'Train a little first';
  const head = <PageHead title="Compare">Keep one run, change one thing, and train again. Then see both results side by side.</PageHead>;
  if (!baseline) {
    return (
      <>
        {head}
        <section className="panel wide" aria-label="How to compare">
          <ol className="how">
            <li>Train the network, then press <strong>Keep this run</strong>.</li>
            <li>Open <strong>Change it</strong> and change one thing.</li>
            <li>Train again and come back here.</li>
          </ol>
          <div className="row-actions">
            <Button look="primary" icon="pin" disabled={!started || phase === 'training'} why={cannot} onClick={() => void actions.pinBaseline()}>Keep this run</Button>
            {!started && <Button icon="play" onClick={() => actions.go('train')}>Go and train first</Button>}
          </div>
        </section>
        <SavedRuns />
      </>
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
    ['Mistake score, practice dots', fixed(a.trainLoss), fixed(b.trainLoss), fixed(b.trainLoss - a.trainLoss)],
    ['Mistake score, test dots', fixed(a.valLoss), fixed(b.valLoss), fixed(b.valLoss - a.valLoss)],
    ['Practice dots right', percent(a.trainAcc, 1), percent(b.trainAcc, 1), `${fixed((b.trainAcc - a.trainAcc) * 100, 1)} points`],
    ['Test dots right', percent(a.valAcc, 1), percent(b.valAcc, 1), `${fixed((b.valAcc - a.valAcc) * 100, 1)} points`],
  ] : [];

  return (
    <>
      {head}
      <Pair baseline={baseline} />
      <div className="split even">
        <section className="panel" aria-labelledby="changed-title">
          <h3 id="changed-title">What is different</h3>
          {changed.length === 0
            ? <p>Nothing yet. With exactly the same settings, both runs learn exactly the same thing. Change one thing and train again.</p>
            : (
              <ul className="diff">
                {changed.map((key) => (
                  <li key={key}><span>{SETUP_LABELS[key]}</span><span className="num">{formatSetting(key, base[key])} → {formatSetting(key, setup[key])}</span></li>
                ))}
              </ul>
            )}
          {differentData && <p className="caution"><Icon name="alert" />The dots are different too, so the scores are not measured on the same dots.</p>}
          {changed.length > 1 && !differentData && <p className="caution"><Icon name="alert" />{changed.length} settings changed, so no single one explains the difference.</p>}
          {tuned && <p className="caution"><Icon name="alert" />Settings were changed in the middle of a run. The chart on the Train page marks where.</p>}
          <div className="row-actions">
            <Button icon="setup" onClick={() => actions.go('change')}>Change one thing</Button>
            <Button look="quiet" icon="pin" disabled={!started || phase === 'training'} why={cannot} onClick={() => void actions.pinBaseline()}>Keep the newest instead</Button>
            <Button look="quiet" onClick={actions.clearBaseline}>Stop comparing</Button>
          </div>
        </section>
        <section className="scroll-x" aria-label="Scores">
          <table className="compare-table">
            <caption>After round {fixed(shared, 1)}, the last moment both runs reached</caption>
            <thead><tr><td /><th scope="col">Kept run</th><th scope="col">Newest run</th><th scope="col">Change</th></tr></thead>
            <tbody>{rows.map(([name, ...cells]) => <tr key={name}><th scope="row">{name}</th>{cells.map((c, k) => <td key={k}>{c}</td>)}</tr>)}</tbody>
          </table>
        </section>
      </div>
      <SavedRuns />
    </>
  );
}

function Pair({ baseline }: { baseline: RunRecord }) {
  const frame = useStore((s) => (s.phase === 'training' ? null : s.frame));
  const data = useStore((s) => s.data);
  const setup = useStore((s) => s.setup);
  const base = useMemo(() => ({ net: recordNetwork(baseline), data: generate(baseline.checkpoint.state.setup) }), [baseline]);
  const current = useMemo(() => (frame ? { net: frameNetwork(frame), data } : null), [frame, data]);
  return (
    <div className="compare-pair">
      <figure><MiniSurface {...base} label={`The kept run’s map, ${runTitle(baseline.checkpoint.state.setup)}`} /><figcaption><strong>Kept run</strong><span>{runTitle(baseline.checkpoint.state.setup)}</span></figcaption></figure>
      <figure>{current ? <MiniSurface {...current} label="The newest run’s map" /> : <p className="muted mini-wait">Pause to see its map</p>}<figcaption><strong>Newest run</strong><span>{runTitle(setup)}</span></figcaption></figure>
    </div>
  );
}

const MINI = 440;
function MiniSurface({ net, data, label }: { net: Network; data: Dataset; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const theme = useStore((s) => s.prefs.theme);
  useEffect(() => {
    const view: View = fitView(data);
    const res = 101;
    const surface: Surface = { domain: viewDomain(view), res, p: new Float32Array(res * res) };
    fillSurfaceRows(net, data.norm, surface, 0, res, createWorkspace(net, res), new Float64Array(res * 2));
    const node = canvas.current!;
    const ratio = window.devicePixelRatio || 1;
    const inner = MINI - MARGIN.left - MARGIN.right;
    node.width = inner * ratio;
    node.height = inner * ratio;
    const ctx = node.getContext('2d')!;
    ctx.setTransform(ratio, 0, 0, ratio, -MARGIN.left * ratio, -MARGIN.top * ratio);
    drawSurface(ctx, MINI, { view, surface, ghost: null, data, logits: null, layers: { train: true, validation: false }, point: null, batch: null }, tokens());
  }, [net, data, theme]);
  return <canvas ref={canvas} role="img" aria-label={label} />;
}
