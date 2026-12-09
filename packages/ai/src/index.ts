import { CONTENT } from "@game/content";
import type { Command, EmpireId, GameState } from "@game/sim";
import { createAi } from "./context";
import { planDesigns } from "./designs";
import { planDiplomacy } from "./diplomacy";
import { planScouts, planSettlers } from "./fleets";
import { planMilitary } from "./military";
import { type ShipDemand, planProduction } from "./production";
import { planResearch } from "./research";

export { personalityFor } from "./context";
export { type Role, roleOf } from "./designs";
export type { ShipDemand } from "./production";

/**
 * One AI empire's orders for the turn. Pure and deterministic: the same state
 * and empire always give the same commands, and every command is valid when
 * applied in order. `personality` overrides the one its species gives it.
 */
export function planTurn(state: GameState, empireId: EmpireId, personality?: string): Command[] {
  return explainTurn(state, empireId, personality).commands;
}

/** planTurn, along with notes on what the AI decided. For debugging and tests. */
export function explainTurn(
  state: GameState,
  empireId: EmpireId,
  personality?: string,
): { commands: Command[]; notes: Record<string, unknown> } {
  const ai = createAi(state, empireId, personality);
  if (!ai) return { commands: [], notes: {} };
  const p = ai.personality;

  planDiplomacy(ai);
  planResearch(ai);
  planDesigns(ai);

  const unexplored = planScouts(ai);
  const settlers = planSettlers(ai);
  const military = planMilitary(ai);

  const settlerCap = Math.max(1, Math.round(CONTENT.ai.planning.maxSettlers * p.expansion));
  const demands: ShipDemand[] = [
    {
      role: "settler",
      total: Math.min(settlerCap, settlers.ships + settlers.unclaimed),
      urgent: ai.state.colonies.filter((c) => c.empireId === empireId).length < 3,
    },
    // Scouts before warships: there is no war to fight until the neighbours are found.
    { role: "scout", total: unexplored > 0 ? p.scouts : 0, urgent: false },
    ...military,
  ];
  ai.notes.demands = demands;
  planProduction(ai, demands);
  return { commands: ai.commands, notes: ai.notes };
}
