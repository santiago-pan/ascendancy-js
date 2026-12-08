import type { GameState, TurnEvent } from "@game/sim";
import type { Mood, Sfx } from "./sound";

/** The one sound that best sums up a turn's report for the player, if any stands out. Most dramatic first. */
export function turnCue(events: readonly TurnEvent[], playerId: string): Sfx | null {
  const mine = events.filter((e) => e.empireId === playerId);
  const won = mine.find((e) => e.type === "GameWon");
  if (won) return won.winner === playerId ? "victory" : "defeat";
  if (mine.some((e) => e.type === "EmpireEliminated")) return "defeat";
  if (mine.some((e) => e.type === "WarDeclared")) return "war";
  if (mine.some((e) => e.type === "Battle" || e.type === "Invasion")) return "battle";
  if (mine.some((e) => e.type === "ColonyFounded")) return "colony";
  if (mine.some((e) => e.type === "TechResearched")) return "research";
  if (mine.some((e) => e.type === "ProposalReceived" || e.type === "RandomEvent" || e.type === "KeystoneBegun"))
    return "alert";
  return null;
}

/** The score turns tense while the player is at war with anyone. */
export function musicMood(game: Pick<GameState, "relations">, playerId: string): Mood {
  return game.relations.some((r) => r.stance === "war" && (r.a === playerId || r.b === playerId)) ? "tense" : "calm";
}
