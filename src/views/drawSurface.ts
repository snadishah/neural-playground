import { fixed } from './format.ts';
import { scaleLinear } from 'd3-scale';
import type { Dataset } from '../datasets/index.ts';
import { contour, type Surface } from '../engine/surface.ts';
import { toPixel, viewDomain, type View } from '../state/view.ts';
import { rgb, type Tokens } from '../theme/tokens.ts';

/** Space for the rulers around the square plot. */
export const MARGIN = { left: 38, right: 10, top: 10, bottom: 26 } as const;

export interface Scene {
  readonly view: View;
  readonly surface: Surface | null;
  readonly ghost: Surface | null;
  readonly data: Dataset;
  readonly logits: Float64Array | null;
  readonly layers: { readonly train: boolean; readonly validation: boolean };
  readonly point: number | null;
  readonly batch: ReadonlySet<number> | null;
  /** Leaves out the thin lines of equal certainty, for first-time visitors. */
  readonly simple?: boolean;
}

const LEVELS = [0.1, 0.25, 0.75, 0.9];
let buffer: HTMLCanvasElement | null = null;

/** Draws the whole plot in CSS pixels; the caller has already scaled for the device pixel ratio. */
export function drawSurface(ctx: CanvasRenderingContext2D, side: number, scene: Scene, t: Tokens): void {
  const { view, surface, data } = scene;
  const size = side - MARGIN.left - MARGIN.right;
  const height = MARGIN.top + size + MARGIN.bottom;
  ctx.clearRect(0, 0, side, height);
  ctx.save();
  ctx.translate(MARGIN.left, MARGIN.top);

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, size, size);
  ctx.clip();
  ctx.fillStyle = t.plate;
  ctx.fillRect(0, 0, size, size);
  if (surface) {
    drawField(ctx, size, view, surface, t);
    ctx.strokeStyle = t.contour;
    ctx.globalAlpha = 0.32;
    ctx.lineWidth = 0.9;
    if (!scene.simple) for (const level of LEVELS) strokeContour(ctx, size, view, surface, level);
    ctx.globalAlpha = 1;
    if (scene.ghost) {
      ctx.setLineDash([3, 4]);
      ctx.lineWidth = 1.4;
      strokeContour(ctx, size, view, scene.ghost, 0.5);
      ctx.setLineDash([]);
    }
    ctx.lineWidth = 2.2;
    strokeContour(ctx, size, view, surface, 0.5);
  }
  drawPoints(ctx, size, scene, t);
  if (scene.point !== null) drawReticle(ctx, size, view, data, scene.point, t);
  ctx.restore();

  const tagged = scene.point === null ? null : toPixel(view, size, data.raw[scene.point * 2]!, data.raw[scene.point * 2 + 1]!);
  drawRulers(ctx, size, view, t, tagged);
  if (scene.point !== null) drawReticleLabels(ctx, size, view, data, scene.point, t);
  ctx.restore();
}

function drawField(ctx: CanvasRenderingContext2D, size: number, view: View, { domain, res, p }: Surface, t: Tokens): void {
  buffer ??= document.createElement('canvas');
  buffer.width = res;
  buffer.height = res;
  const bctx = buffer.getContext('2d')!;
  const image = bctx.createImageData(res, res);
  const [low, mid, high] = [rgb(t.field0), rgb(t['field-mid']), rgb(t.field1)];
  for (let r = 0; r < res; r++) {
    for (let c = 0; c < res; c++) {
      const q = p[r * res + c]!;
      const end = q < 0.5 ? low : high;
      const k = Math.abs(q - 0.5) * 2;
      const at = ((res - 1 - r) * res + c) * 4;
      for (let ch = 0; ch < 3; ch++) image.data[at + ch] = mid[ch]! + (end[ch]! - mid[ch]!) * k;
      image.data[at + 3] = 255;
    }
  }
  bctx.putImageData(image, 0, 0);
  // Samples sit on lattice corners, so each buffer pixel is centered on its sample.
  const dx = (domain.x1 - domain.x0) / (res - 1) / 2;
  const dy = (domain.y1 - domain.y0) / (res - 1) / 2;
  const [x0, y0] = toPixel(view, size, domain.x0 - dx, domain.y1 + dy);
  const [x1, y1] = toPixel(view, size, domain.x1 + dx, domain.y0 - dy);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(buffer, x0, y0, x1 - x0, y1 - y0);
}

