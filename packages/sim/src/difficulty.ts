import { CONTENT } from "@game/content";
import type { Empire, GameState } from "./state";

/** Percent more industry and research an empire makes because of the game's difficulty. */
export function difficultyBonus(state: Pick<GameState, "difficulty">, empire: Pick<Empire, "human">): number {
  return empire.human ? 0 : CONTENT.difficulty[state.difficulty].output;
}

/** A computer empire's starting attitude towards a human one it meets. */
export function wariness(state: Pick<GameState, "difficulty">, from: Pick<Empire, "human">, to: Pick<Empire, "human">): number {
  return !from.human && to.human ? CONTENT.difficulty[state.difficulty].wariness : 0;
}
