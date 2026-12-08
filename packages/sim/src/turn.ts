import type { BuildingId, TechId, TreatyId } from "@game/content";
import { diplomacyPhase } from "./diplomacy/phase";
import { findRelation } from "./diplomacy/relations";
import type { Stance } from "./diplomacy/types";
import { growthPhase, productionPhase } from "./colony/phases";
import type { ColonyYield } from "./colony/yield";
import { type Command, type CommandBatch, applyCommand, validateCommand } from "./commands";
import type { PlanetId, SystemId } from "./galaxy/types";
import type { BattleReport } from "./combat/battle";
import { combatPhase, invasionPhase } from "./combat/phases";
import { colonizationPhase, movementPhase } from "./ships/phases";
import type { DesignId, FleetId } from "./ships/types";
import { cloneData } from "./hash";
import { Rng } from "./rng";
import { type EmpireId, type GameState, compareIds } from "./state";
import { researchPhase } from "./tech/phase";
import { eventsPhase } from "./events/random";
import { type VictoryKind, victoryPhase, isVictoryBuilding } from "./victory";

export {
  colonizationPhase,
  combatPhase,
  diplomacyPhase,
  eventsPhase,
  growthPhase,
  invasionPhase,
  movementPhase,
  productionPhase,
  researchPhase,
  victoryPhase,
};

/** Things that happened during a turn, for the UI and the log. Plain data. */
export type TurnEvent =
  | { type: "CommandRejected"; empireId: EmpireId; command: Command; reason: string }
  | { type: "EmpireRenamed"; empireId: EmpireId; name: string }
  | { type: "EmpireResigned"; empireId: EmpireId }
  | { type: "BuildingCompleted"; empireId: EmpireId; planetId: PlanetId; building: BuildingId; tile: number }
  | { type: "BuildingCancelled"; empireId: EmpireId; planetId: PlanetId; building: BuildingId; tile: number }
  | { type: "ColonyGrew"; empireId: EmpireId; planetId: PlanetId; population: number }
  | { type: "ColonyStarved"; empireId: EmpireId; planetId: PlanetId; population: number }
  | { type: "TechResearched"; empireId: EmpireId; tech: TechId }
  | { type: "ShipBuilt"; empireId: EmpireId; planetId: PlanetId; design: DesignId; fleetId: FleetId }
  | { type: "ShipCancelled"; empireId: EmpireId; planetId: PlanetId; design: DesignId }
  | { type: "FleetArrived"; empireId: EmpireId; fleetId: FleetId; systemId: SystemId }
  | { type: "SystemExplored"; empireId: EmpireId; systemId: SystemId }
  | { type: "ColonyFounded"; empireId: EmpireId; planetId: PlanetId; fleetId: FleetId }
  | { type: "ColonizeFailed"; empireId: EmpireId; planetId: PlanetId; fleetId: FleetId; reason: string }
  | { type: "FleetBlockaded"; empireId: EmpireId; fleetId: FleetId; systemId: SystemId }
  /** One per empire that took part; they share the report. */
  | { type: "Battle"; empireId: EmpireId; systemId: SystemId; report: BattleReport }
  | { type: "InvasionAborted"; empireId: EmpireId; fleetId: FleetId; planetId: PlanetId; reason: string }
  /** Sent to both attacker and defender. */
  | {
      type: "Invasion";
      empireId: EmpireId;
      planetId: PlanetId;
      attacker: EmpireId;
      defender: EmpireId;
      troops: number;
      garrison: number;
      success: boolean;
    }
  | { type: "EmpireEliminated"; empireId: EmpireId }
  /** Sent to both empires. */
  | { type: "Contact"; empireId: EmpireId; other: EmpireId; stance: Stance }
  /** Sent to both sides. `treaty` is set when the declaration broke one. */
  | { type: "WarDeclared"; empireId: EmpireId; by: EmpireId; against: EmpireId; broke: TreatyId | null }
  /** Sent to both sides. */
  | { type: "TreatySigned"; empireId: EmpireId; other: EmpireId; treaty: TreatyId }
  /** Sent to both sides. */
  | { type: "TreatyCancelled"; empireId: EmpireId; by: EmpireId; other: EmpireId; treaty: TreatyId }
  | { type: "ProposalReceived"; empireId: EmpireId; from: EmpireId; treaty: TreatyId }
  /** To the proposer, when the offer lapsed unanswered. */
  | { type: "ProposalExpired"; empireId: EmpireId; to: EmpireId; treaty: TreatyId }
  | { type: "GiftReceived"; empireId: EmpireId; from: EmpireId; amount: number }
  /** A random event from content; `amount` is what it came to. */
  | {
      type: "RandomEvent";
      empireId: EmpireId;
      event: string;
      planetId: PlanetId | null;
      systemId: SystemId | null;
      fleetId: FleetId | null;
      amount: number;
    }
  /** To every empire, when someone starts raising a keystone gate. */
  | { type: "KeystoneBegun"; empireId: EmpireId; by: EmpireId; planetId: PlanetId }
  /** To every empire. */
  | { type: "GameWon"; empireId: EmpireId; winner: EmpireId; kind: VictoryKind };

