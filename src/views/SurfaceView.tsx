import { lazy, Suspense, useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { forward, createWorkspace } from '../engine/network.ts';
import { unitSurface, type Surface } from '../engine/surface.ts';
import {
  actions, filteredPoints, frameNetwork, isWrong, probability, useStore, type State,
} from '../state/store.ts';
import { fitView, panBy, toData, toPixel, zoomAt } from '../state/view.ts';
import { tokens } from '../theme/tokens.ts';
import { drawSurface, MARGIN } from './drawSurface.ts';
import { fixed, percent, whole } from './format.ts';
import { Button, Check, Segmented, useSize } from './ui.tsx';
import { unitName } from './NetworkView.tsx';

const TerrainView = lazy(() => import('./TerrainView.tsx'));
const PEEK_RES = 61;

/** The unit whose response is on show: the one pointed at, else the selected one unless Trace needs the map. */
const shownUnit = (s: State) => {
  const unit = s.peek ?? (s.trace ? null : s.unit);
  return unit && s.frame && unit.j < (s.frame.biases[unit.l]?.length ?? 0) ? unit : null;
};

let peeked: { key: readonly unknown[]; surface: Surface } | null = null;
/** The network's prediction, or one unit's response computed from the same weights. */
export function shownSurface(s: State): Surface | null {
  const unit = shownUnit(s);
  if (!unit || !s.surface) return s.surface;
  const key = [s.frame, s.surface.domain, unit.l, unit.j];
  if (peeked && key.every((k, i) => k === peeked!.key[i])) return peeked.surface;
  const net = frameNetwork(s.frame!);
  peeked = { key, surface: unitSurface(net, s.data.norm, s.surface.domain, unit.l, unit.j, createWorkspace(net, PEEK_RES), PEEK_RES) };
  return peeked.surface;
}

const PICK_RADIUS = { mouse: 14, touch: 24 };

/** Nearest visible point to a plot position, or null when nothing is close. */
function pick(s: State, size: number, px: number, py: number, radius: number): number | null {
  let best: number | null = null;
  let reach = radius;
  const scan = (rows: Uint32Array) => {
    for (const k of rows) {
      const [x, y] = toPixel(s.view, size, s.data.raw[k * 2]!, s.data.raw[k * 2 + 1]!);
      const d = Math.hypot(x - px, y - py);
      if (d < reach) {
        reach = d;
        best = k;
      }
    }
  };
  if (s.layers.train) scan(s.data.train);
  if (s.layers.validation) scan(s.data.val);
  return best;
}

export function SurfaceView() {
  const [measure, box] = useSize<HTMLDivElement>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [hover, setHover] = useState<[number, number] | null>(null);
  const layers = useStore((s) => s.layers);
  const zoomed = useStore((s) => Math.abs(s.view.half - fitView(s.data).half) > 1e-9 || s.view.cx !== fitView(s.data).cx);
  const phase = useStore((s) => s.phase);
  const relief = useStore((s) => s.relief);
  const peeking = useStore((s) => shownUnit(s) !== null);

  const side = Math.floor(Math.min(box.width, box.height > 80 ? box.height - MARGIN.bottom - MARGIN.top + MARGIN.left + MARGIN.right : box.width));
  const size = side - MARGIN.left - MARGIN.right;
  const height = MARGIN.top + size + MARGIN.bottom;

  // The canvas listens to the store directly: a frame never re-renders React here.
  useEffect(() => {
    const node = canvas.current;
    if (!node || size <= 0) return;
    let queued = 0;
    const paint = () => {
      queued = 0;
      const ratio = window.devicePixelRatio || 1;
      const [w, h] = [Math.round(side * ratio), Math.round(height * ratio)];
      if (node.width !== w || node.height !== h) {
        node.width = w;
        node.height = h;
      }
      const s = useStore.getState();
      const ctx = node.getContext('2d')!;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      drawSurface(ctx, side, {
        view: s.view, surface: shownSurface(s), ghost: shownUnit(s) ? null : s.ghost, data: s.data, layers: s.layers, point: s.point,
        // Before any training nearly every mark would be an error, which says nothing.
        logits: s.frame && s.frame.step > 0 ? s.frame.logits : null,
        batch: s.trace ? new Set(s.trace.batch.indices) : null,
      }, tokens());
    };
    const request = () => {
      if (!queued) queued = requestAnimationFrame(paint);
    };
    const theme = new MutationObserver(request);
    theme.observe(document.documentElement, { attributeFilter: ['data-theme'] });
    const unsubscribe = useStore.subscribe((now, was) => {
      if (now.view !== was.view || now.surface !== was.surface || now.ghost !== was.ghost || now.data !== was.data
        || now.layers !== was.layers || now.point !== was.point || now.frame !== was.frame || now.trace !== was.trace
        || now.peek !== was.peek || now.unit !== was.unit) request();
    });
    window.addEventListener('resize', request); // also fires when the pixel ratio changes
    void document.fonts.ready.then(request);
    request();
    return () => {
      cancelAnimationFrame(queued);
      theme.disconnect();
      unsubscribe();
      window.removeEventListener('resize', request);
    };
  }, [side, size, height, relief]);

  /** Pointer position inside the square plot. Uses the live rectangle, so scroll and zoom are handled. */
  const local = useCallback((e: { clientX: number; clientY: number }): [number, number] => {
    const rect = canvas.current!.getBoundingClientRect();
    const scale = side / rect.width;
    return [(e.clientX - rect.left) * scale - MARGIN.left, (e.clientY - rect.top) * scale - MARGIN.top];
  }, [side]);

  const drag = useRef<{ x: number; y: number; moved: boolean; view: State['view']; id: number } | null>(null);
  const onDown = (e: PointerEvent) => {
    if (e.button !== 0 || drag.current) return;
    drag.current = { x: e.clientX, y: e.clientY, moved: false, view: useStore.getState().view, id: e.pointerId };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMove = (e: PointerEvent) => {
    const d = drag.current;
    if (d && d.id === e.pointerId) {
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      if (d.moved || Math.hypot(dx, dy) > 5) {
        d.moved = true;
        actions.setView(panBy(d.view, -dx / size, dy / size));
      }
      return;
    }
    if (e.pointerType === 'touch') return;
    const [px, py] = local(e);
    setHover(px >= 0 && py >= 0 && px <= size && py <= size ? toData(useStore.getState().view, size, px, py) : null);
  };
  const onUp = (e: PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.moved || d.id !== e.pointerId) return;
    const [px, py] = local(e);
    actions.selectPoint(pick(useStore.getState(), size, px, py, e.pointerType === 'touch' ? PICK_RADIUS.touch : PICK_RADIUS.mouse));
  };

  // Plain wheel keeps scrolling the page; pinch or Ctrl/⌘ + wheel zooms.
  useEffect(() => {
    const node = canvas.current;
    if (!node) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const { view } = useStore.getState();
      const [x, y] = toData(view, size, ...local(e));
      actions.setView(zoomAt(view, Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.006), x, y));
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => node.removeEventListener('wheel', onWheel);
  }, [size, local, relief]);

  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const { view } = useStore.getState();
    const moves: Record<string, () => void> = {
      ArrowLeft: () => actions.setView(panBy(view, -0.1, 0)),
      ArrowRight: () => actions.setView(panBy(view, 0.1, 0)),
      ArrowUp: () => actions.setView(panBy(view, 0, 0.1)),
      ArrowDown: () => actions.setView(panBy(view, 0, -0.1)),
      '+': () => actions.setView(zoomAt(view, 0.8)),
      '=': () => actions.setView(zoomAt(view, 0.8)),
      '-': () => actions.setView(zoomAt(view, 1.25)),
      '0': actions.fit,
      Escape: () => actions.selectPoint(null),
    };
    const move = moves[e.key];
    if (!move) return;
    e.preventDefault();
    move();
  };

  const zoom = (factor: number) => actions.setView(zoomAt(useStore.getState().view, factor));
  return (
    <section className="surface" aria-labelledby="surface-title">
      <header className="scene-head">
        <h2 id="surface-title">Decision surface</h2>
        <SurfaceStatus />
        <Segmented compact label="Surface shape" value={relief ? '3d' : 'flat'} onChange={(v) => actions.setRelief(v === '3d')}
          options={[{ value: 'flat', label: 'Flat' }, { value: '3d', label: '3D' }]} />
      </header>
      <div className={`plot-box ${peeking ? 'peeking' : ''}`} ref={measure}>
        {size > 0 && !relief && (
          <canvas ref={canvas} data-testid="surface" className={zoomed ? 'zoomed' : ''} style={{ width: side, height }} tabIndex={0} role="application"
            aria-label="Decision surface. Arrow keys pan, plus and minus zoom, 0 fits all points, Escape clears the selection."
            aria-describedby="surface-summary" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp}
            onPointerCancel={() => (drag.current = null)} onPointerLeave={() => setHover(null)} onKeyDown={onKey} />
        )}
        {size > 0 && relief && (
          <Suspense fallback={null}>
            <TerrainView width={Math.floor(box.width)} height={height}
              flat={{ cx: (Math.floor(box.width) - side) / 2 + MARGIN.left + size / 2, cy: MARGIN.top + size / 2, half: size / 2 }} />
          </Suspense>
        )}
        {phase === 'starting' && <p className="plot-note">Starting the training engine…</p>}
        {hover && !relief && <HoverReadout at={hover} />}
      </div>
      <div className="tools" role="group" aria-label="Decision surface view">
        <Check checked={layers.train} onChange={() => actions.toggleLayer('train')}>
          <svg className="key" viewBox="0 0 24 12" width="24" height="12" aria-hidden="true"><circle cx="6" cy="6" r="4" className="c0" /><path d="M18 1.5l4.5 8h-9z" className="c1" /></svg>Training
        </Check>
        <Check checked={layers.validation} onChange={() => actions.toggleLayer('validation')}>
          <svg className="key open" viewBox="0 0 24 12" width="24" height="12" aria-hidden="true"><circle cx="6" cy="6" r="4" className="c0" /><path d="M18 1.5l4.5 8h-9z" className="c1" /></svg>Validation
        </Check>
        <span className="zoom">
          <Button look="quiet" icon="minus" aria-label="Zoom out" title="Zoom out" onClick={() => zoom(1.25)} />
          <Button look="quiet" icon="plus" aria-label="Zoom in" title="Zoom in" onClick={() => zoom(0.8)} />
          <Button look="quiet" icon="fit" aria-label="Fit all points" title="Fit all points" onClick={actions.fit} />
        </span>
      </div>
      <SurfaceSummary />
    </section>
  );
}

