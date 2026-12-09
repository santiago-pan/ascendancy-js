import type { PlanetId, SystemId } from "../galaxy/types";
import type { Empire, GameState } from "../state";
import { type DesignStats, designStats } from "./design";
import { type Position, shortestPath } from "./route";
import type { DesignId, Fleet, FleetId, Ship, ShipDesign } from "./types";

export function findFleet(state: GameState, id: FleetId): Fleet | undefined {
  return state.fleets.find((f) => f.id === id);
}

export function findDesign(empire: Empire, id: DesignId): ShipDesign | undefined {
  return empire.designs.find((d) => d.id === id);
}

export function shipStats(empire: Empire, ship: Ship): DesignStats {
  const design = findDesign(empire, ship.design);
  if (!design) throw new Error(`empire "${empire.id}" has no design ${ship.design}`);
  return designStats(design);
}

export interface FleetStats {
  /** The slowest ship's speed. */
  speed: number;
  attack: number;
  /** Troops carried, and the ships carrying them. */
  troops: number;
  troopShips: Ship[];
  /** Ships able to found a colony, lowest id first. */
  colonizers: Ship[];
  /** The longest sensor range aboard, in jumps. */
  sensor: number;
}

export function fleetStats(empire: Empire, fleet: Fleet): FleetStats {
  const stats: FleetStats = { speed: Infinity, attack: 0, troops: 0, troopShips: [], colonizers: [], sensor: 0 };
  for (const ship of fleet.ships) {
    const s = shipStats(empire, ship);
    stats.speed = Math.min(stats.speed, s.speed);
    stats.attack += s.attack;
    stats.sensor = Math.max(stats.sensor, s.sensor);
    if (s.colonize > 0) stats.colonizers.push(ship);
    if (s.troops > 0) {
      stats.troops += s.troops;
      stats.troopShips.push(ship);
    }
  }
  if (stats.speed === Infinity) stats.speed = 0;
  return stats;
}

export const inTransit = (fleet: Position): boolean => fleet.progress > 0;
export const isStationary = (fleet: Position): boolean => fleet.progress === 0 && fleet.route.length === 0;

/**
 * The route a fleet would take to `to`. A fleet already on a lane finishes
 * that lane first. An empty route means "hold position".
 */
export function planRoute(state: GameState, fleet: Position, to: SystemId): SystemId[] | null {
  if (!inTransit(fleet)) return shortestPath(state.galaxy, fleet.systemId, to);
  const next = fleet.route[0]!;
  const rest = shortestPath(state.galaxy, next, to);
  return rest === null ? null : [next, ...rest];
}

/** Take the next id from the game-wide counter. */
export function nextId(state: GameState): number {
  return state.nextId++;
}

/** Make a new fleet of new ships, named after the first ship's design. Appended, so fleets stay sorted by id. */
export function spawnFleet(
  state: GameState,
  empire: Empire,
  systemId: SystemId,
  designs: readonly DesignId[],
  orbit: PlanetId | null = null,
): Fleet {
  const fleet: Fleet = {
    id: nextId(state),
    empireId: empire.id,
    name: fleetName(empire, designs[0]!),
    systemId,
    route: [],
    progress: 0,
    orbit,
    bound: null,
    colonize: null,
    invade: null,
    ships: designs.map((design) => ({ id: nextId(state), design, damage: 0 })),
  };
  state.fleets.push(fleet);
  return fleet;
}

export function fleetName(empire: Empire, design: DesignId): string {
  empire.fleetSerial += 1;
  return `${findDesign(empire, design)?.name ?? "Fleet"} ${empire.fleetSerial}`;
}

export function removeFleet(state: GameState, id: FleetId): void {
  const i = state.fleets.findIndex((f) => f.id === id);
  if (i !== -1) state.fleets.splice(i, 1);
}