function strokeContour(ctx: CanvasRenderingContext2D, size: number, view: View, surface: Surface, level: number): void {
  ctx.beginPath();
  for (const [x0, y0, x1, y1] of contour(surface, level)) {
    ctx.moveTo(...toPixel(view, size, x0, y0));
    ctx.lineTo(...toPixel(view, size, x1, y1));
  }
  ctx.stroke();
}

export function markPath(ctx: CanvasRenderingContext2D, label: number, x: number, y: number, r: number): void {
  ctx.beginPath();
  if (label === 0) {
    ctx.arc(x, y, r, 0, Math.PI * 2);
  } else {
    const h = r * 1.28;
    ctx.moveTo(x, y - h);
    ctx.lineTo(x + h * 0.95, y + h * 0.72);
    ctx.lineTo(x - h * 0.95, y + h * 0.72);
    ctx.closePath();
  }
}

function drawPoints(ctx: CanvasRenderingContext2D, size: number, scene: Scene, t: Tokens): void {
  const { data, view, layers, logits } = scene;
  const r = (data.n > 500 ? 3 : 4) * Math.min(1.25, Math.max(0.85, size / 480));
  const wrongAt = (k: number) => logits !== null && (logits[k]! >= 0 ? 1 : 0) !== data.y[k];
  let wrong = 0;
  for (let k = 0; k < data.n; k++) if (wrongAt(k)) wrong++;
  // Hundreds of brackets would bury the points, so a crowd gets small faint ones.
  const crowded = wrong > 150;
  const draw = (rows: Uint32Array, filled: boolean) => {
    for (const k of rows) {
      const [x, y] = toPixel(view, size, data.raw[k * 2]!, data.raw[k * 2 + 1]!);
      if (x < -12 || y < -12 || x > size + 12 || y > size + 12) continue;
      const color = data.y[k] === 0 ? t.class0 : t.class1;
      markPath(ctx, data.y[k]!, x, y, r);
      ctx.fillStyle = filled ? color : t.plate;
      ctx.fill();
      ctx.lineWidth = filled ? 1 : 1.7;
      ctx.strokeStyle = filled ? t.plate : color;
      ctx.stroke();
      if (wrongAt(k)) {
        // Misclassified: a square bracket on both sides, readable without color.
        const w = r + (crowded ? 2.5 : 4);
        const arm = crowded ? 1.5 : 3;
        ctx.globalAlpha = crowded ? 0.5 : 1;
        ctx.strokeStyle = t.ink;
        ctx.lineWidth = crowded ? 0.8 : 1.2;
        ctx.beginPath();
        for (const side of [-1, 1]) {
          ctx.moveTo(x + side * (w - arm), y - w);
          ctx.lineTo(x + side * w, y - w);
          ctx.lineTo(x + side * w, y + w);
          ctx.lineTo(x + side * (w - arm), y + w);
        }
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      if (scene.batch?.has(k)) {
        ctx.strokeStyle = t.ink;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x - 3, y + r + 6);
        ctx.lineTo(x + 3, y + r + 6);
        ctx.stroke();
      }
    }
  };
  if (layers.train) draw(data.train, true);
  if (layers.validation) draw(data.val, false);
}

