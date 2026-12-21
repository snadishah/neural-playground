import { describe, expect, test } from 'vitest';
import { attention, convolve, softmax } from '../../src/labs/math.ts';

describe('convolution', () => {
  test('matches a known 3×3 example, without flipping the kernel', () => {
    const input = [[1, 2, 3, 0], [0, 1, 2, 3], [3, 0, 1, 2], [2, 3, 0, 1]];
    const kernel = [[1, 0, -1], [2, 0, -2], [1, 0, -1]];
    // Row 1: (1−3)+2(0−2)+(3−1) = −4 and (2−0)+2(1−3)+(0−2) = −4, and so on.
    expect(convolve(input, kernel)).toEqual([[-4, -4], [4, -4]]);
  });
  test('an identity kernel returns the interior', () => {
    const input = Array.from({ length: 7 }, (_, i) => Array.from({ length: 7 }, (_, j) => i * 7 + j));
    const out = convolve(input, [[0, 0, 0], [0, 1, 0], [0, 0, 0]]);
    expect(out).toEqual(input.slice(1, 6).map((r) => r.slice(1, 6)));
  });
});

describe('attention', () => {
  const Q = [[1, 0], [0, 1], [1, 1]], K = [[1, 0], [0, 1], [2, 2]], V = [[10, 0], [0, 10], [5, 5]];
  test('softmax sums to one even for huge scores', () => {
    for (const s of [[0, 0, 0], [1000, 999, -1000], [-1000, -1001]]) expect(softmax(s).reduce((a, b) => a + b)).toBeCloseTo(1, 14);
    expect(softmax([1000, 999])[0]).toBeCloseTo(1 / (1 + Math.exp(-1)), 14);
  });
  test('scores divide by √d and each output is a weighted mean of V', () => {
    const { scores, weights, output } = attention(Q, K, V);
    expect(scores[0]).toEqual([1 / Math.SQRT2, 0, 2 / Math.SQRT2]);
    const e = scores[0]!.map(Math.exp), t = e.reduce((a, b) => a + b);
    e.forEach((x, j) => expect(weights[0]![j]).toBeCloseTo(x / t, 14));
    expect(output[0]![0]).toBeCloseTo(weights[0]![0]! * 10 + weights[0]![2]! * 5, 13);
    expect(attention(Q, K, V, { scaled: false }).scores[0]).toEqual([1, 0, 2]);
  });
  test('the causal mask gives later positions exactly zero weight', () => {
    const { weights } = attention(Q, K, V, { causal: true });
    expect(weights[0]).toEqual([1, 0, 0]);
    expect(weights[1]![2]).toBe(0);
    for (const row of weights) expect(row.reduce((a, b) => a + b)).toBeCloseTo(1, 14);
  });
});
