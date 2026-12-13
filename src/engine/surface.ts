import { sigmoid } from './activations.ts';
import { forward, type Network, type Workspace } from './network.ts';

/** A rectangle in raw data coordinates. */
export interface Domain {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

export interface Normalization {
  readonly mean: readonly [number, number];
  readonly std: readonly [number, number];
}

/**
 * Probabilities sampled at the corners of a (res − 1)² lattice covering
 * `domain`. Row 0 is y0 (the bottom), column 0 is x0.
 */
export interface Surface {
  readonly domain: Domain;
  readonly res: number;
  readonly p: Float32Array;
}

/** Side of a unit picture, in samples. Every surface resolution minus one is a multiple of 20. */
export const TILE_RES = 21;

/**
 * What every unit outputs over the surface's domain, one TILE_RES² picture after
 * another in layer order. Rows run bottom to top, like the surface. The output
 * unit stores its probability instead of its raw logit.
 */
export type UnitFields = Float32Array;

export function blankUnitFields(net: Network): UnitFields {
  return new Float32Array(net.layers.reduce((n, l) => n + l.nOut, 0) * TILE_RES * TILE_RES);
}

/**
 * Fills rows [from, to). Splitting by rows lets the worker yield between chunks.
 * With `units`, also copies the activations this pass already computed, so unit
 * pictures cost no extra forward pass.
 */
export function fillSurfaceRows(
  net: Network, norm: Normalization, surface: Surface,
  from: number, to: number, ws: Workspace, rowInput: Float64Array, units?: UnitFields,
): void {
  const { domain, res, p } = surface;
  const stride = (res - 1) / (TILE_RES - 1);
  for (let r = from; r < to; r++) {
    const y = domain.y0 + ((domain.y1 - domain.y0) * r) / (res - 1);
    const yn = (y - norm.mean[1]) / norm.std[1];
    for (let c = 0; c < res; c++) {
      const x = domain.x0 + ((domain.x1 - domain.x0) * c) / (res - 1);
      rowInput[c * 2] = (x - norm.mean[0]) / norm.std[0];
      rowInput[c * 2 + 1] = yn;
    }
    const logits = forward(net, rowInput, res, ws);
    for (let c = 0; c < res; c++) p[r * res + c] = sigmoid(logits[c]!);
    if (units && r % stride === 0) {
      let tile = (r / stride) * TILE_RES;
      net.layers.forEach((layer, l) => {
        const a = ws.a[l]!;
        const output = l === net.layers.length - 1;
        for (let j = 0; j < layer.nOut; j++) {
          for (let c = 0; c < TILE_RES; c++) {
            const value = a[c * stride * layer.nOut + j]!;
            units[tile + c] = output ? sigmoid(value) : value;
          }
          tile += TILE_RES * TILE_RES;
        }
      });
    }
  }
}

/** One unit's output over `domain` as a surface: 0.5 is zero output, 0 and 1 are its limits. */
export function unitSurface(net: Network, norm: Normalization, domain: Domain, l: number, j: number, ws: Workspace, res: number): Surface {
  const p = new Float32Array(res * res);
  const input = new Float64Array(res * 2);
  const { nOut } = net.layers[l]!;
  const output = l === net.layers.length - 1;
  let peak = 0;
  for (let r = 0; r < res; r++) {
    for (let c = 0; c < res; c++) {
      input[c * 2] = (domain.x0 + ((domain.x1 - domain.x0) * c) / (res - 1) - norm.mean[0]) / norm.std[0];
      input[c * 2 + 1] = (domain.y0 + ((domain.y1 - domain.y0) * r) / (res - 1) - norm.mean[1]) / norm.std[1];
    }
    forward(net, input, res, ws);
    for (let c = 0; c < res; c++) {
      const a = ws.a[l]![c * nOut + j]!;
      p[r * res + c] = output ? sigmoid(a) : a;
      peak = Math.max(peak, Math.abs(a));
    }
  }
  if (!output) for (let k = 0; k < p.length; k++) p[k] = 0.5 + unitShade(net.activation, p[k]!, peak) / 2;
  return { domain, res, p };
}

/**
 * Where an output sits between −1 and 1 for coloring. Tanh and sigmoid have fixed
 * limits. ReLU and linear do not, so each unit is scaled to its own largest output.
 */
export function unitShade(activation: Network['activation'], a: number, peak: number): number {
  if (activation === 'tanh') return a;
  if (activation === 'sigmoid') return 2 * a - 1;
  return peak > 0 ? a / peak : 0;
}

export type Segment = readonly [x0: number, y0: number, x1: number, y1: number];

/** Marching squares. Returns line segments in data coordinates where p = level. */
export function contour({ domain, res, p }: Surface, level: number): Segment[] {
  const out: Segment[] = [];
  const dx = (domain.x1 - domain.x0) / (res - 1);
  const dy = (domain.y1 - domain.y0) / (res - 1);
  const cross = (a: number, b: number) => (level - a) / (b - a);
  for (let r = 0; r < res - 1; r++) {
    for (let c = 0; c < res - 1; c++) {
      const bl = p[r * res + c]!;
      const br = p[r * res + c + 1]!;
      const tl = p[(r + 1) * res + c]!;
      const tr = p[(r + 1) * res + c + 1]!;
      const code = (bl >= level ? 1 : 0) | (br >= level ? 2 : 0) | (tr >= level ? 4 : 0) | (tl >= level ? 8 : 0);
      if (code === 0 || code === 15) continue;
      const x = domain.x0 + c * dx;
      const y = domain.y0 + r * dy;
      const bottom = () => [x + dx * cross(bl, br), y] as const;
      const right = () => [x + dx, y + dy * cross(br, tr)] as const;
      const top = () => [x + dx * cross(tl, tr), y + dy] as const;
      const left = () => [x, y + dy * cross(bl, tl)] as const;
      const add = (a: readonly [number, number], b: readonly [number, number]) =>
        out.push([a[0], a[1], b[0], b[1]]);
      switch (code) {
        case 1: case 14: add(left(), bottom()); break;
        case 2: case 13: add(bottom(), right()); break;
        case 3: case 12: add(left(), right()); break;
        case 4: case 11: add(right(), top()); break;
        case 6: case 9: add(bottom(), top()); break;
        case 7: case 8: add(left(), top()); break;
        default: {
          // Saddle: the cell average decides which corners connect.
          const joined = (bl + br + tl + tr) / 4 >= level;
          if ((code === 5) === joined) {
            add(left(), top());
            add(bottom(), right());
          } else {
            add(left(), bottom());
            add(right(), top());
          }
        }
      }
    }
  }
  return out;
}
