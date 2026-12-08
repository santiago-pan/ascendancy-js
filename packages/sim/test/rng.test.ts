import { describe, expect, it } from "vitest";
import { Rng, hashString, seedRng } from "../src/rng";

describe("Rng", () => {
  it("produces the same sequence for the same seed", () => {
    const a = Rng.fromSeed("alpha");
    const b = Rng.fromSeed("alpha");
    const seqA = Array.from({ length: 100 }, () => a.nextU32());
    const seqB = Array.from({ length: 100 }, () => b.nextU32());
    expect(seqA).toEqual(seqB);
  });

  it("produces different sequences for different seeds", () => {
    const a = Rng.fromSeed("alpha");
    const b = Rng.fromSeed("beta");
    expect(a.nextU32()).not.toBe(b.nextU32());
  });

  it("is pinned to known output, so engine or refactor drift is caught", () => {
    // If this fails, every saved game and replay would change. Only update it on purpose.
    const r = Rng.fromSeed("pinned");
    expect(Array.from({ length: 4 }, () => r.nextU32())).toMatchInlineSnapshot(`
      [
        4008947111,
        2703072921,
        2502544645,
        1881695281,
      ]
    `);
    expect(hashString("pinned")).toMatchInlineSnapshot(`1399832719`);
  });

  it("resumes exactly from a saved state (JSON round trip)", () => {
    const r = Rng.fromSeed(42);
    for (let i = 0; i < 10; i++) r.nextU32();
    const saved = JSON.parse(JSON.stringify(r.getState()));
    const resumed = Rng.fromState(saved);
    expect(Array.from({ length: 20 }, () => resumed.nextU32())).toEqual(
      Array.from({ length: 20 }, () => r.nextU32()),
    );
  });

  it("never seeds an all-zero state", () => {
    for (let s = 0; s < 1000; s++) expect(seedRng(s).some((w) => w !== 0)).toBe(true);
  });

  it("keeps int() within inclusive bounds and hits every value", () => {
    const r = Rng.fromSeed("bounds");
    const seen = new Set<number>();
    for (let i = 0; i < 5000; i++) {
      const v = r.int(-3, 3);
      expect(v).toBeGreaterThanOrEqual(-3);
      expect(v).toBeLessThanOrEqual(3);
      seen.add(v);
    }
    expect(seen.size).toBe(7);
  });

  it("is roughly uniform", () => {
    const r = Rng.fromSeed("uniform");
    const buckets = new Array<number>(10).fill(0);
    const n = 100_000;
    for (let i = 0; i < n; i++) buckets[Math.floor(r.nextFloat() * 10)]! += 1;
    for (const count of buckets) expect(Math.abs(count - n / 10)).toBeLessThan(n / 100);
  });

  it("rejects invalid ranges", () => {
    const r = Rng.fromSeed(1);
    expect(() => r.int(5, 4)).toThrow(RangeError);
    expect(() => r.int(0.5, 4)).toThrow(RangeError);
    expect(() => r.pick([])).toThrow(RangeError);
  });

  it("shuffle returns a permutation without touching the input", () => {
    const input = [1, 2, 3, 4, 5, 6, 7, 8];
    const out = Rng.fromSeed("shuffle").shuffle(input);
    expect(input).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect([...out].sort((a, b) => a - b)).toEqual(input);
  });

  it("fork gives independent, reproducible streams", () => {
    const a = Rng.fromSeed("root").fork("galaxy");
    const b = Rng.fromSeed("root").fork("galaxy");
    const c = Rng.fromSeed("root").fork("names");
    const first = a.nextU32();
    expect(b.nextU32()).toBe(first);
    expect(c.nextU32()).not.toBe(first);
  });
});
