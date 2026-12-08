import { CONTENT } from "@game/content";
import type { Planet } from "../galaxy/types";
import { hexIndex } from "./hex";
import { generateSurface, surfaceRadius } from "./surface";
import type { Colony, Tile } from "./types";

function place(tiles: Tile[], index: number, building: string): void {
  const tile = tiles[index];
  if (!tile) return;
  if (!CONTENT.terrain[tile.terrain].buildable) tile.terrain = "plain";
  tile.building = building;
}

/** Settle a planet: its surface, a core on the centre tile, and for homeworlds a starting layout. */
export function foundColony(seed: string, planet: Planet, empireId: string, homeworld: boolean): Colony {
  const tiles = generateSurface(seed, planet);
  if (!tiles) throw new Error(`foundColony: ${planet.name} can't be settled`);
  const radius = surfaceRadius(planet);
  const rules = CONTENT.colony;

  place(tiles, hexIndex(radius, { q: 0, r: 0 }), rules.coreBuilding);
  if (homeworld) {
    for (const s of rules.homeworldLayout) place(tiles, hexIndex(radius, s), s.building);
  }

  return {
    planetId: planet.id,
    empireId,
    population: homeworld ? rules.startingPopulation : rules.minPopulation,
    foodStore: 0,
    radius,
    tiles,
    queue: [],
    progress: 0,
  };
}
