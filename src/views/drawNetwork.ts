import { TILE_RES, unitShade, type Domain, type UnitFields } from '../engine/surface.ts';
import type { Activation } from '../engine/activations.ts';
import { rgb, type Tokens } from '../theme/tokens.ts';

/** Geometry shared by the lines (SVG), the unit pictures (canvas) and the hit areas (SVG). */
export interface Layout {
  readonly sizes: readonly number[];
  readonly x: (column: number) => number;
  readonly y: (column: number, row: number) => number;
  /** Side of a unit picture in CSS pixels. */
  readonly tile: number;
  readonly total: number;
}

export function layoutNetwork(sizes: readonly number[], width: number, height: number): Layout {
  const top = 30;
  const tallest = Math.max(...sizes);
  const gap = Math.min(66, (height - top - 10) / tallest);
  const column = (width - 40) / (sizes.length - 0.35);
  const tile = Math.max(6, Math.min(50, gap * 0.8, column * 0.62));
  const left = 40 + tile / 2;
  const right = Math.max(24, tile / 2 + 12);
  const mid = top + (height - top) / 2;
  return {
    sizes, tile,
    x: (c) => left + ((width - left - right) * c) / (sizes.length - 1),
    // Two inputs keep room for their names however tall the other layers are.
    y: (c, j) => mid + (j - (sizes[c]! - 1) / 2) * (c === 0 ? Math.max(gap, 22) : gap),
    total: sizes.slice(1).reduce((sum, n, l) => sum + n * sizes[l]!, 0),
  };
}

/** A line leaves the right edge of one picture and enters the left edge of the next. */
export function edgePath(layout: Layout, l: number, i: number, j: number): string {
  const [x0, y0, x1, y1] = ends(layout, l, i, j);
  const bend = (x1 - x0) * 0.45;
  return `M${x0.toFixed(1)} ${y0.toFixed(1)}C${(x0 + bend).toFixed(1)} ${y0.toFixed(1)} ${(x1 - bend).toFixed(1)} ${y1.toFixed(1)} ${x1.toFixed(1)} ${y1.toFixed(1)}`;
}

function ends(layout: Layout, l: number, i: number, j: number): [number, number, number, number] {
  const half = layout.tile / 2;
  return [layout.x(l) + half, layout.y(l, i), layout.x(l + 1) - half, layout.y(l + 1, j)];
}

/** Position along the same curve that `edgePath` draws. */
export function alongEdge(layout: Layout, l: number, i: number, j: number, t: number): [number, number] {
  const [x0, y0, x1, y1] = ends(layout, l, i, j);
  const bend = (x1 - x0) * 0.45;
  const u = 1 - t;
  const [a, b, c, d] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  return [a * x0 + b * (x0 + bend) + c * (x1 - bend) + d * x1, (a + b) * y0 + (c + d) * y1];
}

export interface NetworkScene {
  readonly units: UnitFields | null;
  /** Area the unit pictures cover, and the part of it the surface shows. */
  readonly covers: Domain;
  readonly shows: Domain;
  readonly mean: readonly [number, number];
  readonly std: readonly [number, number];
  readonly activation: Activation;
  readonly point: readonly [number, number] | null;
  readonly path: readonly number[] | null;
  readonly selected: { readonly l: number; readonly j: number } | null;
  readonly off: (l: number, j: number) => boolean;
  /** Signal travelling along the traced path: which gap between layers, and how far. */
  readonly pulse: { readonly l: number; readonly t: number; readonly backward: boolean } | null;
}

let scratch: HTMLCanvasElement | null = null;

