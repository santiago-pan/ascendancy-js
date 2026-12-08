import { type BuildingId, CONTENT, type TechId, type TerrainId } from "@game/content";
import { type Resources, addInto, zeroResources } from "../resources";

/** Everything an empire's researched techs change about the rules, gathered in one place. */
export interface EmpireModifiers {
  /** Added to the base output of every building of this kind. */
  output: ReadonlyMap<BuildingId, Resources>;
  /** Extra housing per building of this kind. */
  housing: ReadonlyMap<BuildingId, number>;
  /** Terrain made buildable by tech (in addition to what's buildable by default). */
  buildableTerrain: ReadonlySet<TerrainId>;
}

export const NO_MODIFIERS: EmpireModifiers = {
  output: new Map(),
  housing: new Map(),
  buildableTerrain: new Set(),
};

const cache = new Map<string, EmpireModifiers>();

/** Modifiers from a set of known techs. Pure and cached: the same techs always give the same result. */
export function modifiersFor(known: readonly TechId[]): EmpireModifiers {
  if (known.length === 0) return NO_MODIFIERS;
  const key = [...known].sort().join(",");
  const cached = cache.get(key);
  if (cached) return cached;

  const output = new Map<BuildingId, Resources>();
  const housing = new Map<BuildingId, number>();
  const buildableTerrain = new Set<TerrainId>();
  for (const id of known) {
    for (const e of CONTENT.techs[id]?.effects ?? []) {
      switch (e.type) {
        case "buildingOutput":
          output.set(e.building, addInto(output.get(e.building) ?? zeroResources(), e.bonus));
          break;
        case "buildingHousing":
          housing.set(e.building, (housing.get(e.building) ?? 0) + e.housing);
          break;
        case "terrainBuildable":
          buildableTerrain.add(e.terrain);
          break;
      }
    }
  }
  const mods = { output, housing, buildableTerrain };
  cache.set(key, mods);
  return mods;
}

export function isTerrainBuildable(terrain: TerrainId, mods: EmpireModifiers): boolean {
  return CONTENT.terrain[terrain].buildable || mods.buildableTerrain.has(terrain);
}
