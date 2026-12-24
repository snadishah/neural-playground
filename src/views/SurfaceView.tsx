import { lazy, Suspense, useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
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
  const unit = s.peek ?? (s.tab === 'inside' ? s.unit : null);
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

/** `tools` adds the extra ways to look; `legend` explains the colors and shapes; `axes` shows the numbers along the edges. */
export function SurfaceView({ title = 'The map', tools = false, legend = false, axes = false, children }: { title?: string; tools?: boolean; legend?: boolean; axes?: boolean; children?: ReactNode }) {
  const [more, setMore] = useState(false);
  const [measure, box] = useSize<HTMLDivElement>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [hover, setHover] = useState<[number, number] | null>(null);
  const layers = useStore((s) => s.layers);
  const zoomed = useStore((s) => Math.abs(s.view.half - fitView(s.data).half) > 1e-9 || s.view.cx !== fitView(s.data).cx);
  const phase = useStore((s) => s.phase);
  const relief = useStore((s) => s.relief);
  const peeking = useStore((s) => shownUnit(s) !== null);

  // Without axes the canvas hangs over the edges of its box, so the map itself fills it.
  const side = Math.floor(box.width) + (axes ? 0 : MARGIN.left + MARGIN.right);
  const size = side - MARGIN.left - MARGIN.right;
  const height = MARGIN.top + size + MARGIN.bottom;
  const shift = axes ? { left: MARGIN.left, top: MARGIN.top } : { left: 0, top: 0 };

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
        batch: s.trace && s.tab === 'why' ? new Set(s.trace.batch.indices) : null,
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
        || now.peek !== was.peek || now.unit !== was.unit || now.tab !== was.tab) request();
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
    <section className="surface" aria-label={title}>
      <SurfaceStatus />
      <div className={`plot-box ${peeking ? 'peeking' : ''}`} ref={measure} style={{ height: size > 0 ? size + (axes ? MARGIN.top + MARGIN.bottom : 0) : undefined }}>
        {size > 0 && !relief && (
          <canvas ref={canvas} data-testid="surface" className={zoomed ? 'zoomed' : ''} style={{ width: side, height, marginLeft: shift.left - MARGIN.left, marginTop: shift.top - MARGIN.top }} tabIndex={0} role="application"
            aria-label="The map. Arrow keys move it, plus and minus zoom, 0 fits all dots, Escape clears the chosen dot."
            aria-describedby="surface-summary" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp}
            onPointerCancel={() => (drag.current = null)} onPointerLeave={() => setHover(null)} onKeyDown={onKey} />
        )}
        {size > 0 && relief && (
          <Suspense fallback={null}>
            <TerrainView width={Math.floor(box.width)} height={size + (axes ? MARGIN.top + MARGIN.bottom : 0)}
              flat={{ cx: shift.left + size / 2, cy: shift.top + size / 2, half: size / 2 }} />
          </Suspense>
        )}
        {phase === 'starting' && <p className="plot-note">Starting the training engine…</p>}
        {hover && !relief && <HoverReadout at={hover} />}
      </div>
      {children}
      {legend && <MapLegend />}
      {tools && (
        <div className="more">
          <Button look="quiet" icon="down" className="more-button" aria-expanded={more} aria-controls="more-ways" onClick={() => setMore(!more)}>More ways to look</Button>
          {more && (
            <div className="tools" id="more-ways" role="group" aria-label="More ways to look">
              <div className="tool"><Segmented compact label="Map shape" value={relief ? '3d' : 'flat'} onChange={(v) => actions.setRelief(v === '3d')}
                options={[{ value: 'flat', label: 'Flat' }, { value: '3d', label: '3D' }]} /><p>3D turns the map into hills. The higher the ground, the surer it is of a triangle.</p></div>
              <div className="tool"><span className="zoom">
                <Button icon="minus" aria-label="Zoom out" title="Zoom out" onClick={() => zoom(1.25)} />
                <Button icon="plus" aria-label="Zoom in" title="Zoom in" onClick={() => zoom(0.8)} />
                <Button icon="fit" aria-label="Fit all dots" title="Fit all dots" onClick={actions.fit} />
              </span><p>Zoom out, zoom in, or fit every dot again. You can also drag the map.</p></div>
              <div className="tool"><span className="tool-checks">
                <Check checked={layers.train} onChange={() => actions.toggleLayer('train')}>Practice dots</Check>
                <Check checked={layers.validation} onChange={() => actions.toggleLayer('validation')}>Test dots</Check>
              </span><p>Hide some dots to see the colors behind them.</p></div>
            </div>
          )}
        </div>
      )}
      <SurfaceSummary />
    </section>
  );
}