/** What the picture means right now, in one plain sentence. */
function SurfaceStatus() {
  const text = useStore((s) => {
    const unit = shownUnit(s);
    if (unit) return `Showing only ${unitName(unit.l, unit.j, s.frame!.weights.length).toLowerCase()}`;
    if (!s.frame) return '';
    if (s.frame.step === 0) return 'The color is its guess at every spot';
    const { logits } = s.frame;
    let right = 0;
    for (let k = 0; k < s.data.n; k++) if (!isWrong(logits, s.data, k)) right++;
    return `${whole(right)} of ${whole(s.data.n)} correct`;
  });
  return <p className="scene-status" data-testid="surface-status">{text}</p>;
}

function HoverReadout({ at: [x, y] }: { at: [number, number] }) {
  const p = useStore((s) => {
    if (!s.frame) return null;
    const { mean, std } = s.data.norm;
    const net = frameNetwork(s.frame);
    const input = Float64Array.of((x - mean[0]) / std[0], (y - mean[1]) / std[1]);
    return probability(forward(net, input, 1, createWorkspace(net, 1))[0]!);
  });
  return (
    <p className="hover-readout" aria-hidden="true">
      x₁ {fixed(x, 2)} &nbsp;x₂ {fixed(y, 2)}{p !== null && <> &nbsp;P(triangle) {fixed(p, 3)}</>}
    </p>
  );
}

