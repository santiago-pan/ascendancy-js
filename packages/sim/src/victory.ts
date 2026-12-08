import { CONTENT, type BuildingId } from "@game/content";
import type { PlanetId } from "./galaxy/types";
import type { EmpireId, GameState } from "./state";
import type { Phase } from "./turn";

export type VictoryKind = "conquest" | "ascension" | "score";

export interface Victory {
  winner: EmpireId;
  kind: VictoryKind;
  /** The turn it was won on. */
  turn: number;
}

/** Buildings whose completion wins the game. */
export const VICTORY_BUILDINGS: readonly BuildingId[] = Object.entries(CONTENT.buildings)
  .filter(([, b]) => b.victory)
  .map(([id]) => id)
  .sort();

export const isVictoryBuilding = (id: BuildingId): boolean => VICTORY_BUILDINGS.includes(id);

/** What an empire is worth at the end of a game decided by the turn limit. */
export function score(state: Pick<GameState, "colonies" | "empires">, empireId: EmpireId): number {
  const s = CONTENT.victory.score;
  const empire = state.empires.find((e) => e.id === empireId);
  if (!empire || empire.eliminated) return 0;
  let total = empire.research.known.length * s.tech;
  for (const c of state.colonies) if (c.empireId === empireId) total += s.colony + c.population * s.population;
  return total;
}

/** Empires ranked by score, best first (ties by id). */
export function standings(state: Pick<GameState, "colonies" | "empires">): { empireId: EmpireId; score: number }[] {
  return state.empires
    .map((e) => ({ empireId: e.id, score: score(state, e.id) }))
    .sort((a, b) => b.score - a.score || (a.empireId < b.empireId ? -1 : 1));
}

/**
 * Keystone gates being raised, which everyone is told about. Progress is the
 * percentage done when the gate is at the head of the colony's queue.
 */
export function keystoneSites(state: GameState): { empireId: EmpireId; planetId: PlanetId; percent: number }[] {
  const out: { empireId: EmpireId; planetId: PlanetId; percent: number }[] = [];
  for (const c of state.colonies) {
    const i = c.queue.findIndex((q) => q.kind === "building" && isVictoryBuilding(q.building));
    if (i < 0) continue;
    const item = c.queue[i]!;
    const cost = item.kind === "building" ? CONTENT.buildings[item.building]!.cost : 1;
    out.push({ empireId: c.empireId, planetId: c.planetId, percent: i === 0 ? Math.min(99, Math.floor((c.progress * 100) / cost)) : 0 });
  }
  return out;
}

/**
 * Decides the game once the turn is over: a completed keystone gate first
 * (the highest score wins if two finish together), then the last empire
 * standing, then the best score once the turn limit is reached.
 */
export const victoryPhase: Phase = (draft, ctx) => {
  if (draft.victory) return;
  const alive = draft.empires.filter((e) => !e.eliminated);
  const ranked = standings(draft).map((s) => s.empireId);
  const won = (winner: EmpireId, kind: VictoryKind) => {
    draft.victory = { winner, kind, turn: draft.turn };
    for (const e of draft.empires) ctx.events.push({ type: "GameWon", empireId: e.id, winner, kind });
  };

  const ascended = new Set(
    draft.colonies
      .filter((c) => !draft.empires.find((e) => e.id === c.empireId)?.eliminated)
      .filter((c) => c.tiles.some((t) => t.building !== null && isVictoryBuilding(t.building)))
      .map((c) => c.empireId),
  );
  if (ascended.size > 0) return won(ranked.find((id) => ascended.has(id))!, "ascension");
  if (draft.empires.length > 1 && alive.length === 1) return won(alive[0]!.id, "conquest");
  if (draft.turnLimit !== null && draft.turn >= draft.turnLimit) return won(ranked[0]!, "score");
};
