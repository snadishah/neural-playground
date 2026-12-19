import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { actions, notify, probability, useStore, type State } from '../state/store.ts';
import { zoomAt } from '../state/view.ts';
import { tokens } from '../theme/tokens.ts';
import { shownSurface } from './SurfaceView.tsx';
import { HOME, PITCH_LIMITS, project, TerrainRenderer, type Camera, type Frame } from './terrain.ts';
import { useMedia } from './ui.tsx';

/** Long enough to keep track of where each part of the map went. */
const RISE_MS = 420;
const easeInOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/** `flat` is where the plot square sits on the flat map, so the landscape rises out of it. */
export default function TerrainView({ width, height, flat }: { width: number; height: number; flat: Omit<Frame, 'width' | 'height'> }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const high = useRef<HTMLSpanElement>(null);
  const low = useRef<HTMLSpanElement>(null);
  const camera = useRef<Camera>({ ...HOME, rise: 0 });
  const redraw = useRef<() => void>(() => undefined);
  const still = useMedia('(prefers-reduced-motion: reduce)');
  const { cx, cy, half } = flat;

  const frameAt = (rise: number): Frame => {
    const mix = (a: number, b: number) => a + (b - a) * rise;
    return { width, height, cx: mix(cx, width / 2), cy: mix(cy, height * 0.5), half: mix(half, Math.min(width * 0.295, height * 0.42)) };
  };

  useEffect(() => {
    const node = canvas.current!;
    let renderer: TerrainRenderer;
    try {
      renderer = new TerrainRenderer(node);
    } catch {
      actions.setRelief(false);
      notify('This browser cannot draw the 3D view, because WebGL 2 is off. The flat map shows the same numbers.', 'error');
      return;
    }
    let queued = 0;
    let started: number | null = null;
    const paint = (now: number) => {
      queued = 0;
      if (camera.current.rise < 1) {
        started ??= now;
        const t = still ? 1 : Math.min(1, (now - started) / RISE_MS);
        camera.current = { ...camera.current, rise: easeInOut(t) };
        if (t < 1) request();
      }
      const ratio = window.devicePixelRatio || 1;
      const [w, h] = [Math.round(width * ratio), Math.round(height * ratio)];
      if (node.width !== w || node.height !== h) {
        node.width = w;
        node.height = h;
      }
      const s = useStore.getState();
      const frame = frameAt(camera.current.rise);
      renderer.draw({
        camera: camera.current, frame, ratio, view: s.view, surface: shownSurface(s), data: s.data, logits: s.frame?.logits ?? null,
        trained: (s.frame?.step ?? 0) > 0, layers: s.layers, point: s.point,
      }, tokens());
      // The post nearest the viewer's left carries the scale.
      const corner = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const)
        .map(([x, y]) => [project(camera.current, frame, x, y, 0), project(camera.current, frame, x, y, 1)] as const)
        .reduce((a, b) => (b[0][0] < a[0][0] ? b : a));
      for (const [label, [x, y]] of [[low.current, corner[0]], [high.current, corner[1]]] as const) {
        if (label) label.style.transform = `translate(${Math.max(0, x - 6)}px, ${y}px) translate(-100%, -50%) translateX(${Math.max(0, 40 - x)}px)`;
      }
    };
    const request = () => {
      if (!queued) queued = requestAnimationFrame(paint);
    };
    redraw.current = request;
    const theme = new MutationObserver(request);
    theme.observe(document.documentElement, { attributeFilter: ['data-theme'] });
    const unsubscribe = useStore.subscribe((now, was) => {
      if (now.view !== was.view || now.surface !== was.surface || now.data !== was.data || now.layers !== was.layers
        || now.point !== was.point || now.frame !== was.frame || now.peek !== was.peek || now.unit !== was.unit) request();
    });
    request();
    return () => {
      cancelAnimationFrame(queued);
      theme.disconnect();
      unsubscribe();
    };
    // frameAt only reads the values listed here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [width, height, cx, cy, half, still]);

  const orbit = (yaw: number, pitch: number) => {
    camera.current = { yaw, pitch: Math.min(PITCH_LIMITS[1], Math.max(PITCH_LIMITS[0], pitch)), rise: 1 };
    redraw.current();
  };
  const drag = useRef<{ x: number; y: number; id: number; moved: boolean; from: Camera } | null>(null);
  const onDown = (e: PointerEvent) => {
    if (e.button !== 0 || drag.current) return;
    drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId, moved: false, from: camera.current };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const [dx, dy] = [e.clientX - d.x, e.clientY - d.y];
    if (!d.moved && Math.hypot(dx, dy) < 5) return;
    d.moved = true;
    orbit(d.from.yaw + dx * 0.009, d.from.pitch - dy * 0.007);
  };
  const onUp = (e: PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.moved || d.id !== e.pointerId) return;
    const rect = canvas.current!.getBoundingClientRect();
    actions.selectPoint(pickOnTerrain(useStore.getState(), camera.current, frameAt(camera.current.rise),
      (e.clientX - rect.left) * (width / rect.width), (e.clientY - rect.top) * (height / rect.height), e.pointerType === 'touch' ? 24 : 14));
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const { yaw, pitch } = camera.current;
    const { view } = useStore.getState();
    const moves: Record<string, () => void> = {
      ArrowLeft: () => orbit(yaw - 0.12, pitch), ArrowRight: () => orbit(yaw + 0.12, pitch),
      ArrowUp: () => orbit(yaw, pitch + 0.08), ArrowDown: () => orbit(yaw, pitch - 0.08),
      '+': () => actions.setView(zoomAt(view, 0.8)), '=': () => actions.setView(zoomAt(view, 0.8)), '-': () => actions.setView(zoomAt(view, 1.25)),
      '0': () => { actions.fit(); orbit(HOME.yaw, HOME.pitch); },
      Escape: () => actions.selectPoint(null),
    };
    const move = moves[e.key];
    if (!move) return;
    e.preventDefault();
    move();
  };

  return (
    <div className="terrain" style={{ width, height }}>
      <canvas ref={canvas} data-testid="terrain" style={{ width, height }} tabIndex={0} role="application"
        aria-label="3D probability landscape. Arrow keys turn and tilt, plus and minus zoom, 0 resets the camera, Escape clears the selection."
        aria-describedby="surface-summary" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp}
        onPointerCancel={() => (drag.current = null)} onKeyDown={onKey} />
      <span ref={high} className="post" aria-hidden="true">100%</span>
      <span ref={low} className="post" aria-hidden="true">0%</span>
    </div>
  );
}

function pickOnTerrain(s: State, camera: Camera, frame: Frame, px: number, py: number, reach: number): number | null {
  let best: number | null = null;
  let score = Infinity;
  const scan = (rows: Uint32Array) => {
    for (const k of rows) {
      const [x, y] = [(s.data.raw[k * 2]! - s.view.cx) / s.view.half, (s.data.raw[k * 2 + 1]! - s.view.cy) / s.view.half];
      if (Math.max(Math.abs(x), Math.abs(y)) > 1) continue;
      const [sx, sy, depth] = project(camera, frame, x, y, probability(s.frame?.logits[k] ?? 0));
      const d = Math.hypot(sx - px, sy - py);
      if (d > reach) continue;
      // Of two points under the pointer, prefer the one in front.
      const rank = d - depth * 8;
      if (rank < score) {
        score = rank;
        best = k;
      }
    }
  };
  if (s.layers.train) scan(s.data.train);
  if (s.layers.validation) scan(s.data.val);
  return best;
}