/** What the picture says, in words. Updated only while the model is still. */
function SurfaceSummary() {
  const phase = useStore((s) => s.phase);
  const text = useStore((s) => {
    if (!s.frame || s.phase === 'training') return null;
    const logits = s.frame.logits;
    const wrong = (rows: Uint32Array) => rows.reduce((c, k) => c + (isWrong(logits, s.data, k) ? 1 : 0), 0);
    const { metrics } = s.frame;
    return `${s.data.train.length} training points, ${wrong(s.data.train)} misclassified (${percent(metrics.trainAcc)} correct). `
      + `${s.data.val.length} validation points, ${wrong(s.data.val)} misclassified (${percent(metrics.valAcc)} correct). `
      + 'Circles are class 0 and triangles are class 1. The heavy line is where both classes are equally likely.';
  });
  return <p id="surface-summary" className="sr-only">{text ?? (phase === 'training' ? 'The surface is changing while the network trains.' : 'No model yet.')}</p>;
}

const FILTERS = [
  { value: 'all', label: 'All points' }, { value: 'wrong', label: 'Misclassified' },
  { value: 'train', label: 'Training' }, { value: 'validation', label: 'Validation' },
] as const;

export function PointFilterSelect({ id }: { id: string }) {
  const filter = useStore((s) => s.filter);
  return (
    <select id={id} aria-label="Which points to step through" value={filter} onChange={(e) => actions.setFilter(e.target.value as State['filter'])}>
      {FILTERS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
    </select>
  );
}

/** Text route to every point, with the same effect as clicking the plot. */
export function PointBar() {
  const point = useStore((s) => s.point);
  const count = useStore((s) => (s.phase === 'training' && s.filter === 'wrong' ? null : filteredPoints(s).length));
  const tracing = useStore((s) => s.trace !== null);
  const phase = useStore((s) => s.phase);
  const stopped = phase === 'halted' || phase === 'crashed' || phase === 'starting';
  return (
    <section className="point-bar" aria-labelledby="point-title">
      <h2 id="point-title" className="sr-only">Selected point</h2>
      <div className="point-pick">
        <PointFilterSelect id="point-filter" />
        <Button icon="previous" aria-label="Previous point" disabled={count === 0} why="No points match" onClick={() => actions.cyclePoint(-1)} />
        <Button icon="next" aria-label="Next point" disabled={count === 0} why="No points match" onClick={() => actions.cyclePoint(1)} />
        <span className="muted" data-testid="point-count">{count === null ? 'changing…' : count === 0 ? 'none match' : `${whole(count)} ${count === 1 ? 'match' : 'matches'}`}</span>
        <Button look="quiet" onClick={() => actions.set({ dialog: 'points' })}>List</Button>
        <Button look={point !== null && !tracing ? 'primary' : 'plain'} className="trace-button" disabled={stopped} why="Restore a valid state first"
          onClick={tracing ? actions.closeTrace : actions.openTrace}>{tracing ? 'Close trace' : 'Trace'}</Button>
      </div>
      {point === null
        ? <p className="point-line muted">Select a point on the surface, then trace how the network judged it.</p>
        : <PointLine k={point} />}
    </section>
  );
}

function PointLine({ k }: { k: number }) {
  const data = useStore((s) => s.data);
  const logit = useStore((s) => (s.frame ? s.frame.logits[k]! : 0));
  const label = data.y[k]!;
  const wrong = (logit >= 0 ? 1 : 0) !== label;
  const held = data.val.includes(k);
  return (
    <p className="point-line" data-testid="point-line">
      <svg className="key" viewBox="0 0 12 12" width="13" height="13" aria-hidden="true">
        {label === 0 ? <circle cx="6" cy="6" r="4.5" className="c0" /> : <path d="M6 .8l5.5 9.7h-11z" className="c1" />}
      </svg>
      <strong>Point {k}</strong>
      <span>{label === 0 ? 'circle' : 'triangle'}, {held ? 'validation' : 'training'}</span>
      <span>P(triangle) <span className="num">{fixed(probability(logit), 3)}</span></span>
      <span className={wrong ? 'verdict wrong' : 'verdict'}>{wrong ? 'Misclassified' : 'Correct'}</span>
    </p>
  );
}
