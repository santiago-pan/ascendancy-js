import type { Galaxy, SystemId } from "../galaxy/types";
import type { Empire, GameState } from "../state";
import type { TurnEvent } from "../turn";
import { allies } from "../diplomacy/relations";
import { fleetStats, inTransit } from "./fleet";

/** Systems within `range` jumps of `from`, including it. */
export function systemsInRange(galaxy: Galaxy, from: SystemId, range: number): SystemId[] {
  const seen = new Set([from]);
  let frontier = [from];
  for (let hop = 0; hop < range; hop++) {
    const next: SystemId[] = [];
    for (const l of galaxy.lanes) {
      for (const [a, b] of [
        [l.a, l.b],
        [l.b, l.a],
      ] as const) {
        if (frontier.includes(a) && !seen.has(b)) {
          seen.add(b);
          next.push(b);
        }
      }
    }
    frontier = next;
  }
  return [...seen].sort((a, b) => a - b);
}

/** Mark systems explored for an empire (kept sorted), reporting the new ones. */
export function explore(empire: Empire, systems: readonly SystemId[], events?: TurnEvent[]): void {
  for (const s of systems) {
    if (empire.explored.includes(s)) continue;
    const at = empire.explored.findIndex((x) => x > s);
    empire.explored.splice(at === -1 ? empire.explored.length : at, 0, s);
    events?.push({ type: "SystemExplored", empireId: empire.id, systemId: s });
  }
}

/**
 * Systems an empire can see right now: where it has colonies, where its
 * fleets sit, and what their sensors reach; and the same for its allies.
 */
export function visibleSystems(state: GameState, empireId: string): Set<SystemId> {
  const seen = ownVision(state, empireId);
  for (const ally of allies(state, empireId)) for (const s of ownVision(state, ally)) seen.add(s);
  return seen;
}

function ownVision(state: GameState, empireId: string): Set<SystemId> {
  const seen = new Set<SystemId>();
  for (const c of state.colonies) if (c.empireId === empireId) seen.add(state.galaxy.planets[c.planetId]!.systemId);
  const empire = state.empires.find((e) => e.id === empireId);
  if (!empire) return seen;
  for (const f of state.fleets) {
    if (f.empireId !== empireId || inTransit(f)) continue;
    for (const s of systemsInRange(state.galaxy, f.systemId, fleetStats(empire, f).sensor)) seen.add(s);
  }
  return seen;
}
