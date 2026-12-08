import { type BuildingId, CONTENT, type PartId, type TechId } from "@game/content";
import { hasShipyard } from "./colony/phases";
import { canSettle } from "./colony/surface";
import type { PlanetId, SystemId } from "./galaxy/types";
import { designProblem } from "./ships/design";
import {
  fleetName,
  fleetStats,
  findDesign,
  findFleet,
  inTransit,
  isStationary,
  nextId,
  planRoute,
  removeFleet,
} from "./ships/fleet";
import type { DesignId, Fleet, FleetId, ShipId } from "./ships/types";
import { type EmpireId, type GameState, empireModifiers, findColony, findEmpire } from "./state";
import { isTerrainBuildable } from "./tech/modifiers";
import { BUILDING_UNLOCKED_BY, buildingAvailable, dequeue, enqueueBack, enqueueFront } from "./tech/research";

/**
 * Everything a player or the AI can do is a Command. Both go through the same
 * validation and are applied during turn resolution; nothing else mutates state.
 *
 * Commands are plain data so they can be recorded in a replay log.
 * Add new commands to the union and to `validateCommand` / `applyCommand`;
 * the `never` checks make the compiler flag any case that's missing.
 */
export type Command =
  | RenameEmpire
  | Resign
  | QueueBuilding
  | CancelQueued
  | Demolish
  | QueueResearch
  | DequeueResearch
  | DesignShip
  | QueueShip
  | MoveFleet
  | Colonize
  | MergeFleets
  | SplitFleet
  | RenameFleet
  | Invade;

export interface RenameEmpire {
  type: "RenameEmpire";
  name: string;
}

export interface Resign {
  type: "Resign";
}

/** Add a building to the end of a colony's construction queue. */
export interface QueueBuilding {
  type: "QueueBuilding";
  planetId: PlanetId;
  building: BuildingId;
  tile: number;
}

/** Remove an item from a colony's queue. Progress carries over to the new head. */
export interface CancelQueued {
  type: "CancelQueued";
  planetId: PlanetId;
  index: number;
}

/** Clear a building off a tile. The colony core can't be demolished. */
export interface Demolish {
  type: "Demolish";
  planetId: PlanetId;
  tile: number;
}

/**
 * Queue a tech, along with any prerequisites it still needs. "back" appends;
 * "front" moves it and its prerequisites to the head of the queue.
 */
export interface QueueResearch {
  type: "QueueResearch";
  tech: TechId;
  position: "front" | "back";
}

/** Remove a tech from the queue, and everything queued that depends on it. */
export interface DequeueResearch {
  type: "DequeueResearch";
  tech: TechId;
}

/** Save a new ship design. */
export interface DesignShip {
  type: "DesignShip";
  name: string;
  hull: PartId;
  parts: PartId[];
}

/** Add a ship to a colony's construction queue. The colony needs a shipyard. */
export interface QueueShip {
  type: "QueueShip";
  planetId: PlanetId;
  design: DesignId;
}

/** Send a fleet to a system by the shortest lane route. Sending it where it already is stops it. */
export interface MoveFleet {
  type: "MoveFleet";
  fleetId: FleetId;
  to: SystemId;
}

/** Settle a planet in the fleet's system with one of its colony ships, when the turn resolves. */
export interface Colonize {
  type: "Colonize";
  fleetId: FleetId;
  planetId: PlanetId;
}

/** Move every ship of one fleet into another at the same system. */
export interface MergeFleets {
  type: "MergeFleets";
  fleetId: FleetId;
  into: FleetId;
}

/** Move some ships out of a fleet into a new one. */
export interface SplitFleet {
  type: "SplitFleet";
  fleetId: FleetId;
  ships: ShipId[];
}

/** Land the fleet's troops on an enemy colony in its system, when the turn resolves. */
export interface Invade {
  type: "Invade";
  fleetId: FleetId;
  planetId: PlanetId;
}

export interface RenameFleet {
  type: "RenameFleet";
  fleetId: FleetId;
  name: string;
}

/** One empire's orders for one turn. */
export interface CommandBatch {
  empireId: EmpireId;
  commands: Command[];
}

export type ValidationResult = { ok: true } | { ok: false; reason: string };

const MAX_NAME_LENGTH = 40;
export const MAX_QUEUE_LENGTH = 12;

const ok: ValidationResult = { ok: true };
const fail = (reason: string): ValidationResult => ({ ok: false, reason });

