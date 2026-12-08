import type { TechId } from "@game/content";
import { contacts, hasAbility } from "../diplomacy/relations";
import type { Empire, GameState } from "../state";
import { tech } from "./research";

/**
 * What a tech costs this empire. A mind-linked species pays half for anything
 * an empire it has met already knows.
 */
export function techCost(state: Pick<GameState, "relations" | "empires">, empire: Empire, id: TechId): number {
  const base = tech(id).cost;
  if (!hasAbility(empire, "mindLink")) return base;
  const known = contacts(state, empire.id).some((other) =>
    state.empires.find((e) => e.id === other)?.research.known.includes(id),
  );
  return known ? Math.ceil(base / 2) : base;
}
