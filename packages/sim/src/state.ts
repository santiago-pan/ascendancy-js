import { type RngState, seedRng } from "./rng";

/**
 * Game state is plain data: no classes, no functions, no Maps.
 * It must survive JSON.stringify / JSON.parse unchanged, which gives us
 * save/load and replay checksums for free.
 *
 * Collections that are iterated during turn resolution are arrays kept in a
 * stable order (sorted by id), so iteration order never depends on insertion
 * history.
 */

export const STATE_VERSION = 1;

export type EmpireId = string;

/** The four colony outputs from the design doc. */
export interface Resources {
  food: number;
  industry: number;
  research: number;
  influence: number;
}

export const RESOURCE_KEYS = ["food", "industry", "research", "influence"] as const satisfies readonly (keyof Resources)[];

export interface Empire {
  id: EmpireId;
  name: string;
  /** Accumulated stockpile. */
  stockpile: Resources;
  /**
   * Per-turn output. A placeholder until colonies exist (M3), when this will be
   * derived from planets instead of stored.
   */
  income: Resources;
  eliminated: boolean;
}

export interface GameState {
  version: number;
  seed: string;
  /** Turn number about to be played. Starts at 1. */
  turn: number;
  rng: RngState;
  /** Sorted by id. */
  empires: Empire[];
}

export interface EmpireSetup {
  id: EmpireId;
  name: string;
}

export interface GameSetup {
  seed: string;
  empires: EmpireSetup[];
}

export function zeroResources(): Resources {
  return { food: 0, industry: 0, research: 0, influence: 0 };
}

const STARTING_INCOME: Resources = { food: 5, industry: 3, research: 2, influence: 1 };

export function createGame(setup: GameSetup): GameState {
  if (setup.empires.length === 0) throw new Error("createGame: at least one empire is required");
  const ids = new Set<string>();
  for (const e of setup.empires) {
    if (ids.has(e.id)) throw new Error(`createGame: duplicate empire id "${e.id}"`);
    ids.add(e.id);
  }

  const empires: Empire[] = setup.empires
    .map((e) => ({
      id: e.id,
      name: e.name,
      stockpile: zeroResources(),
      income: { ...STARTING_INCOME },
      eliminated: false,
    }))
    .sort((a, b) => compareIds(a.id, b.id));

  return {
    version: STATE_VERSION,
    seed: setup.seed,
    turn: 1,
    rng: seedRng(setup.seed),
    empires,
  };
}

/** Locale-independent string comparison, for deterministic sorting. */
export function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function findEmpire(state: GameState, id: EmpireId): Empire | undefined {
  return state.empires.find((e) => e.id === id);
}
