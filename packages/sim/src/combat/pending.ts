import type { BattleReport, BattleSnapshot } from "./battle";

/** A battle waiting for an empire's orders for its next round. */
export interface PendingBattle extends BattleSnapshot {
  empireId: string;
  systemId: number;
}

/**
 * Thrown by a turn when a battle needs orders its plan doesn't have yet.
 * `stepTurn` turns it into a result; see there.
 */
export class BattleOrdersNeeded extends Error {
  constructor(
    readonly battle: PendingBattle,
    /** That empire's battles this turn that are already over. */
    readonly finished: BattleReport[],
  ) {
    super(`the battle at system ${battle.systemId} needs orders for round ${battle.round + 1}`);
    this.name = "BattleOrdersNeeded";
  }
}
