/**
 * Seeded pseudo-random numbers (sfc32). State is four uint32 values, so a
 * generator can be stored in a checkpoint and resumed exactly.
 */
export type RngState = readonly [number, number, number, number];

export class Rng {
  private s: [number, number, number, number];

  constructor(state: RngState) {
    this.s = [state[0] >>> 0, state[1] >>> 0, state[2] >>> 0, state[3] >>> 0];
  }

  /**
   * Independent stream for one purpose. Noise, split, initial weights and
   * shuffling never share a stream, so changing one cannot shift another.
   */
  static stream(seed: number, label: string): Rng {
    const hash = hashString(`${label}:${seed >>> 0}`);
    const rng = new Rng([hash(), hash(), hash(), hash()]);
    for (let i = 0; i < 12; i++) rng.nextUint32();
    return rng;
  }

  get state(): RngState {
    return [...this.s];
  }

  nextUint32(): number {
    const s = this.s;
    const t = (((s[0] + s[1]) | 0) + s[3]) | 0;
    s[3] = (s[3] + 1) | 0;
    s[0] = s[1] ^ (s[1] >>> 9);
    s[1] = (s[2] + (s[2] << 3)) | 0;
    s[2] = (s[2] << 21) | (s[2] >>> 11);
    s[2] = (s[2] + t) | 0;
    for (let i = 0; i < 4; i++) s[i] = s[i]! >>> 0;
    return t >>> 0;
  }

  /** Uniform in [0, 1) with 53 random bits. */
  uniform(): number {
    const hi = this.nextUint32() >>> 5;
    const lo = this.nextUint32() >>> 6;
    return (hi * 67108864 + lo) / 9007199254740992;
  }

  between(lo: number, hi: number): number {
    return lo + (hi - lo) * this.uniform();
  }

  /** Standard normal. Discards the second Box–Muller value to stay stateless. */
  normal(): number {
    const u = 1 - this.uniform();
    const v = this.uniform();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  /** Integer in [0, n). */
  int(n: number): number {
    return Math.floor(this.uniform() * n);
  }

  /** In-place Fisher–Yates shuffle. */
  shuffle<T extends Uint32Array | number[]>(items: T): T {
    for (let i = items.length - 1; i > 0; i--) {
      const j = this.int(i + 1);
      const held = items[i]!;
      items[i] = items[j]!;
      items[j] = held;
    }
    return items;
  }
}

/** xmur3: turns a string into a stream of well-mixed uint32 seeds. */
function hashString(text: string): () => number {
  let h = 1779033703 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  };
}
