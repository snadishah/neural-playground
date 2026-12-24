import { useEffect, useMemo, useRef } from 'react';
import { generate } from '../datasets/index.ts';
import type { Setup } from '../setup/schema.ts';
import { useStore } from '../state/store.ts';
import { fitView, viewDomain } from '../state/view.ts';
import { tokens } from '../theme/tokens.ts';
import type { Demo } from './demo.ts';
import { drawUnits, edgePath, layoutNetwork } from './drawNetwork.ts';
import { drawSurface, MARGIN } from './drawSurface.ts';
import { useMedia, useSize } from './ui.tsx';

function useCanvas(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = useRef<HTMLCanvasElement>(null);
  // Both can change the palette the pictures are drawn with.
  const theme = useStore((s) => s.prefs.theme);
  const dark = useMedia('(prefers-color-scheme: dark)');
  useEffect(() => {
    const node = canvas.current;
    if (!node || width <= 0 || height <= 0) return;
    // The page theme is applied in an effect of the app frame, so draw just after it.
    const queued = requestAnimationFrame(() => {
      const ratio = window.devicePixelRatio || 1;
      node.width = Math.round(width * ratio);
      node.height = Math.round(height * ratio);
      const ctx = node.getContext('2d')!;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      draw(ctx);
    });
    return () => cancelAnimationFrame(queued);
  }, [width, height, draw, theme, dark]);
  return canvas;
}

/** `guess` paints the network's guess behind the dots; `tests` shows the hollow ones. */
export function DemoMap({ demo, guess, tests, label }: { demo: Demo; guess: boolean; tests: boolean; label: string }) {
  const [measure, box] = useSize<HTMLDivElement>();
  const size = Math.floor(box.width);
  const { trainer, shot } = demo;
  const canvas = useCanvas(size, size, (ctx) => {
    ctx.translate(-MARGIN.left, -MARGIN.top);
    drawSurface(ctx, size + MARGIN.left + MARGIN.right, {
      view: fitView(trainer.data), surface: guess ? shot.surface : null, ghost: null, data: trainer.data, logits: guess && shot.step > 0 ? shot.logits : null,
      layers: { train: true, validation: tests }, point: null, batch: null, simple: true,
    }, tokens());
  });
  return <div className="demo-map" ref={measure}><canvas ref={canvas} role="img" aria-label={label} style={{ width: size, height: size }} /></div>;
}

/** The dots an experiment is about, before its network exists. */
export function DotsPreview({ setup }: { setup: Setup }) {
  const [measure, box] = useSize<HTMLDivElement>();
  const data = useMemo(() => generate(setup), [setup]);
  const size = Math.floor(box.width);
  const canvas = useCanvas(size, size, (ctx) => {
    ctx.translate(-MARGIN.left, -MARGIN.top);
    drawSurface(ctx, size + MARGIN.left + MARGIN.right, {
      view: fitView(data), surface: null, ghost: null, data, logits: null, layers: { train: true, validation: true }, point: null, batch: null,
    }, tokens());
  });
  return <div className="plot-box" ref={measure}><canvas ref={canvas} role="img" aria-label="The dots of this experiment. No network has seen them yet." style={{ width: size, height: size, cursor: 'default' }} /></div>;
}

export function DemoNetwork({ demo, label }: { demo: Demo; label: string }) {
  const [measure, { width, height }] = useSize<HTMLDivElement>();
  const { trainer, shot } = demo;
  const canvas = useCanvas(width, height, (ctx) => {
    const { net, data, setup } = trainer;
    const t = tokens();
    const layout = layoutNetwork(net.sizes, width, height);
    const domain = viewDomain(fitView(data));
    drawUnits(ctx, width, height, layout, {
      units: shot.units, covers: domain, shows: domain, mean: data.norm.mean, std: data.norm.std, activation: setup.activation,
      point: null, path: null, selected: null, off: () => false, pulse: null,
    }, t);
    net.layers.forEach((layer, l) => layer.W.forEach((w, k) => {
      ctx.strokeStyle = w >= 0 ? t.class1 : t.class0;
      ctx.lineWidth = 0.6 + Math.min(3, Math.abs(w)) * 1.8;
      ctx.stroke(new Path2D(edgePath(layout, l, k % layer.nIn, Math.floor(k / layer.nIn))));
    }));
    ctx.fillStyle = t['ink-2'];
    ctx.font = `14px ${t.sans}`;
    ctx.textAlign = 'right';
    ['across', 'up'].forEach((name, i) => ctx.fillText(name, layout.x(0) - layout.tile / 2 - 8, layout.y(0, i) + 5));
    ctx.textAlign = 'center';
    ctx.fillText('Goes in', layout.x(0), 16);
    ctx.fillText('Neurons', (layout.x(1) + layout.x(2)) / 2, 16);
    ctx.fillText('Answer', layout.x(3), 16);
  });
  return <div className="demo-network" ref={measure}><canvas ref={canvas} role="img" aria-label={label} style={{ width, height }} /></div>;
}
