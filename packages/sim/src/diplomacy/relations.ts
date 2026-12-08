import { wariness } from "../difficulty";
import { CONTENT, type SpeciesAbility, type TreatyId } from "@game/content";
import type { Empire, GameState } from "../state";
import type { Relation, Stance } from "./types";

/** Whether an empire's species has this ability. */
export function hasAbility(empire: Pick<Empire, "species">, ability: SpeciesAbility): boolean {
  return CONTENT.species[empire.species]?.ability === ability;
}

export function findRelation(state: Pick<GameState, "relations">, x: string, y: string): Relation | undefined {
  const [a, b] = x < y ? [x, y] : [y, x];
  return state.relations.find((r) => r.a === a && r.b === b);
}

/** Where two empires stand; "unmet" before first contact. */
export function stanceBetween(state: Pick<GameState, "relations">, x: string, y: string): Stance | "unmet" {
  return findRelation(state, x, y)?.stance ?? "unmet";
}

/** Whether two empires fight on sight. */
export function atWar(state: Pick<GameState, "relations">, x: string, y: string): boolean {
  return x !== y && stanceBetween(state, x, y) === "war";
}

export function haveMet(state: Pick<GameState, "relations">, x: string, y: string): boolean {
  return x === y || findRelation(state, x, y) !== undefined;
}

/** Empires this one has met. */
export function contacts(state: Pick<GameState, "relations">, empireId: string): string[] {
  return state.relations.flatMap((r) => (r.a === empireId ? [r.b] : r.b === empireId ? [r.a] : []));
}

/** How `from` feels about `to`. */
export function attitude(state: Pick<GameState, "relations">, from: string, to: string): number {
  const r = findRelation(state, from, to);
  if (!r) return 0;
  return r.a === from ? r.attitude[0] : r.attitude[1];
}

export function adjustAttitude(r: Relation, from: string, delta: number): void {
  const limit = CONTENT.diplomacy.attitude.limit;
  const i = r.a === from ? 0 : 1;
  r.attitude[i] = Math.max(-limit, Math.min(limit, r.attitude[i] + delta));
}

/** Whether a treaty is in force between two empires. */
export function hasTreaty(r: Relation | undefined, treaty: TreatyId): boolean {
  if (!r) return false;
  switch (treaty) {
    case "peace":
      return r.stance === "peace" || r.stance === "alliance";
    case "alliance":
      return r.stance === "alliance";
    case "trade":
      return r.trade;
    case "research":
      return r.research;
  }
}

/** Why a treaty can't be offered between two empires as they stand, or null if it can. */
export function treatyProblem(r: Relation | undefined, treaty: TreatyId): string | null {
  if (!r) return "you haven't met them";
  if (hasTreaty(r, treaty)) return "that treaty is already in force";
  switch (treaty) {
    case "peace":
      return null;
    case "trade":
    case "research":
      return hasTreaty(r, "peace") ? null : "you need a peace treaty first";
    case "alliance":
      return r.stance === "peace" ? null : "you need a peace treaty first";
  }
}

/** Put a treaty into force. */
export function signTreaty(r: Relation, treaty: TreatyId, turn: number): void {
  switch (treaty) {
    case "peace":
    case "alliance":
      r.stance = treaty;
      r.since = turn;
      break;
    case "trade":
      r.trade = true;
      break;
    case "research":
      r.research = true;
      break;
  }
}

/** Trade partners an empire has. */
export function tradePartners(state: Pick<GameState, "relations">, empireId: string): number {
  return state.relations.filter((r) => r.trade && (r.a === empireId || r.b === empireId)).length;
}

/** Extra industry percent an empire's colonies get from trade. */
export function tradeBonus(state: Pick<GameState, "relations">, empireId: string): number {
  const d = CONTENT.diplomacy;
  return Math.min(d.tradeCap, tradePartners(state, empireId) * d.tradeIndustry);
}

/** Allies of an empire. */
export function allies(state: Pick<GameState, "relations">, empireId: string): string[] {
  return state.relations.flatMap((r) =>
    r.stance !== "alliance" ? [] : r.a === empireId ? [r.b] : r.b === empireId ? [r.a] : [],
  );
}

/** The starting relation when two empires first meet. Envoys make peace and are liked from the start. */
export function firstContact(state: GameState, x: Empire, y: Empire): Relation {
  const [a, b] = x.id < y.id ? [x, y] : [y, x];
  const envoys = CONTENT.diplomacy.attitude.envoys;
  const peaceful = hasAbility(a, "envoys") || hasAbility(b, "envoys");
  return {
    a: a.id,
    b: b.id,
    met: state.turn,
    since: state.turn,
    stance: peaceful ? "peace" : "neutral",
    trade: false,
    research: false,
    attitude: [
      (hasAbility(b, "envoys") ? envoys : 0) + wariness(state, a, b),
      (hasAbility(a, "envoys") ? envoys : 0) + wariness(state, b, a),
    ],
  };
}

/** Insert keeping relations sorted by (a, b). */
export function addRelation(state: GameState, r: Relation): void {
  const at = state.relations.findIndex((x) => x.a > r.a || (x.a === r.a && x.b > r.b));
  state.relations.splice(at === -1 ? state.relations.length : at, 0, r);
}
