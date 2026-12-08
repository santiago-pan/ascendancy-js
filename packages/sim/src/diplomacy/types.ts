import type { TreatyId } from "@game/content";

/**
 * Where two empires stand. Neutral is how they start on meeting: no treaty,
 * but no fighting either. Only empires at war fight, blockade and invade.
 */
export type Stance = "neutral" | "war" | "peace" | "alliance";

/** Two empires that have met. One per pair, with a < b; kept sorted. */
export interface Relation {
  a: string;
  b: string;
  /** Turn of first contact. */
  met: number;
  /** Turn the current stance began. */
  since: number;
  stance: Stance;
  trade: boolean;
  research: boolean;
  /** How a feels about b, and how b feels about a. From -limit to +limit. */
  attitude: [number, number];
}

/** A treaty offered this turn, which the other side can accept during the next. */
export interface Proposal {
  from: string;
  to: string;
  treaty: TreatyId;
  /** Turn it was made. */
  turn: number;
}
