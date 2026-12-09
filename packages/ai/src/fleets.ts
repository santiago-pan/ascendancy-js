import {
  type Fleet,
  type PlanetId,
  type SystemId,
  canSettle,
  colonyDefense,
  designStats,
  findColony,
  findDesign,
  isStationary,
  fleetStats,
  planRoute,
} from "@game/sim";
import { CONTENT } from "@game/content";
import { type Ai, destination, issue, knownEnemyColonies, knownForeignColonies, myColonies, myFleets, systemOf, visibleEnemyFleets } from "./context";
import { type Role, bestDesign, roleOf } from "./designs";
import { pathAvoiding, planetValue } from "./map";

/** A fleet's job: by what its ships are for. Anything armed or carrying troops is part of the army. */
export type FleetKind = "scout" | "settler" | "army";

export function fleetKind(ai: Ai, fleet: Fleet): FleetKind {
  const roles = new Set<Role | null>(fleet.ships.map((s) => roleOf(designStats(findDesign(ai.empire, s.design)!))));
  if (roles.has("settler")) return "settler";
  if (roles.has("warship") || roles.has("lander")) return "army";
  return "scout";
}

/** Systems an unarmed ship shouldn't enter: enemy guns, or enemy warships the empire can see. */
export function dangerousSystems(ai: Ai): Set<SystemId> {
  const out = new Set<SystemId>();
  for (const c of knownEnemyColonies(ai)) if (colonyDefense(c).attack > 0) out.add(systemOf(ai, c));
  for (const f of visibleEnemyFleets(ai)) {
    const owner = ai.state.empires.find((e) => e.id === f.empireId)!;
    if (fleetStats(owner, f).attack > 0) out.add(f.systemId);
  }
  return out;
}

const sameRoute = (a: readonly SystemId[], b: readonly SystemId[]) => a.length === b.length && a.every((s, i) => s === b[i]);

/**
 * Send a fleet towards `to` without entering any of the `avoid` systems on
 * the way. The move ordered is the shortest route when that's safe, otherwise
 * the furthest stop along a safe detour that the shortest route reaches
 * directly; the fleet carries on from there next turn. Fleets already on a lane
 * are simply redirected. Returns false if there's no safe way.
 */
export function moveSafely(ai: Ai, fleet: Fleet, to: SystemId, avoid: ReadonlySet<SystemId>): boolean {
  if (destination(fleet) === to && (fleet.route.length > 0 || fleet.systemId === to)) return true;
  const direct = planRoute(ai.state, fleet, to);
  if (direct === null) return false;
  if (fleet.progress > 0 || !direct.slice(0, -1).some((s) => avoid.has(s))) {
    return issue(ai, { type: "MoveFleet", fleetId: fleet.id, to });
  }
  const safe = pathAvoiding(ai.state.galaxy, fleet.systemId, to, avoid);
  if (!safe) return false;
  for (let i = safe.length - 1; i >= 0; i--) {
    const leg = planRoute(ai.state, fleet, safe[i]!);
    if (leg && sameRoute(leg, safe.slice(0, i + 1))) return issue(ai, { type: "MoveFleet", fleetId: fleet.id, to: safe[i]! });
  }
  return false;
}

/** Send idle scouts to the nearest unexplored systems no other scout is heading for. Returns how many systems are left to explore. */
export function planScouts(ai: Ai): number {
  const n = ai.state.galaxy.systems.length;
  const home = ai.distances(ai.empire.homeSystemId);
  const unexplored = Array.from({ length: n }, (_, s) => s).filter((s) => !ai.explored.has(s) && home[s]! < Infinity);
  const scouts = myFleets(ai).filter((f) => fleetKind(ai, f) === "scout");
  const danger = dangerousSystems(ai);
  const claimed = new Set<SystemId>();
  const idle: Fleet[] = [];
  for (const f of scouts) {
    if (f.route.length > 0 && !ai.explored.has(destination(f))) claimed.add(destination(f));
    else idle.push(f);
  }
  for (const f of idle) {
    const dist = ai.distances(f.systemId);
    let best = -1;
    for (const s of unexplored) if (!claimed.has(s) && (best === -1 || dist[s]! < dist[best]!)) best = s;
    if (best === -1) break;
    claimed.add(best);
    moveSafely(ai, f, best, danger);
  }
  return unexplored.length;
}

