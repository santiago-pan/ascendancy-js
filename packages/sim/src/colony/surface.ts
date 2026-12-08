import { CONTENT } from "@game/content";
import type { Planet } from "../galaxy/types";
import { Rng } from "../rng";
import { hexesInRadius } from "./hex";
import type { Tile } from "./types";

function weightedPick<T>(rng: Rng, table: readonly (readonly [T, number])[]): T {
  let total = 0;
  for (const [, w] of table) total += w;
  let roll = rng.int(1, total);
  for (const [item, w] of table) {
    roll -= w;
    if (roll <= 0) return item;
  }
  throw new Error("weightedPick: empty table");
}

export function canSettle(planet: Planet): boolean {
  return CONTENT.surfaces.terrainByKind[planet.kind] !== undefined;
}

export function surfaceRadius(planet: Planet): number {
  return CONTENT.surfaces.radiusBySize[planet.size];
}

/**
 * A planet's surface, derived from the game seed and planet id alone. Pure: the
 * client can preview any planet without it being stored in the game state.
 * Returns null for planets that can't be settled (gas giants).
 */
export function generateSurface(seed: string, planet: Planet): Tile[] | null {
  const table = CONTENT.surfaces.terrainByKind[planet.kind];
  if (!table) return null;
  const rng = Rng.fromSeed(`${seed}/surface/${planet.id}`);
  return hexesInRadius(surfaceRadius(planet)).map(({ q, r }) => ({
    q,
    r,
    terrain: weightedPick(rng, table),
    building: null,
  }));
}
