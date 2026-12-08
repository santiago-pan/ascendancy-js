import { CONTENT, type EventEffect } from "@game/content";
import { adjustAttitude, contacts, findRelation } from "../diplomacy/relations";
import type { Colony } from "../colony/types";
import { hopDistances, laneAdjacency } from "../galaxy/graph";
import type { PlanetId, SystemId } from "../galaxy/types";
import { designStats } from "../ships/design";
import { explore } from "../ships/explore";
import { findDesign } from "../ships/fleet";
import type { Fleet, FleetId } from "../ships/types";
import type { Empire, GameState } from "../state";
import type { Rng } from "../rng";
import type { Phase, TurnEvent } from "../turn";

/** Where an event struck. */
interface Target {
  planetId: PlanetId | null;
  systemId: SystemId | null;
  fleetId: FleetId | null;
}

const NONE: Target = { planetId: null, systemId: null, fleetId: null };

function targets(state: GameState, empire: Empire, effect: EventEffect): Target[] {
  const colonies = state.colonies.filter((c) => c.empireId === empire.id);
  const at = (c: Colony): Target => ({ planetId: c.planetId, systemId: state.galaxy.planets[c.planetId]!.systemId, fleetId: null });
  switch (effect.kind) {
    case "progress":
      return colonies.filter((c) => c.queue.length > 0 && (effect.amount > 0 || c.progress > 0)).map(at);
    case "population":
      return colonies.filter((c) => effect.amount > 0 || c.population > CONTENT.colony.minPopulation).map(at);
    case "stockpile":
      return [NONE];
    case "explore":
      return empire.explored.length < state.galaxy.systems.length ? [NONE] : [];
    case "fleetDamage": {
      const home = new Set(colonies.map((c) => state.galaxy.planets[c.planetId]!.systemId));
      return state.fleets
        .filter((f) => f.empireId === empire.id && f.progress === 0 && !home.has(f.systemId) && canDamage(empire, f))
        .map((f) => ({ planetId: null, systemId: f.systemId, fleetId: f.id }));
    }
    case "attitude":
      return contacts(state, empire.id).length > 0 ? [NONE] : [];
  }
}

const canDamage = (empire: Empire, f: Fleet) =>
  f.ships.some((s) => s.damage < designStats(findDesign(empire, s.design)!).hp - 1);

/** Apply an effect; returns the amount it actually came to. */
function apply(state: GameState, empire: Empire, effect: EventEffect, t: Target): number {
  const colony = t.planetId !== null ? state.colonies.find((c) => c.planetId === t.planetId)! : null;
  switch (effect.kind) {
    case "progress": {
      const before = colony!.progress;
      colony!.progress = Math.max(0, before + effect.amount);
      return Math.abs(colony!.progress - before);
    }
    case "population": {
      const before = colony!.population;
      colony!.population = Math.max(CONTENT.colony.minPopulation, before + effect.amount);
      return Math.abs(colony!.population - before);
    }
    case "stockpile":
      empire.stockpile[effect.resource] += effect.amount;
      return effect.amount;
    case "explore": {
      const hops = hopDistances(laneAdjacency(state.galaxy), empire.homeSystemId);
      const known = new Set(empire.explored);
      const next = state.galaxy.systems
        .map((s) => s.id)
        .filter((id) => !known.has(id))
        .sort((a, b) => (hops[a]! < 0 ? Infinity : hops[a]!) - (hops[b]! < 0 ? Infinity : hops[b]!) || a - b)
        .slice(0, effect.amount);
      explore(empire, next);
      return next.length;
    }
    case "fleetDamage": {
      const fleet = state.fleets.find((f) => f.id === t.fleetId)!;
      for (const ship of fleet.ships) {
        const hp = designStats(findDesign(empire, ship.design)!).hp;
        ship.damage = Math.min(hp - 1, ship.damage + effect.amount);
      }
      return effect.amount;
    }
    case "attitude":
      for (const other of contacts(state, empire.id)) adjustAttitude(findRelation(state, other, empire.id)!, other, effect.amount);
      return Math.abs(effect.amount);
  }
}

/** Make one event happen to an empire, if it has anything for it to strike. */
export function strike(state: GameState, empire: Empire, eventId: string, rng: Rng): TurnEvent | null {
  const event = CONTENT.events.events[eventId];
  if (!event) throw new Error(`unknown event "${eventId}"`);
  const options = targets(state, empire, event.effect);
  if (options.length === 0) return null;
  const target = rng.pick(options);
  const amount = apply(state, empire, event.effect, target);
  return { type: "RandomEvent", empireId: empire.id, event: eventId, ...target, amount };
}

/**
 * Random events: each turn from `minTurn`, every empire has a `chance` in a
 * hundred of one, picked by weight from those that have something to strike.
 */
export const eventsPhase: Phase = (draft, ctx) => {
  const rules = CONTENT.events;
  if (draft.turn < rules.minTurn) return;
  const ids = Object.keys(rules.events).sort();
  for (const empire of draft.empires) {
    if (empire.eliminated) continue;
    if (!ctx.rng.chance(rules.chance / 100)) continue;
    const options = ids.filter((id) => targets(draft, empire, rules.events[id]!.effect).length > 0);
    if (options.length === 0) continue;
    let roll = ctx.rng.int(1, options.reduce((n, id) => n + rules.events[id]!.weight, 0));
    const chosen = options.find((id) => (roll -= rules.events[id]!.weight) <= 0)!;
    ctx.events.push(strike(draft, empire, chosen, ctx.rng)!);
  }
};
