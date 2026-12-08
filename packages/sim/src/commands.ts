import { type BuildingId, CONTENT, type TechId } from "@game/content";
import type { PlanetId } from "./galaxy/types";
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
  | DequeueResearch;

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
      if (colony.queue.some((q) => q.tile === command.tile)) return fail("tile already has something queued");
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
      findColony(draft, command.planetId)!.queue.push({ building: command.building, tile: command.tile });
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
    default:
      assertNever(command);
  }
}

function assertNever(x: never): never {
  throw new Error(`Unhandled command: ${JSON.stringify(x)}`);
}
