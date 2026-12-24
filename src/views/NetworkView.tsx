import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { causalPath, type WeightRef } from '../engine/trace.ts';
import { createWorkspace, forward } from '../engine/network.ts';
import { actions, frameNetwork, probability, useStore, type State } from '../state/store.ts';
import { viewDomain } from '../state/view.ts';
import { tokens } from '../theme/tokens.ts';
import { drawUnits, edgePath, layoutNetwork, type Layout, type NetworkScene } from './drawNetwork.ts';
import { fixed, percent, precise, whole } from './format.ts';
import { scaleLinear } from './scales.ts';
import { Button, Segmented, useMedia, useSize } from './ui.tsx';

/** Weights at or beyond this size draw at full width. The legend says so. */
const WIDTH_CLAMP = 3;
/** More lines than this turn the diagram into a solid block. */
const EDGE_LIMIT = 600;
const edgeWidth = scaleLinear([0, WIDTH_CLAMP], [0.5, 6]);

const layerName = (l: number, layers: number) => (l === layers - 1 ? 'Answer' : `Layer ${l + 1}`);
export const unitName = (l: number, j: number, layers: number) => (l === layers - 1 ? 'Last neuron' : `Layer ${l + 1}, neuron ${j + 1}`);
const sourceName = (l: number, i: number) => (l === 0 ? ['across', 'up'][i]! : `neuron ${i + 1}`);

/** Activations of the selected point, or training-set means when none is selected. */
/** The last unit's output is shown as the probability it stands for, not the raw score. */
const withProbability = (a: readonly Float64Array[], score: number) => [...a.slice(0, -1), Float64Array.of(probability(score))];

function activity(s: State): { input: readonly number[]; z: Float64Array[] | null; a: readonly Float64Array[] } {
  const { frame, data, point } = s;
  if (!frame) return { input: [0, 0], z: null, a: [] };
  if (point === null) {
    const { train } = data;
    return { input: [0, 0], z: null, a: [...frame.unitMean.slice(0, -1), Float64Array.of(train.reduce((sum, k) => sum + probability(frame.logits[k]!), 0) / train.length)] };
  }
  const net = frameNetwork(frame);
  const ws = createWorkspace(net, 1);
  const input = data.x.slice(point * 2, point * 2 + 2);
  forward(net, input, 1, ws);
  return { input: [...input], z: ws.z, a: withProbability(ws.a, (ws.z.at(-1)!)[0]!) };
}

/** `bare` leaves out the choice of views, where the picture only supports something else. */
export function NetworkView({ bare = false }: { bare?: boolean }) {
  const mode = useStore((s) => s.diagram);
  const table = !bare && mode === 'table';
  return (
    <section className="network card" aria-label="The network">
      {!bare && (
        <Segmented compact label="Network view" value={mode} onChange={(diagram) => actions.set({ diagram })}
          options={[{ value: 'diagram', label: 'Picture' }, { value: 'table', label: 'Numbers' }]} />
      )}
      {table ? <UnitTable /> : <Diagram />}
      {!table && <Legend />}
    </section>
  );
}

/** One pulse per step of Trace, under a quarter of a second for the whole journey. */
const PULSE_MS = 220;
/** Narrow columns only have room for the layer's number. */
const columnName = (c: number, layers: number, short: boolean) =>
  c === 0 ? (short ? 'In' : 'Goes in') : c === layers ? 'Answer' : short ? String(c) : layerName(c - 1, layers);

/** Which gaps between layers the signal crosses when Trace arrives at a step. */
function journeyOf(step: number, weight: WeightRef, layers: number): { gaps: number[]; backward: boolean } {
  const all = Array.from({ length: layers }, (_, l) => l);
  if (step === 1) return { gaps: all.slice(0, weight.l + 1), backward: false };
  if (step === 3) return { gaps: all.slice(weight.l + 1), backward: false };
  if (step === 5) return { gaps: all.slice(weight.l).reverse(), backward: true };
  return { gaps: [], backward: false };
}

