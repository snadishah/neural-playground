export const SERIES = ['trainLoss', 'valLoss', 'trainAcc', 'valAcc', 'gradNorm'] as const;
export type Series = (typeof SERIES)[number];

export interface HistoryPoint {
  readonly step: number;
  /** Completed epochs plus the finished fraction of the current one. */
  readonly epoch: number;
  readonly trainLoss: number;
  readonly valLoss: number;
  readonly trainAcc: number;
  readonly valAcc: number;
  /** Euclidean norm of the most recent batch gradient, 0 before any update. */
  readonly gradNorm: number;
}

/**
 * Thins a history while keeping the first point, the last point and, for every
 * series, the minimum and maximum inside each bucket. Buckets cover equal step
 * ranges, not equal counts, so thinning again never erodes the oldest part.
 * Returns at most 10 × buckets + 2 points.
 */
export function downsample(points: readonly HistoryPoint[], buckets = 150): HistoryPoint[] {
  if (points.length <= 2) return [...points];
  const first = points[0]!.step;
  const width = Math.max(1, (points.at(-1)!.step - first + 1) / buckets);
  const bucketOf = (i: number) => Math.floor((points[i]!.step - first) / width);
  const keep = new Set<number>([0, points.length - 1]);
  for (let start = 0; start < points.length;) {
    let end = start + 1;
    while (end < points.length && bucketOf(end) === bucketOf(start)) end++;
    for (const key of SERIES) {
      let lo = start;
      let hi = start;
      for (let i = start + 1; i < end; i++) {
        if (points[i]![key] < points[lo]![key]) lo = i;
        if (points[i]![key] > points[hi]![key]) hi = i;
      }
      keep.add(lo).add(hi);
    }
    start = end;
  }
  return [...keep].sort((x, y) => x - y).map((i) => points[i]!);
}

export const HISTORY_LIMIT = 3000;

/** Appends without mutating and keeps memory bounded. */
export function appendHistory(history: HistoryPoint[], added: readonly HistoryPoint[]): HistoryPoint[] {
  const next = history.concat(added);
  return next.length > HISTORY_LIMIT ? downsample(next) : next;
}
