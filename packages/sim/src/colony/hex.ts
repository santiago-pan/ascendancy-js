/**
 * Hex-grid helpers for planet surfaces. Axial coordinates (q, r), pointy-top.
 * A surface of radius R holds every hex with |q|, |r|, |q + r| ≤ R, stored in
 * a fixed order (by r, then q), so a tile's index never changes.
 */

export interface Hex {
  q: number;
  r: number;
}

/** The six neighbour offsets, in a fixed order. */
export const HEX_DIRECTIONS: readonly Hex[] = [
  { q: 1, r: 0 },
  { q: 1, r: -1 },
  { q: 0, r: -1 },
  { q: -1, r: 0 },
  { q: -1, r: 1 },
  { q: 0, r: 1 },
];

export function hexCount(radius: number): number {
  return 3 * radius * (radius + 1) + 1;
}

export function hexesInRadius(radius: number): Hex[] {
  const out: Hex[] = [];
  for (let r = -radius; r <= radius; r++) {
    for (let q = -radius; q <= radius; q++) {
      if (Math.abs(q + r) <= radius) out.push({ q, r });
    }
  }
  return out;
}

export function hexDistance(a: Hex, b: Hex): number {
  return (Math.abs(a.q - b.q) + Math.abs(a.r - b.r) + Math.abs(a.q + a.r - b.q - b.r)) / 2;
}

const neighbourCache = new Map<number, number[][]>();

/** For each tile index, the indexes of its neighbours on a surface of this radius. */
export function neighbourIndexes(radius: number): readonly (readonly number[])[] {
  const cached = neighbourCache.get(radius);
  if (cached) return cached;
  const hexes = hexesInRadius(radius);
  const index = new Map(hexes.map((h, i) => [`${h.q},${h.r}`, i]));
  const result = hexes.map((h) =>
    HEX_DIRECTIONS.map((d) => index.get(`${h.q + d.q},${h.r + d.r}`)).filter((i): i is number => i !== undefined),
  );
  neighbourCache.set(radius, result);
  return result;
}

/** Tile index of an axial coordinate, or -1 if it's off the surface. */
export function hexIndex(radius: number, h: Hex): number {
  if (Math.abs(h.q) > radius || Math.abs(h.r) > radius || Math.abs(h.q + h.r) > radius) return -1;
  return hexesInRadius(radius).findIndex((x) => x.q === h.q && x.r === h.r);
}
