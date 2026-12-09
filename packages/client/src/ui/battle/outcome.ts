import type { BattleReport } from "@game/sim";
import { PLAYER_ID } from "../../game/player";

export type Outcome = "victory" | "defeat" | "draw";

/** How a battle went for the player: did their side, or only the enemy's, come out of it with anything left? */
export function battleOutcome(report: BattleReport, final: Readonly<Record<string, number>> = report.final): Outcome {
  const foes = new Set(report.foes[PLAYER_ID] ?? report.empires.filter((e) => e !== PLAYER_ID));
  const alive = (theirs: boolean) => report.combatants.some((c) => foes.has(c.empireId) === theirs && (final[c.key] ?? 0) > 0);
  const me = alive(false);
  const them = alive(true);
  return me && !them ? "victory" : them && !me ? "defeat" : "draw";
}

export const OUTCOME_TEXT: Record<Outcome, string> = { victory: "Victory", defeat: "Defeat", draw: "Inconclusive" };
