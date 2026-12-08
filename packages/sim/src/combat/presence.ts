import type { SystemId } from "../galaxy/types";
import { fleetStats } from "../ships/fleet";
import type { GameState } from "../state";
import { hostile } from "./battle";
import { colonyDefense } from "./defense";

/** Armed ships hostile to `empireId` sitting in a system (not passing along a lane). */
export function hostileArmedFleets(state: GameState, empireId: string, systemId: SystemId): boolean {
  return state.fleets.some((f) => {
    if (f.systemId !== systemId || f.progress !== 0 || !hostile(f.empireId, empireId)) return false;
    const owner = state.empires.find((e) => e.id === f.empireId);
    return !!owner && !owner.eliminated && fleetStats(owner, f).attack > 0;
  });
}

/** Anything hostile to `empireId` in a system that would open fire: armed ships, or colonies with guns. */
export function hostileArmedPresence(state: GameState, empireId: string, systemId: SystemId): boolean {
  if (hostileArmedFleets(state, empireId, systemId)) return true;
  return state.colonies.some(
    (c) =>
      hostile(c.empireId, empireId) &&
      state.galaxy.planets[c.planetId]!.systemId === systemId &&
      colonyDefense(c).attack > 0,
  );
}