function Diagram() {
  const [measure, { width, height }] = useSize<HTMLDivElement>();
  const hidden = useStore((s) => s.setup.hidden);
  const point = useStore((s) => s.point);
  const unit = useStore((s) => s.unit);
  const trace = useStore((s) => s.trace);
  const weight = useStore((s) => s.weight);
  const stage = useStore((s) => s.traceFrame);
  const still = useMedia('(prefers-reduced-motion: reduce)');
  const shape = hidden.join('-');
  const [hover, setHover] = useState<string | null>(null);
  const edges = useRef<SVGGElement>(null);
  const nodes = useRef<SVGGElement>(null);
  const pictures = useRef<HTMLCanvasElement>(null);
  const shown = useRef<WeightRef[]>([]);
  const pulse = useRef<NetworkScene['pulse']>(null);
  const repaint = useRef<() => void>(() => undefined);

  const layout = useMemo(() => layoutNetwork([2, ...(shape ? shape.split('-').map(Number) : []), 1], width, height), [shape, width, height]);
  const path = useMemo(() => (trace && weight ? causalPath(trace, weight) : null), [trace, weight]);

  // Pictures, widths and labels change every frame, so they are drawn without React.
  useEffect(() => {
    const edgeGroup = edges.current;
    const nodeGroup = nodes.current;
    const canvas = pictures.current;
    if (!edgeGroup || !nodeGroup || !canvas || width === 0) return;
    let queued = 0;
    let lines = true;
    const paint = () => {
      queued = 0;
      const s = useStore.getState();
      const { frame } = s;
      if (!frame || frame.weights.length !== layout.sizes.length - 1 || frame.setup.hidden.join('-') !== shape) return;
      if (lines) {
        paintEdges(edgeGroup, frame.weights, layout, shown.current, path);
        labelNodes(nodeGroup, s, layout);
        lines = false;
      }
      const ratio = window.devicePixelRatio || 1;
      const [w, h] = [Math.round(width * ratio), Math.round(height * ratio)];
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      const ctx = canvas.getContext('2d')!;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      drawUnits(ctx, width, height, layout, {
        units: s.units, covers: s.surface?.domain ?? viewDomain(s.view, 0.15), shows: viewDomain(s.view),
        mean: s.data.norm.mean, std: s.data.norm.std, activation: frame.setup.activation,
        point: s.point === null ? null : [s.data.raw[s.point * 2]!, s.data.raw[s.point * 2 + 1]!],
        path, selected: s.unit, off: (l, j) => isInactive(s, l, j), pulse: pulse.current,
      }, tokens());
    };
    const request = () => {
      if (!queued) queued = requestAnimationFrame(paint);
    };
    repaint.current = request;
    const theme = new MutationObserver(request);
    theme.observe(document.documentElement, { attributeFilter: ['data-theme'] });
    const unsubscribe = useStore.subscribe((now, was) => {
      if (now.frame !== was.frame || now.point !== was.point) lines = true;
      if (lines || now.units !== was.units || now.view !== was.view || now.unit !== was.unit) request();
    });
    request();
    return () => {
      cancelAnimationFrame(queued);
      theme.disconnect();
      unsubscribe();
    };
  }, [layout, path, shape, width, height]);
  const ready = width > 0;

  // The signal runs forward to the prediction, then the error runs back.
  useEffect(() => {
    if (!trace || !weight || still || !ready) return;
    const { gaps, backward } = journeyOf(stage, weight, trace.net.weights.length);
    if (gaps.length === 0) return;
    let queued = 0;
    let started: number | null = null;
    const tick = (now: number) => {
      started ??= now;
      const at = ((now - started) / PULSE_MS) * gaps.length;
      const gap = gaps[Math.floor(at)];
      pulse.current = gap === undefined ? null : { l: gap, t: at % 1, backward };
      repaint.current();
      if (gap !== undefined) queued = requestAnimationFrame(tick);
    };
    queued = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(queued);
      pulse.current = null;
      repaint.current();
    };
  }, [stage, trace, weight, still, ready]);

  const layers = layout.sizes.length - 1;
  const count = Math.min(layout.total, EDGE_LIMIT);
  const describe = (ref: WeightRef) => {
    const w = useStore.getState().frame?.weights[ref.l]?.[ref.j * layout.sizes[ref.l]! + ref.i];
    return w === undefined ? null : `${sourceName(ref.l, ref.i)} → ${unitName(ref.l, ref.j, layers).toLowerCase()}: strength ${precise(w, 6)}`;
  };
  const edgeAt = (target: EventTarget) => {
    const index = (target as Element).getAttribute('data-edge');
    return index === null ? undefined : shown.current[Number(index)];
  };

  const order = layout.sizes.slice(1).flatMap((n, l) => Array.from({ length: n }, (_, j) => ({ l, j })));
  const current = unit ?? { l: layers - 1, j: 0 };
  const onKey = (e: KeyboardEvent, l: number, j: number) => {
    const steps: Record<string, [number, number]> = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
    const step = steps[e.key];
    if (!step) return;
    e.preventDefault();
    const nl = Math.min(layers - 1, Math.max(0, l + step[0]));
    const nj = Math.min(layout.sizes[nl + 1]! - 1, Math.max(0, j + step[1]));
    actions.selectUnit({ l: nl, j: nj });
    nodes.current?.querySelector<SVGGElement>(`[data-node="${nl}-${nj}"]`)?.focus();
  };
  const { tile } = layout;
  const hit = Math.max(24, tile + 6);

  return (
    <div className={`diagram ${trace ? 'tracing' : ''}`} data-stage={trace ? stage : undefined} ref={measure}>
      {width > 0 && (
        <>
          <svg width={width} height={height} role="group" aria-label="Network diagram. Arrow keys move between neurons.">
            {layout.sizes.map((_, c) => (
              <text key={c} x={layout.x(c)} y={15} className="layer-label" textAnchor="middle">{columnName(c, layers, layout.x(1) - layout.x(0) < 62)}</text>
            ))}
            <g ref={edges} aria-hidden="true" onPointerLeave={() => setHover(null)}
              onPointerOver={(e) => { const ref = edgeAt(e.target); setHover(ref ? describe(ref) : null); }}
              onClick={(e) => {
                const ref = edgeAt(e.target);
                if (!ref) return;
                actions.selectWeight(ref);
                actions.selectUnit({ l: ref.l, j: ref.j });
              }}>
              {Array.from({ length: count }, (_, e) => (
                <g key={e}><path className="edge" /><path className="edge-hit" data-edge={e} /></g>
              ))}
            </g>
            <g ref={nodes}>
              {[0, 1].map((i) => (
                <text key={`x${i}`} className="input-label" x={layout.x(0) - tile / 2 - 8} y={layout.y(0, i)} dy="0.35em" textAnchor="end">{sourceName(0, i)}</text>
              ))}
              {order.map(({ l, j }) => (
                <g key={`${l}-${j}`} data-node={`${l}-${j}`} role="button" tabIndex={current.l === l && current.j === j ? 0 : -1}
                  aria-label={unitName(l, j, layers)} aria-pressed={unit?.l === l && unit.j === j} className="node"
                  transform={`translate(${layout.x(l + 1)} ${layout.y(l + 1, j)})`}
                  onPointerEnter={(e) => { if (e.pointerType === 'mouse') actions.setPeek({ l, j }); }}
                  onPointerLeave={() => actions.setPeek(null)}
                  onClick={() => actions.selectUnit(unit?.l === l && unit.j === j ? null : { l, j })}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape' && unit) {
                      e.preventDefault();
                      actions.selectUnit(null);
                    } else if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      e.stopPropagation();
                      actions.selectUnit({ l, j });
                    } else {
                      onKey(e, l, j);
                    }
                  }}>
                  <rect className="node-hit" x={-hit / 2} y={-Math.min(hit, Math.max(tile, 11)) / 2 - 3} width={hit} height={Math.min(hit, Math.max(tile, 11)) + 6} rx={12} />
                </g>
              ))}
            </g>
          </svg>
          <canvas ref={pictures} className="unit-pictures" style={{ width, height }} aria-hidden="true" />
        </>
      )}
      <p className="hover-readout" aria-hidden="true" hidden={hover === null}>{hover}</p>
      <span className="sr-only">{point === null ? '' : `Dot ${point} is marked on every neuron.`}</span>
    </div>
  );
}