function drawReticle(ctx: CanvasRenderingContext2D, size: number, view: View, data: Dataset, k: number, t: Tokens): void {
  const [x, y] = toPixel(view, size, data.raw[k * 2]!, data.raw[k * 2 + 1]!);
  ctx.strokeStyle = t.ink;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const [x0, y0, x1, y1] of [[0, y, x - 13, y], [x + 13, y, size, y], [x, 0, x, y - 13], [x, y + 13, x, size]] as const) {
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
  }
  ctx.globalAlpha = 0.55;
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, y, 12, 0, Math.PI * 2);
  ctx.stroke();
  markPath(ctx, data.y[k]!, x, y, 5.5);
  ctx.fillStyle = data.y[k] === 0 ? t.class0 : t.class1;
  ctx.fill();
}

/** `tagged` is where the reticle labels sit; tick numbers they would cover are left out. */
function drawRulers(ctx: CanvasRenderingContext2D, size: number, view: View, t: Tokens, tagged: readonly [number, number] | null): void {
  const domain = viewDomain(view);
  ctx.strokeStyle = t['rule-strong'];
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, size - 1, size - 1);
  ctx.font = `12px ${t.sans}`;
  ctx.fillStyle = t['ink-2'];
  const major = Math.max(3, Math.round(size / 90));
  for (const axis of ['x', 'y'] as const) {
    const scale = scaleLinear(axis === 'x' ? [domain.x0, domain.x1] : [domain.y1, domain.y0], [0, size]);
    const ticks = scale.ticks(major);
    const format = scale.tickFormat(major);
    const minor = ticks.length > 1 ? (ticks[1]! - ticks[0]!) / 5 : 0;
    ctx.beginPath();
    const mark = (at: number, length: number) => {
      if (at < 0 || at > size) return;
      const p = Math.round(at) + 0.5;
      if (axis === 'x') {
        ctx.moveTo(p, size);
        ctx.lineTo(p, size + length);
        ctx.moveTo(p, 0);
        ctx.lineTo(p, -length);
      } else {
        ctx.moveTo(0, p);
        ctx.lineTo(-length, p);
        ctx.moveTo(size, p);
        ctx.lineTo(size + length, p);
      }
    };
    if (minor) for (let v = ticks[0]! - 5 * minor; v < ticks.at(-1)! + 5 * minor; v += minor) mark(scale(v), 3);
    ticks.forEach((v) => mark(scale(v), 6));
    ctx.stroke();
    ctx.textAlign = axis === 'x' ? 'center' : 'right';
    ctx.textBaseline = axis === 'x' ? 'top' : 'middle';
    for (const v of ticks) {
      const at = scale(v);
      if (tagged && Math.abs(at - tagged[axis === 'x' ? 0 : 1]) < (axis === 'x' ? 42 : 18)) continue;
      const label = format(v).replace('-', '−');
      if (axis === 'x') ctx.fillText(label, Math.min(size - 8, Math.max(8, at)), size + 9);
      else ctx.fillText(label, -9, Math.min(size - 6, Math.max(6, at)));
    }
  }
}

function drawReticleLabels(ctx: CanvasRenderingContext2D, size: number, view: View, data: Dataset, k: number, t: Tokens): void {
  const [x, y] = toPixel(view, size, data.raw[k * 2]!, data.raw[k * 2 + 1]!);
  ctx.font = `12px ${t.sans}`;
  const tag = (text: string, cx: number, cy: number) => {
    const w = ctx.measureText(text).width + 8;
    ctx.fillStyle = t.ink;
    ctx.fillRect(cx - w / 2, cy - 9, w, 18);
    ctx.fillStyle = t.plate;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, cx, cy + 0.5);
  };
  const label = (v: number) => fixed(v, 2);
  if (x >= 0 && x <= size) tag(label(data.raw[k * 2]!), Math.min(size - 20, Math.max(20, x)), size + 15);
  if (y >= 0 && y <= size) tag(label(data.raw[k * 2 + 1]!), -19, Math.min(size - 9, Math.max(9, y)));
}
