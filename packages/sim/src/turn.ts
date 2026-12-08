import { type Command, type CommandBatch, applyCommand, validateCommand } from "./commands";
import { cloneData } from "./hash";
import { Rng } from "./rng";
import { type EmpireId, type GameState, RESOURCE_KEYS, compareIds } from "./state";

/** Things that happened during a turn, for the UI and the log. Plain data. */
export type TurnEvent =
  | { type: "CommandRejected"; empireId: EmpireId; command: Command; reason: string }
  | { type: "EmpireRenamed"; empireId: EmpireId; name: string }
  | { type: "EmpireResigned"; empireId: EmpireId };

export interface TurnContext {
  /** The single RNG stream for this turn. Phases must draw only from this. */
  rng: Rng;
  events: TurnEvent[];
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
      applyCommand(draft, empireId, command);
      if (command.type === "RenameEmpire") {
        ctx.events.push({ type: "EmpireRenamed", empireId, name: command.name.trim() });
      } else if (command.type === "Resign") {
        ctx.events.push({ type: "EmpireResigned", empireId });
      }
    }
  }
};

/** Add each active empire's income to its stockpile. */
export const productionPhase: Phase = (draft) => {
  for (const empire of draft.empires) {
    if (empire.eliminated) continue;
    for (const key of RESOURCE_KEYS) empire.stockpile[key] += empire.income[key];
  }
};

// Phases that arrive in later milestones. They're listed here so the order is
// fixed from the start; each is a no-op until its milestone fills it in.
export const researchPhase: Phase = () => {}; // M4
export const growthPhase: Phase = () => {}; // M3
export const movementPhase: Phase = () => {}; // M5
export const combatPhase: Phase = () => {}; // M6
export const diplomacyPhase: Phase = () => {}; // M8
export const eventsPhase: Phase = () => {}; // M9

/** The fixed order of a turn, after orders are applied. */
export const TURN_PHASES: readonly Phase[] = [
  productionPhase,
  researchPhase,
  growthPhase,
  movementPhase,
  combatPhase,
  diplomacyPhase,
  eventsPhase,
];

/**
 * Resolve one turn. Pure: the input state is not modified.
 * Every empire submits at most one batch; empires that submit nothing just pass.
 */
export function resolveTurn(
  state: GameState,
  batches: readonly CommandBatch[],
  phases: readonly Phase[] = TURN_PHASES,
): TurnResult {
  const seen = new Set<EmpireId>();
  for (const b of batches) {
    if (seen.has(b.empireId)) throw new Error(`resolveTurn: more than one batch for empire "${b.empireId}"`);
    seen.add(b.empireId);
  }

  const draft = cloneData(state);
  const ctx: TurnContext = { rng: Rng.fromState(draft.rng), events: [] };

  ordersPhase(batches)(draft, ctx);
  for (const phase of phases) phase(draft, ctx);

  draft.rng = ctx.rng.getState();
  draft.turn += 1;
  return { state: draft, events: ctx.events };
}