function paintEdges(group: SVGGElement, weights: readonly Float64Array[], layout: Layout, shown: WeightRef[], path: readonly number[] | null): void {
  let list: { ref: WeightRef; w: number }[] = [];
  weights.forEach((W, l) => W.forEach((w, k) => {
    const nIn = layout.sizes[l]!;
    list.push({ ref: { l, j: Math.floor(k / nIn), i: k % nIn }, w });
  }));
  const onPath = ({ l, j, i }: WeightRef) => path !== null && path[l] === i && path[l + 1] === j;
  if (list.length > EDGE_LIMIT) {
    list.sort((a, b) => Number(onPath(b.ref)) - Number(onPath(a.ref)) || Math.abs(b.w) - Math.abs(a.w));
    list = list.slice(0, EDGE_LIMIT);
  }
  shown.length = 0;
  list.forEach(({ ref, w }, e) => {
    shown.push(ref);
    const [line, hit] = group.children[e]!.children as unknown as [SVGPathElement, SVGPathElement];
    const d = edgePath(layout, ref.l, ref.i, ref.j);
    line.setAttribute('d', d);
    hit.setAttribute('d', d);
    line.setAttribute('class', `edge ${w >= 0 ? 'positive' : 'negative'} ${onPath(ref) ? 'on-path' : ''}`);
    line.setAttribute('stroke-width', edgeWidth(Math.min(WIDTH_CLAMP, Math.abs(w))).toFixed(2));
  });
}