export function validateCommand(state: GameState, empireId: EmpireId, command: Command): ValidationResult {
  const empire = findEmpire(state, empireId);
  if (!empire) return fail(`unknown empire "${empireId}"`);
  if (empire.eliminated) return fail(`empire "${empireId}" is eliminated`);

  switch (command.type) {
    case "RenameEmpire": {
      const name = command.name.trim();
      if (name.length === 0) return fail("name must not be empty");
      if (name.length > MAX_NAME_LENGTH) return fail(`name longer than ${MAX_NAME_LENGTH} characters`);
      return ok;
    }
    case "Resign":
      return ok;
    case "QueueBuilding": {
      const colony = findColony(state, command.planetId);
      if (!colony || colony.empireId !== empireId) return fail("not your colony");
      const def = CONTENT.buildings[command.building];
      if (!def || !def.buildable) return fail(`"${command.building}" can't be built`);
      if (!buildingAvailable(command.building, empire.research.known)) {
        const needs = BUILDING_UNLOCKED_BY.get(command.building)!;
        return fail(`${def.name} needs ${CONTENT.techs[needs]!.name}`);
      }
      const tile = Number.isInteger(command.tile) ? colony.tiles[command.tile] : undefined;
      if (!tile) return fail("no such tile");
      if (!isTerrainBuildable(tile.terrain, empireModifiers(empire))) return fail("this terrain can't be built on");
      if (tile.building !== null) return fail("tile already has a building");
      if (colony.queue.some((q) => q.kind === "building" && q.tile === command.tile)) {
        return fail("tile already has something queued");
      }
      if (colony.queue.length >= MAX_QUEUE_LENGTH) return fail(`queue is full (${MAX_QUEUE_LENGTH})`);
      return ok;
    }
    case "CancelQueued": {
      const colony = findColony(state, command.planetId);
      if (!colony || colony.empireId !== empireId) return fail("not your colony");
      if (!Number.isInteger(command.index) || command.index < 0 || command.index >= colony.queue.length) {
        return fail("no such queue item");
      }
      return ok;
    }
    case "Demolish": {
      const colony = findColony(state, command.planetId);
      if (!colony || colony.empireId !== empireId) return fail("not your colony");
      const tile = Number.isInteger(command.tile) ? colony.tiles[command.tile] : undefined;
      if (!tile) return fail("no such tile");
      if (tile.building === null) return fail("nothing to demolish");
      if (tile.building === CONTENT.colony.coreBuilding) return fail("the colony core can't be demolished");
      return ok;
    }
    case "QueueResearch": {
      if (!CONTENT.techs[command.tech]) return fail(`unknown tech "${command.tech}"`);
      if (empire.research.known.includes(command.tech)) return fail("already researched");
      if (command.position !== "front" && command.position !== "back") return fail("bad queue position");
      if (command.position === "back" && empire.research.queue.includes(command.tech)) return fail("already queued");
      return ok;
    }
    case "DequeueResearch":
      if (!empire.research.queue.includes(command.tech)) return fail("not in the research queue");
      return ok;
    case "DesignShip": {
      if (empire.designs.length >= CONTENT.ships.maxDesigns) return fail(`at most ${CONTENT.ships.maxDesigns} designs`);
      if (!Array.isArray(command.parts)) return fail("bad parts list");
      const problem = designProblem(command.name, command.hull, command.parts, empire.research.known);
      if (problem) return fail(problem);
      if (empire.designs.some((d) => d.name === command.name.trim())) return fail("a design with that name exists");
      return ok;
    }
    case "QueueShip": {
      const colony = findColony(state, command.planetId);
      if (!colony || colony.empireId !== empireId) return fail("not your colony");
      if (!findDesign(empire, command.design)) return fail("no such design");
      if (!hasShipyard(colony)) return fail("this colony has no shipyard");
      if (colony.queue.length >= MAX_QUEUE_LENGTH) return fail(`queue is full (${MAX_QUEUE_LENGTH})`);
      return ok;
    }
    case "MoveFleet": {
      const fleet = ownFleet(state, empireId, command.fleetId);
      if (!fleet) return fail("not your fleet");
      if (!Number.isInteger(command.to) || !state.galaxy.systems[command.to]) return fail("no such system");
      const stop = command.to === fleet.systemId && !inTransit(fleet);
      if (!stop && fleetStats(empire, fleet).speed <= 0) return fail("the fleet has no drive");
      if (planRoute(state, fleet, command.to) === null) return fail("no route there");
      return ok;
    }
    case "Colonize": {
      const fleet = ownFleet(state, empireId, command.fleetId);
      if (!fleet) return fail("not your fleet");
      if (!isStationary(fleet)) return fail("the fleet is on the move");
      if (fleetStats(empire, fleet).colonizers.length === 0) return fail("no colony ship in this fleet");
      const planet = Number.isInteger(command.planetId) ? state.galaxy.planets[command.planetId] : undefined;
      if (!planet || planet.systemId !== fleet.systemId) return fail("the planet isn't in this system");
      if (findColony(state, planet.id)) return fail("the planet is already settled");
      if (!canSettle(planet)) return fail("the planet can't be settled");
      return ok;
    }
    case "MergeFleets": {
      const fleet = ownFleet(state, empireId, command.fleetId);
      const into = ownFleet(state, empireId, command.into);
      if (!fleet || !into) return fail("not your fleet");
      if (fleet === into) return fail("a fleet can't merge with itself");
      if (!isStationary(fleet) || !isStationary(into)) return fail("both fleets must be holding position");
      if (fleet.systemId !== into.systemId) return fail("the fleets are in different systems");
      return ok;
    }
    case "SplitFleet": {
      const fleet = ownFleet(state, empireId, command.fleetId);
      if (!fleet) return fail("not your fleet");
      if (!isStationary(fleet)) return fail("the fleet must be holding position");
      if (!Array.isArray(command.ships) || command.ships.length === 0) return fail("no ships chosen");
      if (new Set(command.ships).size !== command.ships.length) return fail("a ship is listed twice");
      if (!command.ships.every((id) => fleet.ships.some((s) => s.id === id))) return fail("a ship isn't in this fleet");
      if (command.ships.length === fleet.ships.length) return fail("can't split off every ship");
      return ok;
    }
    case "Invade": {
      const fleet = ownFleet(state, empireId, command.fleetId);
      if (!fleet) return fail("not your fleet");
      if (!isStationary(fleet)) return fail("the fleet is on the move");
      if (fleetStats(empire, fleet).troops === 0) return fail("no troops in this fleet");
      const planet = Number.isInteger(command.planetId) ? state.galaxy.planets[command.planetId] : undefined;
      if (!planet || planet.systemId !== fleet.systemId) return fail("the planet isn't in this system");
      const colony = findColony(state, planet.id);
      if (!colony || colony.empireId === empireId) return fail("there's no enemy colony there");
      return ok;
    }
    case "RenameFleet": {
      if (!ownFleet(state, empireId, command.fleetId)) return fail("not your fleet");
      const name = command.name.trim();
      if (name.length === 0) return fail("name must not be empty");
      if (name.length > MAX_NAME_LENGTH) return fail(`name longer than ${MAX_NAME_LENGTH} characters`);
      return ok;
    }
    default:
      return assertNever(command);
  }
}

