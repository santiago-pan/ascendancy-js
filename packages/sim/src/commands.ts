import type { BattlePlan } from "./combat/battle";
import { isVictoryBuilding } from "./victory";
import { type BuildingId, CONTENT, type PartId, TREATY_IDS, type TechId, type TreatyId } from "@game/content";
import {
  adjustAttitude,
  atWar,
  contacts,
  findRelation,
  hasTreaty,
  haveMet,
  signTreaty,
  treatyProblem,
} from "./diplomacy/relations";
import { commandLimit, commandRoom } from "./ships/command";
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
  | MoveInSystem
  | Colonize
  | MergeFleets
  | SplitFleet
  | RenameFleet
  | Invade
  | ProposeTreaty
  | AcceptProposal
  | DeclareWar
  | CancelTreaty
  | GiftInfluence;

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

/**
 * Fly to a planet in the fleet's own system and hold orbit there. Any ship can,
 * drive or not; it takes the rest of the turn. Ordering it to the planet it
 * already orbits stops it.
 */
export interface MoveInSystem {
  type: "MoveInSystem";
  fleetId: FleetId;
  planetId: PlanetId;
}

/**
 * Settle a planet in the fleet's system with one of its colony ships. A fleet
 * in orbit there settles it when the turn resolves; one elsewhere in the
 * system flies there first and settles it the turn after.
 */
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

/** Land the fleet's troops on an enemy colony in its system when the turn resolves, flying into orbit first if need be. */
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

/** Offer a treaty, paying its influence now. The other empire can accept it during the next turn. */
export interface ProposeTreaty {
  type: "ProposeTreaty";
  to: EmpireId;
  treaty: TreatyId;
}

/** Accept a treaty another empire offered last turn. */
export interface AcceptProposal {
  type: "AcceptProposal";
  from: EmpireId;
  treaty: TreatyId;
}

/** Go to war. Any treaties with them end, and breaking a peace costs standing with everyone who knows you. */
export interface DeclareWar {
  type: "DeclareWar";
  on: EmpireId;
}

/** End a trade, research or alliance treaty. (Peace ends only by declaring war.) */
export interface CancelTreaty {
  type: "CancelTreaty";
  with: EmpireId;
  treaty: Exclude<TreatyId, "peace">;
}

/** Give influence to another empire, which warms them to you. */
export interface GiftInfluence {
  type: "GiftInfluence";
  to: EmpireId;
  amount: number;
}