function labelNodes(group: SVGGElement, s: State, layout: Layout): void {
  if (s.phase === 'training') return;
  const { a } = activity(s);
  const layers = layout.sizes.length - 1;
  a.forEach((values, l) => values.forEach((v, j) => {
    group.querySelector(`[data-node="${l}-${j}"]`)?.setAttribute('aria-label',
      `${unitName(l, j, layers)}, ${s.point === null ? 'passes on, on average,' : 'passes on'} ${fixed(v)}${isInactive(s, l, j) ? ', off for every practice dot' : ''}`);
  }));
}

/** A ReLU unit whose input is never positive on the training set. */
export function isInactive({ frame }: Pick<State, 'frame'>, l: number, j: number): boolean {
  return frame !== null && frame.setup.activation === 'relu' && l < frame.weights.length - 1 && frame.unitActive[l]![j]! === 0;
}

function Legend() {
  const total = useStore((s) => s.setup.hidden.reduce((sum, n, l) => sum + n * (l ? s.setup.hidden[l - 1]! : 2), 0) + (s.setup.hidden.at(-1) ?? 2));
  return (
    <ul className="legend" aria-label="What the lines and colors mean">
      <li><svg width="30" height="8" aria-hidden="true"><line x1="1" x2="29" y1="4" y2="4" className="edge positive" strokeWidth="3" /></svg>Orange line: passes the number on</li>
      <li><svg width="30" height="8" aria-hidden="true"><line x1="1" x2="29" y1="4" y2="4" className="edge negative" strokeWidth="3" /></svg>Dashed blue line: flips its sign</li>
      <li>Thicker line: matters more</li>
      <li><i className="ramp" aria-hidden="true" />Low to high answer</li>
      {total > EDGE_LIMIT && <li>Showing the {EDGE_LIMIT} strongest of {whole(total)} lines</li>}
    </ul>
  );
}

