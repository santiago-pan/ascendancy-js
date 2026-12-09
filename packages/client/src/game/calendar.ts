/**
 * How the game speaks about time. One turn is one cycle: a span with no fixed
 * length, long enough for a lab to make progress and short enough for a battle
 * to fit inside. Only the client says "cycle": the sim counts turns.
 */

/** "cycle 81", for the middle of a sentence. */
export function fmtCycle(turn: number): string {
  return `cycle ${turn}`;
}

/** A span of turns: "1 cycle", "4 cycles", or `never` for one that won't finish. */
export function fmtCycles(n: number, never = "never"): string {
  if (!Number.isFinite(n)) return never;
  return `${n} cycle${n === 1 ? "" : "s"}`;
}

/** The same, compact for tight labels: "4c". */
export function fmtCyclesShort(n: number, never = "never"): string {
  return Number.isFinite(n) ? `${n}c` : never;
}
