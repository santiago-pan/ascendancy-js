import { colonyYield } from "./colony/yield";
import { type Resources, addInto, zeroResources } from "./resources";
import { type EmpireId, type GameState, empireModifiers, findEmpire } from "./state";
import type { TechId } from "@game/content";
import { techCost } from "./tech/cost";
import { researchPath } from "./tech/research";

/** An empire's gross output per turn, summed over its colonies (food before upkeep). */
export function empireIncome(state: GameState, empireId: EmpireId): Resources {
  const empire = findEmpire(state, empireId);
  const total = zeroResources();
  if (!empire) return total;
  const mods = empireModifiers(empire);
  for (const c of state.colonies) if (c.empireId === empireId) addInto(total, colonyYield(c, mods).total);
  return total;
}

/**
 * Turns until each queued tech completes at the current research income,
 * counting the bank. Infinity if income is zero and the bank can't cover it.
 */
export function researchEtas(state: GameState, empireId: EmpireId): number[] {
  const empire = findEmpire(state, empireId);
  if (!empire) return [];
  const income = empireIncome(state, empireId).research;
  let needed = -empire.stockpile.research;
  return empire.research.queue.map((id) => {
    needed += techCost(state, empire, id);
    // Research is added during the turn before it's spent, so a tech the bank
    // already covers still completes at the end of the next turn.
    if (needed <= 0) return 1;
    return income > 0 ? Math.max(1, Math.ceil(needed / income)) : Infinity;
  });
}

/**
 * If `id` were researched next: its missing prerequisites, then the tech, each
 * with the turns until it completes at the current income, counting the bank.
 * Empty if it is already known; a step is Infinity if income is zero and the
 * bank can't cover it.
 */
export function researchNextPlan(state: GameState, empireId: EmpireId, id: TechId): { tech: TechId; turns: number }[] {
  const empire = findEmpire(state, empireId);
  if (!empire) return [];
  const income = empireIncome(state, empireId).research;
  let needed = -empire.stockpile.research;
  return researchPath(id, empire.research.known).map((tech) => {
    needed += techCost(state, empire, tech);
    // As in researchEtas: research lands during the turn, so even a covered tech takes one.
    if (needed <= 0) return { tech, turns: 1 };
    return { tech, turns: income > 0 ? Math.max(1, Math.ceil(needed / income)) : Infinity };
  });
}

/** Turns until `id` would complete if researched next, prerequisites included; 0 if known. */
export function researchNextEta(state: GameState, empireId: EmpireId, id: TechId): number {
  return researchNextPlan(state, empireId, id).at(-1)?.turns ?? 0;
}