export interface TurnContext {
  /** The single RNG stream for this turn. Phases must draw only from this. */
  rng: Rng;
  events: TurnEvent[];
  /** Each colony's yield, computed once in production and reused by later phases. */
  colonyYields: Map<PlanetId, ColonyYield>;
  /** Colonies whose defences were knocked out in battle this turn. */
  suppressed: Set<PlanetId>;
}

/** A phase mutates the draft state. It must be deterministic given (draft, ctx.rng). */
export type Phase = (draft: GameState, ctx: TurnContext) => void;

export interface TurnResult {
  state: GameState;
  events: TurnEvent[];
}

/** Apply each empire's orders, in empire-id order, validating against the draft as it changes. */
export const ordersPhase = (batches: readonly CommandBatch[]): Phase => (draft, ctx) => {
  const sorted = [...batches].sort((a, b) => compareIds(a.empireId, b.empireId));
  for (const { empireId, commands } of sorted) {
    for (const command of commands) {
      const result = validateCommand(draft, empireId, command);
      if (!result.ok) {
        ctx.events.push({ type: "CommandRejected", empireId, command, reason: result.reason });
        continue;
      }
      const before = diplomacyBefore(draft, empireId, command);
      applyCommand(draft, empireId, command);
      diplomacyEvents(draft, ctx.events, empireId, command, before);
      if (command.type === "RenameEmpire") {
        ctx.events.push({ type: "EmpireRenamed", empireId, name: command.name.trim() });
      } else if (command.type === "Resign") {
        ctx.events.push({ type: "EmpireResigned", empireId });
      }
    }
  }
};

/** The fixed order of a turn, after orders are applied. */
export const TURN_PHASES: readonly Phase[] = [
  productionPhase,
  researchPhase,
  growthPhase,
  colonizationPhase,
  movementPhase,
  combatPhase,
  invasionPhase,
  diplomacyPhase,
  eventsPhase,
  victoryPhase,
];

/** What a declaration of war is about to break, read before it's applied. */
function diplomacyBefore(draft: GameState, empireId: EmpireId, command: Command): TreatyId | null {
  if (command.type !== "DeclareWar") return null;
  const r = findRelation(draft, empireId, command.on);
  return r?.stance === "alliance" ? "alliance" : r?.stance === "peace" ? "peace" : null;
}

function diplomacyEvents(
  draft: GameState,
  events: TurnEvent[],
  empireId: EmpireId,
  command: Command,
  broke: TreatyId | null,
): void {
  const both = (other: EmpireId, make: (to: EmpireId) => TurnEvent) => events.push(make(empireId), make(other));
  switch (command.type) {
    case "DeclareWar":
      both(command.on, (to) => ({ type: "WarDeclared", empireId: to, by: empireId, against: command.on, broke }));
      break;
    case "AcceptProposal":
      both(command.from, (to) => ({
        type: "TreatySigned",
        empireId: to,
        other: to === empireId ? command.from : empireId,
        treaty: command.treaty,
      }));
      break;
    case "CancelTreaty":
      both(command.with, (to) => ({
        type: "TreatyCancelled",
        empireId: to,
        by: empireId,
        other: to === empireId ? command.with : empireId,
        treaty: command.treaty,
      }));
      break;
    case "GiftInfluence":
      events.push({ type: "GiftReceived", empireId: command.to, from: empireId, amount: command.amount });
      break;
    case "QueueBuilding":
      if (isVictoryBuilding(command.building)) {
        for (const e of draft.empires) {
          if (!e.eliminated) events.push({ type: "KeystoneBegun", empireId: e.id, by: empireId, planetId: command.planetId });
        }
      }
      break;
    default:
      break;
  }
}

function checkBatches(batches: readonly CommandBatch[]): void {
  const seen = new Set<EmpireId>();
  for (const b of batches) {
    if (seen.has(b.empireId)) throw new Error(`more than one batch for empire "${b.empireId}"`);
    seen.add(b.empireId);
  }
}

function newContext(draft: GameState): TurnContext {
  return { rng: Rng.fromState(draft.rng), events: [], colonyYields: new Map(), suppressed: new Set() };
}

/**
 * Apply orders without resolving the turn. The client uses this to show the
 * effect of orders the player has given but not yet ended the turn on; it runs
 * exactly the same validation as resolveTurn.
 */
export function applyOrders(state: GameState, batches: readonly CommandBatch[]): TurnResult {
  checkBatches(batches);
  const draft = cloneData(state);
  const ctx = newContext(draft);
  ordersPhase(batches)(draft, ctx);
  return { state: draft, events: ctx.events };
}

/**
 * Resolve one turn. Pure: the input state is not modified.
 * Every empire submits at most one batch; empires that submit nothing just pass.
 */
export function resolveTurn(
  state: GameState,
  batches: readonly CommandBatch[],
  phases: readonly Phase[] = TURN_PHASES,
): TurnResult {
  checkBatches(batches);
  if (state.victory) throw new Error("the game is over");
  const draft = cloneData(state);
  const ctx = newContext(draft);

  ordersPhase(batches)(draft, ctx);
  for (const phase of phases) phase(draft, ctx);

  draft.rng = ctx.rng.getState();
  draft.turn += 1;
  return { state: draft, events: ctx.events };
}
