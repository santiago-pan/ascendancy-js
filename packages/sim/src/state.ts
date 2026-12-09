import { CONTENT, type DifficultyId, type SpeciesId } from "@game/content";
import { hasAbility } from "./diplomacy/relations";
import type { Proposal, Relation } from "./diplomacy/types";
import { foundColony } from "./colony/found";
import type { Colony } from "./colony/types";
import { generateGalaxy, placeHomes } from "./galaxy/generate";
import { GALAXY_SIZES } from "./galaxy/tables";
import type { Galaxy, GalaxySize, PlanetId, SystemId } from "./galaxy/types";
import { Rng, type RngState } from "./rng";
import { type EmpireModifiers, modifiersFor } from "./tech/modifiers";
import type { ResearchState } from "./tech/research";
import { explore } from "./ships/explore";
import { spawnFleet } from "./ships/fleet";
import type { Fleet, ShipDesign } from "./ships/types";
import type { Victory } from "./victory";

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

export const STATE_VERSION = 9;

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
  species: SpeciesId;
  /** Played by a person. Difficulty only ever favours computer empires. */
  human: boolean;
  /** Research points not yet spent; the research queue draws on this. */
  stockpile: EmpireStock;
  research: ResearchState;
  designs: ShipDesign[];
  /** Systems whose planets this empire has seen. Sorted. */
  explored: SystemId[];
  /** Counts fleets formed, for naming them. */
  fleetSerial: number;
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
  /** Sorted by id. */
  fleets: Fleet[];
  /** The next id for a design, fleet or ship. Ids are unique across the game. */
  nextId: number;
  /** Empires that have met, sorted by (a, b). */
  relations: Relation[];
  /** Treaties offered and not yet answered. */
  proposals: Proposal[];
  difficulty: DifficultyId;
  /** The game is decided on score at the end of this turn, if set. */
  turnLimit: number | null;
  /** Set once the game is won; no more turns are played after that. */
  victory: Victory | null;
}

export interface EmpireSetup {
  id: EmpireId;
  name: string;
  /** Chosen species; empires without one are given one, different from the others' while any are left. */
  species?: SpeciesId;
  /** Played by a person (default false). */
  human?: boolean;
}

export interface GameSetup {
  seed: string;
  galaxySize: GalaxySize;
  empires: EmpireSetup[];
  /** Default "fair". */
  difficulty?: DifficultyId;
  /** Default none. */
  turnLimit?: number | null;
}

export function createGame(setup: GameSetup): GameState {
  if (setup.empires.length === 0) throw new Error("createGame: at least one empire is required");
  const ids = new Set<string>();
  for (const e of setup.empires) {
    if (ids.has(e.id)) throw new Error(`createGame: duplicate empire id "${e.id}"`);
    ids.add(e.id);
  }

  const difficulty = setup.difficulty ?? "fair";
  if (!CONTENT.difficulty[difficulty]) throw new Error(`createGame: unknown difficulty "${difficulty}"`);
  const turnLimit = setup.turnLimit ?? null;
  if (turnLimit !== null && (!Number.isInteger(turnLimit) || turnLimit < 1)) {
    throw new Error(`createGame: bad turn limit ${turnLimit}`);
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
  const species = assignSpecies(sorted, rng.fork("species"));

  const empires: Empire[] = sorted.map((e, i) => ({
    id: e.id,
    name: e.name,
    species: species[i]!,
    human: e.human ?? false,
    stockpile: { research: 0, influence: 0 },
    research: { known: [], queue: [] },
    designs: [],
    explored: [],
    fleetSerial: 0,
    eliminated: false,
    homeSystemId: homes[i]!.systemId,
    homePlanetId: homes[i]!.planetId,
  }));

  const colonies = empires
    .map((e) => foundColony(setup.seed, galaxy.planets[e.homePlanetId]!, e.id, true))
    .sort((a, b) => a.planetId - b.planetId);

  const state: GameState = {
    version: STATE_VERSION,
    seed: setup.seed,
    turn: 1,
    rng: rng.getState(),
    galaxy,
    empires,
    colonies,
    fleets: [],
    nextId: 1,
    relations: [],
    proposals: [],
    difficulty,
    turnLimit,
    victory: null,
  };

  // Starting designs and ships, and the home system explored.
  const { startingDesigns, startingShips } = CONTENT.ships;
  for (const empire of empires) {
    for (const d of startingDesigns) {
      empire.designs.push({ id: state.nextId++, name: d.name, hull: d.hull, parts: [...d.parts] });
    }
    for (const index of startingShips) spawnFleet(state, empire, empire.homeSystemId, [empire.designs[index]!.id]);
    explore(empire, hasAbility(empire, "chartedCluster") ? galaxy.systems.map((s) => s.id) : [empire.homeSystemId]);
  }
  return state;
}

/** Species for each empire: its choice, or else one nobody has yet (any, once all are taken). */
function assignSpecies(empires: readonly EmpireSetup[], rng: Rng): SpeciesId[] {
  const all = Object.keys(CONTENT.species).sort();
  for (const e of empires) {
    if (e.species !== undefined && !CONTENT.species[e.species]) throw new Error(`createGame: unknown species "${e.species}"`);
  }
  const taken = new Set(empires.flatMap((e) => (e.species ? [e.species] : [])));
  let pool = rng.shuffle(all.filter((s) => !taken.has(s)));
  return empires.map((e) => {
    if (e.species) return e.species;
    if (pool.length === 0) pool = rng.shuffle(all);
    return pool.shift()!;
  });
}

/** Locale-independent string comparison, for deterministic sorting. */
export function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function findEmpire(state: GameState, id: EmpireId): Empire | undefined {
  return state.empires.find((e) => e.id === id);
}

/** The rule changes an empire's researched techs and its species give it. */
export function empireModifiers(empire: Empire): EmpireModifiers {
  return modifiersFor(empire.research.known, hasAbility(empire, "buildRough"));
}

export function findColony(state: GameState, planetId: PlanetId): Colony | undefined {
  return state.colonies.find((c) => c.planetId === planetId);
}
