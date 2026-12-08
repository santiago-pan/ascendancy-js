import type { CommandBatch } from "./commands";
import { checksum, cloneData } from "./hash";
import { type GameSetup, type GameState, createGame } from "./state";
import { type TurnEvent, resolveTurn } from "./turn";

/**
 * A replay is the setup plus every turn's orders. Because the sim is
 * deterministic, that's enough to rebuild any game exactly.
 */
export interface Replay {
  setup: GameSetup;
  /** turns[i] holds the orders for turn i + 1. */
  turns: CommandBatch[][];
}

export interface ReplayResult {
  state: GameState;
  /** Checksum of the state after each turn, for pinpointing where two runs diverge. */
  checksums: string[];
  events: TurnEvent[][];
}

export function runReplay(replay: Replay): ReplayResult {
  let state = createGame(replay.setup);
  const checksums: string[] = [];
  const events: TurnEvent[][] = [];
  for (const batches of replay.turns) {
    const result = resolveTurn(state, batches);
    state = result.state;
    checksums.push(checksum(state));
    events.push(result.events);
  }
  return { state, checksums, events };
}

/** Records orders as a game is played, to save as a replay. */
export class ReplayRecorder {
  private readonly turns: CommandBatch[][] = [];

  constructor(private readonly setup: GameSetup) {}

  record(batches: readonly CommandBatch[]): void {
    this.turns.push(cloneData([...batches]));
  }

  toReplay(): Replay {
    return cloneData({ setup: this.setup, turns: this.turns });
  }
}
