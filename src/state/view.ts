import type { Dataset } from '../datasets/index.ts';
import type { Domain } from '../engine/surface.ts';

/** The visible square of data space: a center and half its side. */
export interface View {
  readonly cx: number;
  readonly cy: number;
  readonly half: number;
}

const MIN_HALF = 0.1;
const MAX_HALF = 12;

export function fitView({ raw, n }: Dataset): View {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let k = 0; k < n; k++) {
    x0 = Math.min(x0, raw[k * 2]!);
    x1 = Math.max(x1, raw[k * 2]!);
    y0 = Math.min(y0, raw[k * 2 + 1]!);
    y1 = Math.max(y1, raw[k * 2 + 1]!);
  }
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, half: (Math.max(x1 - x0, y1 - y0) / 2) * 1.12 };
}

export function viewDomain({ cx, cy, half }: View, margin = 0): Domain {
  const h = half * (1 + margin);
  return { x0: cx - h, x1: cx + h, y0: cy - h, y1: cy + h };
}

/** Zoom keeping the data point under (x, y) where it is. */
export function zoomAt(view: View, factor: number, x = view.cx, y = view.cy): View {
  const half = Math.min(MAX_HALF, Math.max(MIN_HALF, view.half * factor));
  const k = half / view.half;
  return { cx: x + (view.cx - x) * k, cy: y + (view.cy - y) * k, half };
}

/** Moves by a fraction of the visible side, kept within reach of the data. */
export function panBy(view: View, dx: number, dy: number): View {
  const clamp = (value: number) => Math.min(8, Math.max(-8, value));
  return { ...view, cx: clamp(view.cx + dx * view.half * 2), cy: clamp(view.cy + dy * view.half * 2) };
}

/** Offsets within a plot of side `size` px, origin top-left, to data coordinates. */
export function toData(view: View, size: number, px: number, py: number): [number, number] {
  return [view.cx + (px / size - 0.5) * 2 * view.half, view.cy - (py / size - 0.5) * 2 * view.half];
}

export function toPixel(view: View, size: number, x: number, y: number): [number, number] {
  return [((x - view.cx) / (2 * view.half) + 0.5) * size, (0.5 - (y - view.cy) / (2 * view.half)) * size];
}
