/**
 * Deterministic, serializable pseudo-random number generator.
 *
 * Algorithm: xoshiro128** (32-bit state words, period 2^128 - 1), seeded via
 * splitmix32 from a 32-bit hash of the seed string. All arithmetic is done on
 * uint32 via Math.imul and >>> 0, so results are identical on every JS engine.
 *
 * The generator's state is a plain tuple so it can live inside GameState and
 * round-trip through JSON. Never use Math.random() anywhere in the sim.
 */

export type RngState = readonly [number, number, number, number];

/** FNV-1a 32-bit hash of a string. Stable across platforms. */
export function hashString(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function splitmix32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x9e3779b9) >>> 0;
    let z = s;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
    return (z ^ (z >>> 16)) >>> 0;
  };
}

function rotl(x: number, k: number): number {
  return ((x << k) | (x >>> (32 - k))) >>> 0;
}

export function seedRng(seed: string | number): RngState {
  const next = splitmix32(typeof seed === "number" ? seed >>> 0 : hashString(seed));
  let state: [number, number, number, number] = [next(), next(), next(), next()];
  // xoshiro must never have an all-zero state.
  if (state.every((w) => w === 0)) state = [1, 0, 0, 0];
  return state;
}

export class Rng {
  private s0: number;
  private s1: number;
  private s2: number;
  private s3: number;

  private constructor(state: RngState) {
    [this.s0, this.s1, this.s2, this.s3] = state;
  }

  static fromSeed(seed: string | number): Rng {
    return new Rng(seedRng(seed));
  }

  static fromState(state: RngState): Rng {
    return new Rng(state);
  }

  /** Snapshot the current state, e.g. to store back into GameState. */
  getState(): RngState {
    return [this.s0, this.s1, this.s2, this.s3];
  }

  /** Next uniformly distributed uint32. */
  nextU32(): number {
    const result = Math.imul(rotl(Math.imul(this.s1, 5) >>> 0, 7), 9) >>> 0;
    const t = (this.s1 << 9) >>> 0;
    this.s2 = (this.s2 ^ this.s0) >>> 0;
    this.s3 = (this.s3 ^ this.s1) >>> 0;
    this.s1 = (this.s1 ^ this.s2) >>> 0;
    this.s0 = (this.s0 ^ this.s3) >>> 0;
    this.s2 = (this.s2 ^ t) >>> 0;
    this.s3 = rotl(this.s3, 11);
    return result;
  }

  /** Float in [0, 1). */
  nextFloat(): number {
    return this.nextU32() / 0x1_0000_0000;
  }

  /** Integer in [min, max], inclusive, without modulo bias. */
  int(min: number, max: number): number {
    if (!Number.isInteger(min) || !Number.isInteger(max) || max < min) {
      throw new RangeError(`Rng.int: invalid range [${min}, ${max}]`);
    }
    const range = max - min + 1;
    if (range > 0x1_0000_0000) throw new RangeError("Rng.int: range exceeds 2^32");
    // Rejection sampling to avoid bias.
    const limit = 0x1_0000_0000 - (0x1_0000_0000 % range);
    let x: number;
    do {
      x = this.nextU32();
    } while (x >= limit);
    return min + (x % range);
  }

  /** True with probability p. */
  chance(p: number): boolean {
    return this.nextFloat() < p;
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new RangeError("Rng.pick: empty array");
    return items[this.int(0, items.length - 1)] as T;
  }

  /** Fisher–Yates shuffle into a new array. */
  shuffle<T>(items: readonly T[]): T[] {
    const out = items.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = this.int(0, i);
      [out[i], out[j]] = [out[j] as T, out[i] as T];
    }
    return out;
  }

  /**
   * Derive an independent stream from this one, keyed by a label.
   * Use for subsystems (e.g. galaxy generation) so adding a random call in
   * one subsystem doesn't shift the numbers drawn by another.
   */
  fork(label: string): Rng {
    return Rng.fromSeed((this.nextU32() ^ hashString(label)) >>> 0);
  }
}
