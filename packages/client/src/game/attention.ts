import { CONTENT } from "@game/content";
import { type FleetId, type GameState, type PlanetId, fleetStats } from "@game/sim";
import { PLAYER_ID } from "./player";

/** Something the player may want to see to before ending the cycle. */
export type Attention =
  | { kind: "research" }
  | { kind: "idleColony"; planetId: PlanetId }
  | { kind: "offers"; count: number }
  | { kind: "idleSettler"; fleetId: FleetId };

/**
 * What's worth a look before the cycle ends, most pressing first: no research
 * chosen, colonies with nothing to build (their industry is lost), offers
 * awaiting an answer, and colony ships with no orders. Pass the game with the
 * player's pending orders applied, so a hint clears as soon as it's dealt with.
 */
export function attention(game: GameState): Attention[] {
  const me = game.empires.find((e) => e.id === PLAYER_ID);
  if (!me || me.eliminated || game.victory) return [];
  const out: Attention[] = [];

  const unknown = Object.keys(CONTENT.techs).some((t) => !me.research.known.includes(t));
  if (me.research.queue.length === 0 && unknown) out.push({ kind: "research" });

  for (const c of game.colonies) {
    if (c.empireId === PLAYER_ID && c.queue.length === 0) out.push({ kind: "idleColony", planetId: c.planetId });
  }

  const offers = game.proposals.filter((p) => p.to === PLAYER_ID && p.turn < game.turn).length;
  if (offers > 0) out.push({ kind: "offers", count: offers });

  for (const f of game.fleets) {
    if (f.empireId !== PLAYER_ID || f.route.length > 0 || f.progress > 0 || f.colonize !== null) continue;
    if (fleetStats(me, f).colonizers.length > 0) out.push({ kind: "idleSettler", fleetId: f.id });
  }
  return out;
}
