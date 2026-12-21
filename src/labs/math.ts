export type Matrix = readonly (readonly number[])[];

/** Sliding dot product without flipping the kernel, stride 1, no padding: what deep-learning libraries call convolution. */
export function convolve(input: Matrix, kernel: Matrix): number[][] {
  const k = kernel.length;
  return Array.from({ length: input.length - k + 1 }, (_, r) =>
    Array.from({ length: input[0]!.length - k + 1 }, (_, c) =>
      kernel.reduce((sum, row, i) => sum + row.reduce((s, w, j) => s + w * input[r + i]![c + j]!, 0), 0)));
}

export function softmax(scores: readonly number[]): number[] {
  const top = Math.max(...scores);
  const e = scores.map((s) => Math.exp(s - top));
  const total = e.reduce((a, b) => a + b, 0);
  return e.map((x) => x / total);
}

export interface Attention { readonly scores: number[][]; readonly weights: number[][]; readonly output: number[][] }

/** softmax(QKᵀ / √d) V. With `causal`, position i cannot look at positions after i. */
export function attention(Q: Matrix, K: Matrix, V: Matrix, { scaled = true, causal = false } = {}): Attention {
  const divisor = scaled ? Math.sqrt(Q[0]!.length) : 1;
  const scores = Q.map((q, i) => K.map((k, j) => (causal && j > i ? -Infinity : q.reduce((s, x, d) => s + x * k[d]!, 0) / divisor)));
  const weights = scores.map(softmax);
  const output = weights.map((row) => V[0]!.map((_, d) => row.reduce((s, w, j) => s + w * V[j]![d]!, 0)));
  return { scores, weights, output };
}