/** One empire's orders for one turn. */
export interface CommandBatch {
  empireId: EmpireId;
  commands: Command[];
  /**
   * Present when the empire commands its own battles this turn: a plan per
   * system id. Without it, its ships fight with the built-in tactics.
   */
  battles?: Record<string, BattlePlan>;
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
      if (def.victory && hasVictoryBuilding(state, empireId)) return fail(`you can only raise one ${def.name}`);
      if (def.maxPerColony !== undefined) {
        const here =
          colony.tiles.filter((t) => t.building === command.building).length +
          colony.queue.filter((q) => q.kind === "building" && q.building === command.building).length;
        if (here >= def.maxPerColony) return fail(`a colony can have only ${def.maxPerColony === 1 ? "one" : def.maxPerColony} ${def.name}`);
      }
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
      if (commandRoom(state, empireId) <= 0) {
        return fail(`your navy is at its limit of ${commandLimit(state, empireId)} ships: build dry docks or fleet command to support more`);
      }
      if (colony.queue.length >= MAX_QUEUE_LENGTH) return fail(`queue is full (${MAX_QUEUE_LENGTH})`);
      return ok;
    }
    case "MoveFleet": {
      const fleet = ownFleet(state, empireId, command.fleetId);
      if (!fleet) return fail("not your fleet");
      if (!Number.isInteger(command.to) || !state.galaxy.systems[command.to]) return fail("no such system");
      const stop = command.to === fleet.systemId && !inTransit(fleet);
      if (!stop && fleetStats(empire, fleet).speed <= 0) return fail("it needs a lane drive to leave the system");
      if (planRoute(state, fleet, command.to) === null) return fail("no route there");
      return ok;
    }
    case "MoveInSystem": {
      const fleet = ownFleet(state, empireId, command.fleetId);
      if (!fleet) return fail("not your fleet");
      if (!isStationary(fleet)) return fail("the fleet is travelling a lane");
      const planet = Number.isInteger(command.planetId) ? state.galaxy.planets[command.planetId] : undefined;
      if (!planet || planet.systemId !== fleet.systemId) return fail("the planet isn't in this system");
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
      if (!canSettle(planet, empire)) return fail("the planet can't be settled");
      return ok;
    }
    case "MergeFleets": {
      const fleet = ownFleet(state, empireId, command.fleetId);
      const into = ownFleet(state, empireId, command.into);
      if (!fleet || !into) return fail("not your fleet");
      if (fleet === into) return fail("a fleet can't merge with itself");
      if (!isStationary(fleet) || !isStationary(into)) return fail("both fleets must be holding position");
      if (fleet.systemId !== into.systemId) return fail("the fleets are in different systems");
      if (fleet.orbit !== into.orbit || fleet.bound !== into.bound) return fail("the fleets are at different places in the system");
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
      if (!atWar(state, empireId, colony.empireId)) return fail("you're not at war with them");
      return ok;
    }
    case "ProposeTreaty": {
      if (!TREATY_IDS.includes(command.treaty)) return fail("no such treaty");
      if (!activeOther(state, empireId, command.to)) return fail("no such empire");
      const problem = treatyProblem(findRelation(state, empireId, command.to), command.treaty);
      if (problem) return fail(problem);
      if (state.proposals.some((p) => p.from === empireId && p.to === command.to && p.treaty === command.treaty)) {
        return fail("you've already offered that");
      }
      const cost = CONTENT.diplomacy.treatyCost[command.treaty];
      if (empire.stockpile.influence < cost) return fail(`needs ${cost} influence`);
      return ok;
    }
    case "AcceptProposal": {
      const p = state.proposals.find((x) => x.from === command.from && x.to === empireId && x.treaty === command.treaty);
      if (!p) return fail("no such offer");
      if (p.turn >= state.turn) return fail("the offer arrives at the end of the cycle");
      if (!activeOther(state, empireId, command.from)) return fail("no such empire");
      const problem = treatyProblem(findRelation(state, empireId, command.from), command.treaty);
      return problem ? fail(problem) : ok;
    }
    case "DeclareWar": {
      if (!activeOther(state, empireId, command.on)) return fail("no such empire");
      const r = findRelation(state, empireId, command.on);
      if (!r) return fail("you haven't met them");
      if (r.stance === "war") return fail("you're already at war");
      return ok;
    }
    case "CancelTreaty": {
      if (!["trade", "research", "alliance"].includes(command.treaty)) return fail("that treaty can't be cancelled");
      if (!hasTreaty(findRelation(state, empireId, command.with), command.treaty)) return fail("no such treaty");
      return ok;
    }
    case "GiftInfluence": {
      if (!activeOther(state, empireId, command.to)) return fail("no such empire");
      if (!haveMet(state, empireId, command.to)) return fail("you haven't met them");
      if (!Number.isInteger(command.amount) || command.amount <= 0) return fail("bad amount");
      if (empire.stockpile.influence < command.amount) return fail("not enough influence");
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
      fleet.bound = null;
      fleet.colonize = null;
      fleet.invade = null;
      return;
    }
    case "MoveInSystem": {
      const fleet = findFleet(draft, command.fleetId)!;
      fleet.bound = command.planetId === fleet.orbit ? null : command.planetId;
      fleet.colonize = null;
      fleet.invade = null;
      return;
    }
    case "Colonize": {
      const fleet = findFleet(draft, command.fleetId)!;
      fleet.colonize = command.planetId;
      fleet.bound = command.planetId === fleet.orbit ? null : command.planetId;
      fleet.invade = null;
      return;
    }
    case "Invade": {
      const fleet = findFleet(draft, command.fleetId)!;
      fleet.invade = command.planetId;
      fleet.bound = command.planetId === fleet.orbit ? null : command.planetId;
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
        orbit: fleet.orbit,
        bound: null,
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
    case "ProposeTreaty":
      empire.stockpile.influence -= CONTENT.diplomacy.treatyCost[command.treaty];
      draft.proposals.push({ from: empireId, to: command.to, treaty: command.treaty, turn: draft.turn });
      return;
    case "AcceptProposal": {
      // Theirs, and ours to them for the same thing if we'd both offered it.
      const pair = new Set([empireId, command.from]);
      draft.proposals = draft.proposals.filter(
        (p) => !(pair.has(p.from) && pair.has(p.to) && p.treaty === command.treaty),
      );
      signTreaty(findRelation(draft, empireId, command.from)!, command.treaty, draft.turn);
      return;
    }
    case "DeclareWar": {
      const r = findRelation(draft, empireId, command.on)!;
      const a = CONTENT.diplomacy.attitude;
      if (hasTreaty(r, "peace")) {
        adjustAttitude(r, command.on, a.betrayed);
        for (const other of contacts(draft, empireId)) {
          if (other !== command.on) adjustAttitude(findRelation(draft, other, empireId)!, other, a.witnessBetrayal);
        }
      }
      r.stance = "war";
      r.since = draft.turn;
      r.trade = false;
      r.research = false;
      draft.proposals = draft.proposals.filter(
        (p) => !((p.from === empireId && p.to === command.on) || (p.from === command.on && p.to === empireId)),
      );
      return;
    }
    case "CancelTreaty": {
      const r = findRelation(draft, empireId, command.with)!;
      if (command.treaty === "alliance") {
        r.stance = "peace";
        r.since = draft.turn;
      }
      else r[command.treaty] = false;
      return;
    }
    case "GiftInfluence": {
      empire.stockpile.influence -= command.amount;
      findEmpire(draft, command.to)!.stockpile.influence += command.amount;
      adjustAttitude(
        findRelation(draft, empireId, command.to)!,
        command.to,
        Math.floor(command.amount / CONTENT.diplomacy.attitude.influencePerPoint),
      );
      return;
    }
    default:
      assertNever(command);
  }
}

/** Whether an empire has a victory building anywhere, built or queued. */
function hasVictoryBuilding(state: GameState, empireId: EmpireId): boolean {
  return state.colonies.some(
    (c) =>
      c.empireId === empireId &&
      (c.tiles.some((t) => t.building !== null && isVictoryBuilding(t.building)) ||
        c.queue.some((q) => q.kind === "building" && isVictoryBuilding(q.building))),
  );
}

function activeOther(state: GameState, empireId: EmpireId, other: EmpireId): boolean {
  const e = findEmpire(state, other);
  return other !== empireId && !!e && !e.eliminated;
}

function ownFleet(state: GameState, empireId: EmpireId, id: FleetId): Fleet | undefined {
  const fleet = Number.isInteger(id) ? findFleet(state, id) : undefined;
  return fleet?.empireId === empireId ? fleet : undefined;
}

function assertNever(x: never): never {
  throw new Error(`Unhandled command: ${JSON.stringify(x)}`);
}
