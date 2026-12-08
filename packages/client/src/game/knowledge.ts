import {
  type Colony,
  type Empire,
  type Fleet,
  type GameState,
  type PlanetId,
  type SystemId,
  fleetStats,
  laneLengths,
  laneLength,
  planRoute,
  travelTurns,
  visibleSystems,
} from "@game/sim";
import { empireColor } from "../render/palette";
import { PLAYER_ID } from "./player";

/*
 * What the player knows. The sim keeps the whole truth; the client only shows
 * what the player's empire has explored or can currently see.
 */

export function player(game: GameState): Empire {
  return game.empires.find((e) => e.id === PLAYER_ID)!;
}

export function colorOf(game: GameState, empireId: string): number {
  return empireColor(Math.max(0, game.empires.findIndex((e) => e.id === empireId)));
}

export function empireName(game: GameState, empireId: string): string {
  return game.empires.find((e) => e.id === empireId)?.name ?? empireId;
}

export function explored(game: GameState): Set<SystemId> {
  return new Set(player(game).explored);
}

export function isExplored(game: GameState, systemId: SystemId): boolean {
  return player(game).explored.includes(systemId);
}

/** Colonies the player knows about: their own, and any in explored systems. */
export function knownColonies(game: GameState): Colony[] {
  const seen = explored(game);
  return game.colonies.filter(
    (c) => c.empireId === PLAYER_ID || seen.has(game.galaxy.planets[c.planetId]!.systemId),
  );
}

export function knownColony(game: GameState, planetId: PlanetId): Colony | undefined {
  return knownColonies(game).find((c) => c.planetId === planetId);
}

/** The colour to ring each system in: the player's if they have a colony there, else the first known settler's. */
export function systemOwners(game: GameState): Map<SystemId, number> {
  const owners = new Map<SystemId, { empireId: string; color: number }>();
  for (const c of knownColonies(game)) {
    const systemId = game.galaxy.planets[c.planetId]!.systemId;
    const current = owners.get(systemId);
    if (!current || (c.empireId === PLAYER_ID && current.empireId !== PLAYER_ID)) {
      owners.set(systemId, { empireId: c.empireId, color: colorOf(game, c.empireId) });
    }
  }
  return new Map([...owners].map(([k, v]) => [k, v.color]));
}

/** The player's fleets, and other empires' fleets in systems the player can see. */
export function knownFleets(game: GameState): Fleet[] {
  const visible = visibleSystems(game, PLAYER_ID);
  return game.fleets.filter(
    (f) => f.empireId === PLAYER_ID || visible.has(f.systemId) || (f.route[0] !== undefined && visible.has(f.route[0])),
  );
}

export function myFleets(game: GameState): Fleet[] {
  return game.fleets.filter((f) => f.empireId === PLAYER_ID);
}

/** Where a fleet is drawn: at its system, or a fraction of the way along its current lane. */
export function fleetPosition(game: GameState, fleet: Fleet): { systemId: SystemId; next: SystemId | null; t: number } {
  const next = fleet.route[0] ?? null;
  if (next === null || fleet.progress === 0) return { systemId: fleet.systemId, next, t: 0 };
  const length = laneLength(laneLengths(game.galaxy), fleet.systemId, next) ?? 1;
  return { systemId: fleet.systemId, next, t: fleet.progress / length };
}

export function fleetSpeed(game: GameState, fleet: Fleet): number {
  const owner = game.empires.find((e) => e.id === fleet.empireId)!;
  return fleetStats(owner, fleet).speed;
}

/** Turns left on the fleet's current route. */
export function fleetEta(game: GameState, fleet: Fleet): number {
  return travelTurns(game.galaxy, fleet, fleetSpeed(game, fleet));
}

/** The route and travel time if this fleet were sent to `to`. */
export function routeTo(game: GameState, fleet: Fleet, to: SystemId): { route: SystemId[]; turns: number } | null {
  const route = planRoute(game, fleet, to);
  if (route === null) return null;
  return { route, turns: travelTurns(game.galaxy, { ...fleet, route }, fleetSpeed(game, fleet)) };
}

export function turnsText(turns: number): string {
  if (!Number.isFinite(turns)) return "never (no drive)";
  return `${turns} turn${turns === 1 ? "" : "s"}`;
}