export function drawUnits(ctx: CanvasRenderingContext2D, width: number, height: number, layout: Layout, scene: NetworkScene, t: Tokens): void {
  ctx.clearRect(0, 0, width, height);
  scratch ??= document.createElement('canvas');
  scratch.width = scratch.height = TILE_RES;
  const pen = scratch.getContext('2d', { willReadFrequently: true })!;
  const image = pen.createImageData(TILE_RES, TILE_RES);
  const [low, mid, high] = [rgb(t.class0), rgb(t['tile-mid']), rgb(t.class1)];
  const cells = TILE_RES * TILE_RES;
  const { covers, shows, path, point } = scene;
  // Samples sit on lattice corners, so the first sample is the center of the first pixel.
  const crop = {
    x: ((shows.x0 - covers.x0) / (covers.x1 - covers.x0)) * (TILE_RES - 1) + 0.5,
    y: ((covers.y1 - shows.y1) / (covers.y1 - covers.y0)) * (TILE_RES - 1) + 0.5,
    w: ((shows.x1 - shows.x0) / (covers.x1 - covers.x0)) * (TILE_RES - 1),
    h: ((shows.y1 - shows.y0) / (covers.y1 - covers.y0)) * (TILE_RES - 1),
  };
  const { tile } = layout;
  const corner = Math.min(9, tile * 0.2);

  const paint = (column: number, row: number, value: (r: number, c: number) => number) => {
    for (let r = 0; r < TILE_RES; r++) {
      for (let c = 0; c < TILE_RES; c++) {
        const k = Math.max(-1, Math.min(1, value(r, c)));
        const end = k < 0 ? low : high;
        const at = ((TILE_RES - 1 - r) * TILE_RES + c) * 4;
        for (let ch = 0; ch < 3; ch++) image.data[at + ch] = mid[ch]! + (end[ch]! - mid[ch]!) * Math.abs(k);
        image.data[at + 3] = 255;
      }
    }
    pen.putImageData(image, 0, 0);
    const x = layout.x(column) - tile / 2;
    const y = layout.y(column, row) - tile / 2;
    const onPath = path === null || path[column] === row;
    const chosen = scene.selected?.l === column - 1 && scene.selected.j === row;
    ctx.globalAlpha = onPath ? 1 : 0.22;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, tile, tile, corner);
    ctx.fillStyle = t.plate;
    ctx.fill();
    ctx.clip();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(scratch!, crop.x, crop.y, crop.w, crop.h, x, y, tile, tile);
    if (point && tile >= 16) {
      const px = x + ((point[0] - shows.x0) / (shows.x1 - shows.x0)) * tile;
      const py = y + ((shows.y1 - point[1]) / (shows.y1 - shows.y0)) * tile;
      ctx.beginPath();
      ctx.arc(px, py, tile > 30 ? 3 : 2.2, 0, Math.PI * 2);
      ctx.fillStyle = t.plate;
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = t.ink;
      ctx.stroke();
    }
    ctx.restore();
    ctx.beginPath();
    ctx.roundRect(x, y, tile, tile, corner);
    ctx.lineWidth = chosen ? 2.6 : path && onPath ? 2 : 1;
    ctx.strokeStyle = chosen || (path && onPath) ? t.ink : t['rule-strong'];
    ctx.stroke();
    if (column > 0 && scene.off(column - 1, row)) {
      ctx.beginPath();
      ctx.moveTo(x + 2, y + tile - 2);
      ctx.lineTo(x + tile - 2, y + 2);
      ctx.lineWidth = 2;
      ctx.strokeStyle = t.ink;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  };

  for (const d of [0, 1] as const) {
    const [from, to] = d === 0 ? [covers.x0, covers.x1] : [covers.y0, covers.y1];
    // Inputs are standardized, so two standard deviations reach full color.
    paint(0, d, (r, c) => (from + ((to - from) * (d === 0 ? c : r)) / (TILE_RES - 1) - scene.mean[d]) / scene.std[d] / 2);
  }
  const { units } = scene;
  if (units && units.length === layout.sizes.slice(1).reduce((n, size) => n + size, 0) * cells) {
    let from = 0;
    layout.sizes.slice(1).forEach((size, l) => {
      const output = l === layout.sizes.length - 2;
      for (let j = 0; j < size; j++, from += cells) {
        const start = from;
        let peak = 0;
        if (!output) for (let k = 0; k < cells; k++) peak = Math.max(peak, Math.abs(units[start + k]!));
        paint(l + 1, j, (r, c) => {
          const v = units[start + r * TILE_RES + c]!;
          return output ? 2 * v - 1 : unitShade(scene.activation, v, peak);
        });
      }
    });
  }

  if (scene.pulse && path) {
    const { l, t: at, backward } = scene.pulse;
    const TAIL = 14;
    for (let k = TAIL; k >= 0; k--) {
      const s = at - k * 0.022;
      if (s < 0) continue;
      const [x, y] = alongEdge(layout, l, path[l]!, path[l + 1]!, backward ? 1 - s : s);
      ctx.beginPath();
      ctx.arc(x, y, 6 * (1 - k / (TAIL + 4)), 0, Math.PI * 2);
      ctx.globalAlpha = k === 0 ? 1 : 0.16;
      ctx.fillStyle = t.ink;
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
}
