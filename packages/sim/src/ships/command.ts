import { CONTENT } from "@game/content";
import type { EmpireId, GameState } from "../state";

/**
 * How many ships an empire can field: a base, plus what its shipyards, dry
 * docks and other command buildings add. Ships in service and ships queued
 * both count against it, so a full navy can't be outbuilt.
 */
export function commandLimit(state: GameState, empireId: EmpireId): number {
  let limit = CONTENT.ships.baseCommand;
  for (const colony of state.colonies) {
    if (colony.empireId !== empireId) continue;
    for (const tile of colony.tiles) if (tile.building) limit += CONTENT.buildings[tile.building]?.command ?? 0;
  }
  return limit;
}

/** Ships the empire has in service. */
export function shipsInService(state: GameState, empireId: EmpireId): number {
  let n = 0;
  for (const f of state.fleets) if (f.empireId === empireId) n += f.ships.length;
  return n;
}

/** Ships waiting in the empire's construction queues. */
export function shipsQueued(state: GameState, empireId: EmpireId): number {
  let n = 0;
  for (const c of state.colonies) if (c.empireId === empireId) n += c.queue.filter((q) => q.kind === "ship").length;
  return n;
}

/** Room left for more ships, counting those already queued. */
export function commandRoom(state: GameState, empireId: EmpireId): number {
  return commandLimit(state, empireId) - shipsInService(state, empireId) - shipsQueued(state, empireId);
}
