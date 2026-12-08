import { type BuildingId, CONTENT } from "@game/content";
import { RESOURCE_KEYS, type Resources, addInto, zeroResources } from "../resources";
import { type EmpireModifiers, NO_MODIFIERS } from "../tech/modifiers";
import { neighbourIndexes } from "./hex";
import type { Colony, Tile } from "./types";

/** How one building's output is made up. Shown in the UI exactly as the sim computes it. */
export interface BuildingYield {
  base: Resources;
  terrain: Resources;
  adjacency: Resources;
  /** base + terrain + adjacency, never below zero. What it produces when staffed. */
  potential: Resources;
}

export interface TileYield extends BuildingYield {
  building: BuildingId;
  workers: number;
  staffed: boolean;
  /** potential if staffed, otherwise zero. */
  output: Resources;
}

export interface ColonyYield {
  /** Per tile; null where there's no building. */
  tiles: (TileYield | null)[];
  total: Resources;
  housing: number;
  /** Workers all buildings would need. */
  jobs: number;
  /** Population actually working. */
  employed: number;
  foodUpkeep: number;
  netFood: number;
  /** Food needed for the next population point. */
  growthCost: number;
}

export function building(id: BuildingId) {
  const b = CONTENT.buildings[id];
  if (!b) throw new Error(`unknown building "${id}"`);
  return b;
}

/** What a building on `index` would produce, given its terrain and neighbours. */
export function buildingYield(
  tiles: readonly Tile[],
  radius: number,
  index: number,
  id: BuildingId,
  mods: EmpireModifiers = NO_MODIFIERS,
): BuildingYield {
  const def = building(id);
  const tile = tiles[index]!;
  const base = addInto(zeroResources(), def.output);
  const techBonus = mods.output.get(id);
  if (techBonus) addInto(base, techBonus);

  const terrain = zeroResources();
  const bonus = CONTENT.terrain[tile.terrain].bonus;
  for (const k of RESOURCE_KEYS) if (base[k] > 0) terrain[k] += bonus[k] ?? 0;

  const adjacency = zeroResources();
  for (const n of neighbourIndexes(radius)[index]!) {
    const neighbour = tiles[n]!.building;
    if (neighbour === null) continue;
    for (const rule of def.adjacency) if (rule.neighbor === neighbour) addInto(adjacency, rule.bonus);
  }

  const potential = zeroResources();
  for (const k of RESOURCE_KEYS) potential[k] = Math.max(0, base[k] + terrain[k] + adjacency[k]);
  return { base, terrain, adjacency, potential };
}

export function growthCost(population: number): number {
  return CONTENT.colony.growthBase + CONTENT.colony.growthPerPop * population;
}

/**
 * Everything a colony produces this turn. Workers fill buildings by staffing
 * priority, then tile order; a building nobody staffs produces nothing.
 */
export function colonyYield(colony: Colony, mods: EmpireModifiers = NO_MODIFIERS): ColonyYield {
  const tiles: (TileYield | null)[] = colony.tiles.map((t, i) => {
    if (t.building === null) return null;
    const def = building(t.building);
    return {
      ...buildingYield(colony.tiles, colony.radius, i, t.building, mods),
      building: t.building,
      workers: def.workers,
      staffed: def.workers === 0,
      output: zeroResources(),
    };
  });

  const needWorkers = tiles
    .map((t, i) => ({ t, i }))
    .filter((x): x is { t: TileYield; i: number } => x.t !== null && x.t.workers > 0)
    .sort((a, b) => building(a.t.building).staffingPriority - building(b.t.building).staffingPriority || a.i - b.i);

  let free = colony.population;
  let jobs = 0;
  for (const { t } of needWorkers) {
    jobs += t.workers;
    if (t.workers <= free) {
      t.staffed = true;
      free -= t.workers;
    }
  }

  const total = zeroResources();
  let housing = 0;
  for (const t of tiles) {
    if (!t) continue;
    housing += building(t.building).housing + (mods.housing.get(t.building) ?? 0);
    if (t.staffed) {
      t.output = { ...t.potential };
      addInto(total, t.output);
    }
  }

  const foodUpkeep = colony.population * CONTENT.colony.foodPerPop;
  return {
    tiles,
    total,
    housing,
    jobs,
    employed: colony.population - free,
    foodUpkeep,
    netFood: total.food - foodUpkeep,
    growthCost: growthCost(colony.population),
  };
}

/** How the colony's totals would change if `id` were built on `index` now. For UI previews. */
export function placementDelta(
  colony: Colony,
  index: number,
  id: BuildingId,
  mods: EmpireModifiers = NO_MODIFIERS,
): { total: Resources; housing: number } {
  const before = colonyYield(colony, mods);
  const tiles = colony.tiles.map((t, i) => (i === index ? { ...t, building: id } : t));
  const after = colonyYield({ ...colony, tiles }, mods);
  const total = zeroResources();
  for (const k of RESOURCE_KEYS) total[k] = after.total[k] - before.total[k];
  return { total, housing: after.housing - before.housing };
}

/**
 * What placing `id` on `index` adds once it's staffed: its own output plus any
 * adjacency it gives its neighbours. Unlike placementDelta it ignores who would
 * have to stop working to staff it, which is what a build preview should show.
 */
export function placementGain(
  colony: Colony,
  index: number,
  id: BuildingId,
  mods: EmpireModifiers = NO_MODIFIERS,
): Resources {
  const tiles = colony.tiles.map((t, i) => (i === index ? { ...t, building: id } : t));
  const gain = { ...buildingYield(tiles, colony.radius, index, id, mods).potential };
  for (const n of neighbourIndexes(colony.radius)[index]!) {
    const neighbour = colony.tiles[n]!.building;
    if (neighbour === null) continue;
    const before = buildingYield(colony.tiles, colony.radius, n, neighbour, mods).potential;
    const after = buildingYield(tiles, colony.radius, n, neighbour, mods).potential;
    for (const k of RESOURCE_KEYS) gain[k] += after[k] - before[k];
  }
  return gain;
}

/** Population not working any building. */
export function freeWorkers(colony: Colony, mods: EmpireModifiers = NO_MODIFIERS): number {
  const y = colonyYield(colony, mods);
  return colony.population - y.employed;
}
