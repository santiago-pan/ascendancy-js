import { CONTENT } from "@game/content";
import type { Stance } from "../src/diplomacy/types";
import { addRelation, findRelation } from "../src/diplomacy/relations";
import { spawnFleet } from "../src/ships/fleet";
import type { Fleet } from "../src/ships/types";
import { type Empire, type GameState, createGame } from "../src/state";

/** A small game with these empires and species, in this order of ids, each with a lane scout and colony ship at home. */
export function gameWith(species: Record<string, string>, seed = "diplomacy-tests"): GameState {
  return withLaneShips(
    createGame({
      seed,
      galaxySize: "small",
      empires: Object.entries(species).map(([id, s]) => ({ id, name: id.toUpperCase(), species: s })),
    }),
  );
}

export const empire = (s: GameState, id: string): Empire => s.empires.find((e) => e.id === id)!;

/** Make two empires known to each other, standing as given. */
export function relate(s: GameState, x: string, y: string, stance: Stance): void {
  const r = findRelation(s, x, y);
  if (r) {
    r.stance = stance;
    r.since = s.turn;
  }
  else addRelation(s, { a: x < y ? x : y, b: x < y ? y : x, met: s.turn, since: s.turn, stance, trade: false, research: false, attitude: [0, 0] });
}

/** Give an empire a design (skipping research) and a fleet of it at a system. */
export function arm(s: GameState, id: string, name: string, hull: string, parts: string[], count: number, at: number): Fleet {
  const e = empire(s, id);
  let design = e.designs.find((d) => d.name === name);
  if (!design) {
    design = { id: s.nextId++, name, hull, parts };
    e.designs.push(design);
  }
  return spawnFleet(s, e, at, Array.from({ length: count }, () => design.id));
}

/**
 * Lane-capable ships for tests about travel between systems, which empires no
 * longer start with: a Pathfinder scout and a Wayfarer colony ship at each home.
 */
export function withLaneShips(s: GameState): GameState {
  for (const e of s.empires) {
    arm(s, e.id, "Pathfinder", "hull_small", ["ion_drive", "ion_drive"], 1, e.homeSystemId);
    arm(s, e.id, "Wayfarer", "hull_small", ["ion_drive", "colony_pod"], 1, e.homeSystemId);
  }
  return s;
}

export const picket = (s: GameState, id: string, count: number, at: number) =>
  arm(s, id, "Gunship", "hull_small", ["ion_drive", "pulse_laser", "pulse_laser"], count, at);
export const troopers = (s: GameState, id: string, count: number, at: number) =>
  arm(s, id, "Lander", "hull_small", ["ion_drive", "troop_bay", "troop_bay"], count, at);

/** Put a battery on a colony's first free buildable tile. */
export function addBattery(s: GameState, planetId: number): void {
  const colony = s.colonies.find((c) => c.planetId === planetId)!;
  const tile = colony.tiles.find((t) => t.building === null && CONTENT.terrain[t.terrain].buildable)!;
  tile.building = "battery";
}
