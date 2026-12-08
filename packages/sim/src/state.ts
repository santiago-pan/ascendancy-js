import { foundColony } from "./colony/found";
import type { Colony } from "./colony/types";
import { generateGalaxy, placeHomes } from "./galaxy/generate";
import { GALAXY_SIZES } from "./galaxy/tables";
import type { Galaxy, GalaxySize, PlanetId, SystemId } from "./galaxy/types";
import { Rng, type RngState } from "./rng";
import { type EmpireModifiers, modifiersFor } from "./tech/modifiers";
import type { ResearchState } from "./tech/research";

export { RESOURCE_KEYS, type Resources, zeroResources } from "./resources";

/**
 * Game state is plain data: no classes, no functions, no Maps.
 * It must survive JSON.stringify / JSON.parse unchanged, which gives us
 * save/load and replay checksums for free.
 *
 * Collections that are iterated during turn resolution are arrays kept in a
 * stable order (sorted by id), so iteration order never depends on insertion
 * history.
 */

export const STATE_VERSION = 4;

export type EmpireId = string;

/**
 * Empire-wide stockpiles. Food and industry stay with the colony that made
 * them; research and influence pool at the empire level.
 */
export interface EmpireStock {
  research: number;
  influence: number;
}

export interface Empire {
  id: EmpireId;
  name: string;
  /** Research points not yet spent; the research queue draws on this. */
  stockpile: EmpireStock;
  research: ResearchState;
  eliminated: boolean;
  homeSystemId: SystemId;
  homePlanetId: PlanetId;
}

export interface GameState {
  version: number;
  seed: string;
  /** Turn number about to be played. Starts at 1. */
  turn: number;
  rng: RngState;
  galaxy: Galaxy;
  /** Sorted by id. */
  empires: Empire[];
  /** Sorted by planetId. */
  colonies: Colony[];
}

export interface EmpireSetup {
  id: EmpireId;
  name: string;
}

export interface GameSetup {
  seed: string;
  galaxySize: GalaxySize;
  empires: EmpireSetup[];
}

export function createGame(setup: GameSetup): GameState {
  if (setup.empires.length === 0) throw new Error("createGame: at least one empire is required");
  const ids = new Set<string>();
  for (const e of setup.empires) {
    if (ids.has(e.id)) throw new Error(`createGame: duplicate empire id "${e.id}"`);
    ids.add(e.id);
  }

  const maxEmpires = GALAXY_SIZES[setup.galaxySize].maxEmpires;
  if (setup.empires.length > maxEmpires) {
    throw new Error(`createGame: a ${setup.galaxySize} cluster supports at most ${maxEmpires} empires`);
  }

  // Each subsystem gets its own forked stream, so changes to one don't
  // reshuffle the others.
  const rng = Rng.fromSeed(setup.seed);
  const galaxy = generateGalaxy(rng.fork("galaxy"), setup.galaxySize);
  const sorted = [...setup.empires].sort((a, b) => compareIds(a.id, b.id));
  const homes = placeHomes(galaxy, rng.fork("homes"), sorted.length);

  const empires: Empire[] = sorted.map((e, i) => ({
    id: e.id,
    name: e.name,
    stockpile: { research: 0, influence: 0 },
    research: { known: [], queue: [] },
    eliminated: false,
    homeSystemId: homes[i]!.systemId,
    homePlanetId: homes[i]!.planetId,
  }));

  const colonies = empires
    .map((e) => foundColony(setup.seed, galaxy.planets[e.homePlanetId]!, e.id, true))
    .sort((a, b) => a.planetId - b.planetId);

  return {
    version: STATE_VERSION,
    seed: setup.seed,
    turn: 1,
    rng: rng.getState(),
    galaxy,
    empires,
    colonies,
  };
}

/** Locale-independent string comparison, for deterministic sorting. */
export function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function findEmpire(state: GameState, id: EmpireId): Empire | undefined {
  return state.empires.find((e) => e.id === id);
}

/** The rule changes an empire's researched techs give it. */
export function empireModifiers(empire: Empire): EmpireModifiers {
  return modifiersFor(empire.research.known);
}

export function findColony(state: GameState, planetId: PlanetId): Colony | undefined {
  return state.colonies.find((c) => c.planetId === planetId);
}