interface Candidate {
  planetId: PlanetId;
  systemId: SystemId;
  value: number;
}

/**
 * Colony ships: settle the best free planet in reach, trading its value against
 * travel time. Ships already on their way keep going while their target system
 * still has a free planet for them. Returns the colony ships the empire has and
 * how many planets in reach none of them is claiming.
 */
export function planSettlers(ai: Ai): { ships: number; unclaimed: number } {
  const range = CONTENT.ai.planning.settleRange;
  const colonySystems = [...new Set(myColonies(ai).map((c) => systemOf(ai, c)))];
  // Without a colony ship that can cross the lanes, only planets in systems it already holds are in reach.
  const design = bestDesign(ai, "settler", true);
  const crossLanes = !!design && designStats(design).speed > 0;
  const reach = (s: SystemId) => Math.min(...colonySystems.map((c) => ai.hops(c)[s]!).filter((h) => h >= 0));
  const danger = dangerousSystems(ai);
  // Settling beside another empire means its guns and ours trading fire every turn.
  const contested = new Set(knownForeignColonies(ai).map((c) => systemOf(ai, c)));

  const candidates: Candidate[] = [];
  for (const systemId of ai.explored) {
    if (danger.has(systemId) || contested.has(systemId) || !(reach(systemId) <= range)) continue;
    if (!crossLanes && !colonySystems.includes(systemId)) continue;
    for (const planetId of ai.state.galaxy.systems[systemId]!.planetIds) {
      const planet = ai.state.galaxy.planets[planetId]!;
      if (!canSettle(planet, ai.empire) || findColony(ai.state, planetId)) continue;
      candidates.push({ planetId, systemId, value: planetValue(ai.state.seed, planet) });
    }
  }
  candidates.sort((a, b) => b.value - a.value || a.planetId - b.planetId);
  const claimed = new Set<PlanetId>();
  const bestIn = (systemId: SystemId) => candidates.find((c) => c.systemId === systemId && !claimed.has(c.planetId));

  const settlers = myFleets(ai).filter((f) => fleetKind(ai, f) === "settler");
  const idle: Fleet[] = [];
  for (const f of settlers) {
    const target = f.route.length > 0 ? bestIn(destination(f)) : undefined;
    if (target) claimed.add(target.planetId);
    else idle.push(f);
  }

  for (const f of idle) {
    const speed = fleetStats(ai.empire, f).speed;
    const dist = ai.distances(f.systemId);
    // A colony ship without a lane drive settles in its own system or nowhere.
    const ranked = candidates
      .filter((c) => !claimed.has(c.planetId) && (speed > 0 || c.systemId === f.systemId))
      .map((c) => ({ c, score: c.value / (3 + (speed > 0 ? Math.ceil(dist[c.systemId]! / speed) : 0)) }))
      .sort((a, b) => b.score - a.score || a.c.planetId - b.c.planetId);
    // The best few that can be reached without passing enemy guns.
    for (const { c } of ranked.slice(0, 5)) {
      if (c.systemId === f.systemId && isStationary(f)) {
        issue(ai, { type: "Colonize", fleetId: f.id, planetId: c.planetId });
      } else if (!moveSafely(ai, f, c.systemId, danger)) {
        continue;
      }
      claimed.add(c.planetId);
      break;
    }
  }
  const ships = settlers.reduce((n, f) => n + fleetStats(ai.empire, f).colonizers.length, 0);
  return { ships, unclaimed: candidates.filter((c) => !claimed.has(c.planetId)).length };
}