/** The chosen neuron: its numbers, and the lines that feed it. */
export function Inspector() {
  const unit = useStore((s) => s.unit);
  const frame = useStore((s) => s.frame);
  const point = useStore((s) => s.point);
  const weight = useStore((s) => s.weight);
  const data = useStore((s) => s.data);
  const phase = useStore((s) => s.phase);
  if (!unit || !frame || !frame.weights[unit.l] || unit.j >= frame.biases[unit.l]!.length) return null;
  const { l, j } = unit;
  const layers = frame.weights.length;
  const nIn = frame.weights[l]!.length / frame.biases[l]!.length;
  const from = weight?.l === l && weight.j === j ? weight.i : 0;
  const { z, a } = activity({ ...useStore.getState(), frame, point, data });
  const relu = frame.setup.activation === 'relu' && l < layers - 1;
  return (
    <div className="inspector" data-testid="inspector">
      <h3>{unitName(l, j, layers)}</h3>
      <p>{l === layers - 1 ? 'This one gives the final answer. It mixes everything the neurons before it say.' : 'Blue is where its answer is low, orange is where it is high. The next column mixes these answers.'}</p>
      <dl className="ledger">
        <div><dt>Its own nudge (bias)</dt><dd>{precise(frame.biases[l]![j]!)}</dd></div>
        {z && <div><dt>Total for dot {point}</dt><dd>{precise(z[l]![j]!)}</dd></div>}
        <div><dt>{z ? `Passes on for dot ${point}` : 'Passes on, on average'}</dt><dd>{precise(a[l]![j]!)}</dd></div>
        {relu && <div className={isInactive({ frame }, l, j) ? 'verdict wrong' : ''}><dt>Switched on for</dt><dd>{percent(frame.unitActive[l]![j]!)} of practice dots</dd></div>}
      </dl>
      <div className="incoming">
        <label htmlFor="incoming">Line coming from</label>
        <select id="incoming" value={from} onChange={(e) => actions.selectWeight({ l, j, i: Number(e.target.value) })}>
          {Array.from({ length: nIn }, (_, i) => <option key={i} value={i}>{sourceName(l, i)}</option>)}
        </select>
        <span>strength <strong className="num" data-testid="incoming-weight">{precise(frame.weights[l]![j * nIn + from]!, 6)}</strong></span>
      </div>
      <div className="row-actions">
        <Button icon="route" disabled={phase === 'halted' || phase === 'crashed'} why="Go back to a working state first" onClick={() => {
          actions.selectWeight({ l, j, i: from });
          actions.follow();
        }}>Follow this line</Button>
        <Button look="quiet" onClick={() => actions.selectUnit(null)}>Show the whole network</Button>
      </div>
    </div>
  );
}

/** The diagram as rows, with the same selection behavior. */
function UnitTable() {
  const frame = useStore((s) => s.frame);
  const unit = useStore((s) => s.unit);
  const point = useStore((s) => s.point);
  const data = useStore((s) => s.data);
  if (!frame) return <p className="muted">Waiting for the engine…</p>;
  const { z, a } = activity({ ...useStore.getState(), frame, point, data });
  const layers = frame.weights.length;
  return (
    <div className="table-scroll" tabIndex={0} role="region" aria-label="Neurons">
      <table>
        <thead>
          <tr><th scope="col">Neuron</th><th scope="col">Nudge (bias)</th>{z && <th scope="col">Total</th>}<th scope="col">{z ? 'Passes on' : 'Passes on, average'}</th><th scope="col">Total above 0</th></tr>
        </thead>
        <tbody>
          {a.flatMap((values, l) => Array.from(values, (v, j) => {
            const chosen = unit?.l === l && unit.j === j;
            return (
              <tr key={`${l}-${j}`} className={chosen ? 'chosen' : ''}>
                <th scope="row"><button type="button" className="link" aria-pressed={chosen} onClick={() => actions.selectUnit(chosen ? null : { l, j })}>{unitName(l, j, layers)}</button></th>
                <td>{precise(frame.biases[l]![j]!)}</td>
                {z && <td>{precise(z[l]![j]!)}</td>}
                <td>{precise(v)}</td>
                <td>{percent(frame.unitActive[l]![j]!)}</td>
              </tr>
            );
          }))}
        </tbody>
      </table>
    </div>
  );
}
