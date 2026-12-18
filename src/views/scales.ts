import { rgb } from '../theme/tokens.ts';
export { scaleLinear, scaleLog } from 'd3-scale';

/** Linear blend of two #rrggbb colors. */
export function interpolateRgb(from: string, to: string, k: number): string {
  const [a, b] = [rgb(from), rgb(to)];
  return `rgb(${a.map((v, i) => Math.round(v + (b[i]! - v) * k)).join(' ')})`;
}