/** Applies an already-validated command to a draft state (mutates it). */
export function applyCommand(draft: GameState, empireId: EmpireId, command: Command): void {
  const empire = findEmpire(draft, empireId);
  if (!empire) throw new Error(`applyCommand: unknown empire "${empireId}"`);

  switch (command.type) {
    case "RenameEmpire":
      empire.name = command.name.trim();
      return;
    case "Resign":
      empire.eliminated = true;
      return;
    case "QueueBuilding":
      findColony(draft, command.planetId)!.queue.push({ kind: "building", building: command.building, tile: command.tile });
      return;
    case "CancelQueued":
      findColony(draft, command.planetId)!.queue.splice(command.index, 1);
      return;
    case "Demolish":
      findColony(draft, command.planetId)!.tiles[command.tile]!.building = null;
      return;
    case "QueueResearch":
      if (command.position === "front") enqueueFront(empire.research, command.tech);
      else enqueueBack(empire.research, command.tech);
      return;
    case "DequeueResearch":
      dequeue(empire.research, command.tech);
      return;
    case "DesignShip":
      empire.designs.push({ id: nextId(draft), name: command.name.trim(), hull: command.hull, parts: [...command.parts] });
      return;
    case "QueueShip":
      findColony(draft, command.planetId)!.queue.push({ kind: "ship", design: command.design });
      return;
    case "MoveFleet": {
      const fleet = findFleet(draft, command.fleetId)!;
      fleet.route = planRoute(draft, fleet, command.to)!;
      fleet.colonize = null;
      fleet.invade = null;
      return;
    }
    case "Colonize": {
      const fleet = findFleet(draft, command.fleetId)!;
      fleet.colonize = command.planetId;
      fleet.invade = null;
      return;
    }
    case "Invade": {
      const fleet = findFleet(draft, command.fleetId)!;
      fleet.invade = command.planetId;
      fleet.colonize = null;
      return;
    }
    case "MergeFleets": {
      const fleet = findFleet(draft, command.fleetId)!;
      const into = findFleet(draft, command.into)!;
      into.ships = [...into.ships, ...fleet.ships].sort((a, b) => a.id - b.id);
      if (into.colonize === null) into.colonize = fleet.colonize;
      if (into.invade === null) into.invade = fleet.invade;
      removeFleet(draft, fleet.id);
      return;
    }
    case "SplitFleet": {
      const fleet = findFleet(draft, command.fleetId)!;
      const moving = new Set(command.ships);
      const ships = fleet.ships.filter((s) => moving.has(s.id));
      fleet.ships = fleet.ships.filter((s) => !moving.has(s.id));
      fleet.colonize = null;
      fleet.invade = null;
      const split: Fleet = {
        id: nextId(draft),
        empireId,
        name: fleetName(empire, ships[0]!.design),
        systemId: fleet.systemId,
        route: [],
        progress: 0,
        colonize: null,
        invade: null,
        ships,
      };
      draft.fleets.push(split);
      return;
    }
    case "RenameFleet":
      findFleet(draft, command.fleetId)!.name = command.name.trim();
      return;
    default:
      assertNever(command);
  }
}

function ownFleet(state: GameState, empireId: EmpireId, id: FleetId): Fleet | undefined {
  const fleet = Number.isInteger(id) ? findFleet(state, id) : undefined;
  return fleet?.empireId === empireId ? fleet : undefined;
}

function assertNever(x: never): never {
  throw new Error(`Unhandled command: ${JSON.stringify(x)}`);
}
