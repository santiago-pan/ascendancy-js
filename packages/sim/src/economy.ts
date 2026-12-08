import { colonyYield } from "./colony/yield";
import { type Resources, addInto, zeroResources } from "./resources";
import { type EmpireId, type GameState, empireModifiers, findEmpire } from "./state";
import { techCost } from "./tech/cost";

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