function MapLegend() {
  return (
    <ul className="legend" aria-label="What the map shows">
      <li><svg className="key" viewBox="0 0 28 14" width="28" height="14" aria-hidden="true"><circle cx="7" cy="7" r="5" className="c0" /><path d="M21 1.5l5.6 10H15.4z" className="c1" /></svg>Practice dots</li>
      <li><svg className="key open" viewBox="0 0 28 14" width="28" height="14" aria-hidden="true"><circle cx="7" cy="7" r="5" className="c0" /><path d="M21 1.5l5.6 10H15.4z" className="c1" /></svg>Test dots, kept secret</li>
      <li><i className="swatch blue" aria-hidden="true" />It guesses circle</li>
      <li><i className="swatch orange" aria-hidden="true" />It guesses triangle</li>
    </ul>
  );
}

/** What the picture means right now, in one plain sentence. */
function SurfaceStatus() {
  const text = useStore((s) => {
    const unit = shownUnit(s);
    if (unit) return `What ${unitName(unit.l, unit.j, s.frame!.weights.length).toLowerCase()} says about every place`;
    if (!s.frame) return '';
    if (s.frame.step === 0) return 'Its guess for every place, before any practice';
    const { logits } = s.frame;
    let right = 0;
    for (let k = 0; k < s.data.n; k++) if (!isWrong(logits, s.data, k)) right++;
    return `${whole(right)} of ${whole(s.data.n)} dots right`;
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
      {p === null ? `${fixed(x, 2)} across, ${fixed(y, 2)} up` : `${percent(Math.max(p, 1 - p))} sure: ${p >= 0.5 ? 'triangle' : 'circle'}`}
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
    return `${s.data.train.length} practice dots, ${wrong(s.data.train)} judged wrong (${percent(metrics.trainAcc)} right). `
      + `${s.data.val.length} test dots, ${wrong(s.data.val)} judged wrong (${percent(metrics.valAcc)} right). `
      + 'Blue areas are guessed as circle and orange areas as triangle. The heavy line is the border between them.';
  });
  return <p id="surface-summary" className="sr-only">{text ?? (phase === 'training' ? 'The map is changing while the network trains.' : 'Not ready yet.')}</p>;
}

const FILTERS = [
  { value: 'all', label: 'All dots' }, { value: 'wrong', label: 'Only the ones it gets wrong' },
  { value: 'train', label: 'Practice dots' }, { value: 'validation', label: 'Test dots' },
] as const;

export function PointFilterSelect({ id }: { id: string }) {
  const filter = useStore((s) => s.filter);
  return (
    <select id={id} aria-label="Which dots to step through" value={filter} onChange={(e) => actions.setFilter(e.target.value as State['filter'])}>
      {FILTERS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
    </select>
  );
}

/** Buttons for reaching any dot without aiming at the map. */
export function PointPicker() {
  const count = useStore((s) => (s.phase === 'training' && s.filter === 'wrong' ? null : filteredPoints(s).length));
  return (
    <div className="point-pick">
      <PointFilterSelect id="point-filter" />
      <div className="row-actions">
        <Button icon="previous" aria-label="Previous dot" title="Previous dot" disabled={count === 0} why="No dots match" onClick={() => actions.cyclePoint(-1)} />
        <Button icon="next" aria-label="Next dot" title="Next dot" disabled={count === 0} why="No dots match" onClick={() => actions.cyclePoint(1)} />
        <Button onClick={() => actions.set({ dialog: 'points' })}>See them as a list</Button>
      </div>
      <p className="note" data-testid="point-count">{count === null ? 'Changing while it trains…' : count === 0 ? 'No dots match.' : `${whole(count)} ${count === 1 ? 'dot' : 'dots'} to choose from.`}</p>
    </div>
  );
}

/** What the network thinks of the chosen dot, as a sentence. */
export function PointLine({ k }: { k: number }) {
  const data = useStore((s) => s.data);
  const logit = useStore((s) => (s.frame ? s.frame.logits[k]! : 0));
  const label = data.y[k]!;
  const p = probability(logit);
  const wrong = (logit >= 0 ? 1 : 0) !== label;
  const held = data.val.includes(k);
  const shape = (y: number) => (y === 1 ? 'triangle' : 'circle');
  return (
    <p className="point-line" data-testid="point-line">
      <svg className="key" viewBox="0 0 12 12" width="16" height="16" aria-hidden="true">
        {label === 0 ? <circle cx="6" cy="6" r="4.5" className="c0" /> : <path d="M6 .8l5.5 9.7h-11z" className="c1" />}
      </svg>
      <span><strong>Dot {k}</strong> is a {shape(label)}, one of the {held ? 'test' : 'practice'} dots. The network is {percent(Math.max(p, 1 - p))} sure it is a {shape(p >= 0.5 ? 1 : 0)}. <span className={wrong ? 'verdict wrong' : 'verdict'}>{wrong ? 'That is wrong.' : 'That is right.'}</span></span>
    </p>
  );
}
