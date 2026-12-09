import { canSettle } from "../colony/surface";
import { foundColony } from "../colony/found";
import type { PlanetId } from "../galaxy/types";
import { hasAbility } from "../diplomacy/relations";
import { compareIds, findColony, findEmpire } from "../state";
import type { Phase } from "../turn";
import { explore, systemsInRange } from "./explore";
import { fleetStats, isStationary, removeFleet } from "./fleet";
import { hostileArmedPresence } from "../combat/presence";
import { advance, laneLengths } from "./route";
import type { Fleet } from "./types";

/**
 * Colonization: fleets in orbit of the planet they were ordered to settle do
 * so. Fleets still flying there keep the order for next turn. If several
 * empires claim the same planet on the same turn, the turn's RNG picks one;
 * the rest keep their ships.
 */
export const colonizationPhase: Phase = (draft, ctx) => {
  const claims = new Map<PlanetId, Fleet[]>();
  for (const fleet of draft.fleets) {
    if (fleet.colonize === null) continue;
    if (fleet.bound === fleet.colonize && fleet.orbit !== fleet.colonize) continue;
    const list = claims.get(fleet.colonize) ?? [];
    list.push(fleet);
    claims.set(fleet.colonize, list);
    fleet.colonize = null;
  }

  for (const planetId of [...claims.keys()].sort((a, b) => a - b)) {
    const planet = draft.galaxy.planets[planetId]!;
    const fail = (f: Fleet, reason: string) =>
      ctx.events.push({ type: "ColonizeFailed", empireId: f.empireId, fleetId: f.id, planetId, reason });

    // One claim per empire (its lowest fleet id), only from fleets still able to make it.
    const byEmpire = new Map<string, { fleet: Fleet; ship: number }>();
    for (const fleet of claims.get(planetId)!) {
      const empire = findEmpire(draft, fleet.empireId);
      const colonizer = empire && !empire.eliminated ? fleetStats(empire, fleet).colonizers[0] : undefined;
      if (!colonizer || !isStationary(fleet) || fleet.systemId !== planet.systemId || fleet.orbit !== planetId) {
        fail(fleet, "the fleet can't settle it");
      }
      else if (findColony(draft, planetId) || !canSettle(planet, empire)) fail(fleet, "the planet can't be settled");
      else if (byEmpire.has(fleet.empireId)) fail(fleet, "another of your fleets is settling it");
      else byEmpire.set(fleet.empireId, { fleet, ship: colonizer.id });
    }
    if (byEmpire.size === 0) continue;

    const empires = [...byEmpire.keys()].sort(compareIds);
    const winner = empires.length === 1 ? empires[0]! : ctx.rng.pick(empires);
    for (const id of empires) if (id !== winner) fail(byEmpire.get(id)!.fleet, "another empire settled it first");

    const { fleet, ship } = byEmpire.get(winner)!;
    fleet.ships = fleet.ships.filter((s) => s.id !== ship);
    if (fleet.ships.length === 0) removeFleet(draft, fleet.id);
    const colony = foundColony(draft.seed, planet, winner, false);
    const at = draft.colonies.findIndex((c) => c.planetId > planetId);
    draft.colonies.splice(at === -1 ? draft.colonies.length : at, 0, colony);
    ctx.events.push({ type: "ColonyFounded", empireId: winner, planetId, fleetId: fleet.id });
  }
};

/**
 * Movement: fleets flying to a planet in their system reach its orbit. Every
 * fleet with a route travels its speed along it, exploring each system it
 * reaches, and waits at the edge of the system where it stops. Entering a
 * system held by armed enemies stops it there for the turn, so it has to fight
 * its way through.
 */
export const movementPhase: Phase = (draft, ctx) => {
  const lengths = laneLengths(draft.galaxy);
  for (const fleet of draft.fleets) {
    if (fleet.bound !== null && isStationary(fleet)) {
      fleet.orbit = fleet.bound;
      fleet.bound = null;
    }
    if (fleet.route.length === 0) continue;
    const empire = findEmpire(draft, fleet.empireId);
    if (!empire || empire.eliminated) continue;
    fleet.orbit = null;
    fleet.bound = null;
    const { speed, sensor } = fleetStats(empire, fleet);
    const phasing = hasAbility(empire, "phaseDrives");
    let blockaded = false;
    advance(lengths, fleet, speed, (system) => {
      explore(empire, systemsInRange(draft.galaxy, system, sensor), ctx.events);
      blockaded = !phasing && fleet.route.length > 0 && hostileArmedPresence(draft, fleet.empireId, system);
      return blockaded;
    });
    if (blockaded) {
      ctx.events.push({ type: "FleetBlockaded", empireId: fleet.empireId, fleetId: fleet.id, systemId: fleet.systemId });
    } else if (fleet.route.length === 0) {
      ctx.events.push({ type: "FleetArrived", empireId: fleet.empireId, fleetId: fleet.id, systemId: fleet.systemId });
    }
  }
};
