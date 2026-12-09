import { CONTENT } from "@game/content";
import {
  type Colony,
  type Empire,
  type Fleet,
  type ShipDesign,
  type SystemId,
  colonyDefense,
  designStats,
  findDesign,
  garrison,
  isStationary,
  keystoneSites,
  planRoute,
} from "@game/sim";
import {
  type Ai,
  destination,
  issue,
  knownEnemyColonies,
  knownForeignColonies,
  myColonies,
  myFleets,
  rival,
  systemOf,
  visibleEnemyFleets,
  visibleForeignFleets,
} from "./context";
import { bestDesign, roleOf } from "./designs";
import { dangerousSystems, fleetKind, moveSafely } from "./fleets";
import { pathAvoiding, planetValue } from "./map";
import type { ShipDemand } from "./production";

/** A body of guns and hit points, for sizing up a fight. */
export interface Force {
  guns: number[];
  hp: number;
  /** Hit-point-weighted average shield. */
  shield: number;
  troops: number;
}

export const emptyForce = (): Force => ({ guns: [], hp: 0, shield: 0, troops: 0 });

function addStats(f: Force, s: { weapons: number[]; hp: number; shield: number; troops: number }, hp = s.hp): void {
  f.shield = f.hp + hp > 0 ? (f.shield * f.hp + s.shield * hp) / (f.hp + hp) : 0;
  f.hp += hp;
  f.guns.push(...s.weapons);
  f.troops += s.troops;
}

export function addFleet(f: Force, owner: Empire, fleet: Fleet): Force {
  for (const ship of fleet.ships) {
    const s = designStats(findDesign(owner, ship.design)!);
    addStats(f, s, s.hp - ship.damage);
  }
  return f;
}

export function addDesign(f: Force, design: ShipDesign, count = 1): Force {
  const s = designStats(design);
  for (let i = 0; i < count; i++) addStats(f, s);
  return f;
}

export function addColony(f: Force, colony: Colony): Force {
  const d = colonyDefense(colony);
  if (d.structure > 0) addStats(f, { weapons: d.guns, hp: d.structure, shield: d.shield, troops: 0 });
  return f;
}

/** Damage a force deals each round to targets with this shield. */
export function damagePerRound(guns: readonly number[], shield: number): number {
  const min = CONTENT.combat.minDamage;
  // Guns miss now and then: count a typical hit rate.
  return guns.reduce((sum, g) => sum + Math.max(min, g - shield), 0) * CONTENT.combat.accuracy;
}

/** How hard a force hits another, over how long it lasts: Lanchester's square law, roughly. */
export const strength = (a: Force, b: Force): number => damagePerRound(a.guns, Math.floor(b.shield)) * a.hp;

/**
 * Whether `ours` should win against `theirs` by the margin this AI wants, and
 * can silence their guns within one battle.
 */
export function outmatches(ours: Force, theirs: Force, margin: number): boolean {
  if (theirs.guns.length === 0) return true;
  if (strength(ours, theirs) < margin * strength(theirs, ours)) return false;
  return damagePerRound(ours.guns, Math.floor(theirs.shield)) * CONTENT.combat.maxRounds >= theirs.hp * 1.2;
}

/** Everything hostile this empire knows of in a system. */
function enemyForceAt(ai: Ai, systemId: SystemId): Force {
  const f = emptyForce();
  for (const c of knownEnemyColonies(ai)) if (systemOf(ai, c) === systemId) addColony(f, c);
  for (const fleet of visibleEnemyFleets(ai)) {
    if (fleet.systemId !== systemId) continue;
    addFleet(f, ai.state.empires.find((e) => e.id === fleet.empireId)!, fleet);
  }
  return f;
}

/**
 * How exposed a colony's system is: 2 with rivals (enemies, or neighbours
 * without a peace) next door, 1 with rivals within three jumps, plus one for
 * the homeworld when there's any threat.
 */
export function threatLevel(ai: Ai, colony: Colony): number {
  const enemy = new Set<SystemId>([
    ...knownForeignColonies(ai).filter((c) => rival(ai, c.empireId)).map((c) => systemOf(ai, c)),
    ...visibleForeignFleets(ai).filter((f) => rival(ai, f.empireId)).map((f) => f.systemId),
  ]);
  if (enemy.size === 0) return 0;
  const hops = ai.hops(systemOf(ai, colony));
  let nearest = Infinity;
  for (const s of enemy) if (hops[s]! >= 0) nearest = Math.min(nearest, hops[s]!);
  const level = nearest <= 1 ? 2 : nearest <= 3 ? 1 : 0;
  return level > 0 && colony.planetId === ai.empire.homePlanetId ? level + 1 : level;
}

/** Ships of each role the empire has waiting in colony queues. */
export function queuedDesigns(ai: Ai): ShipDesign[] {
  const out: ShipDesign[] = [];
  for (const c of myColonies(ai)) {
    for (const q of c.queue) {
      if (q.kind !== "ship") continue;
      const d = findDesign(ai.empire, q.design);
      if (d) out.push(d);
    }
  }
  return out;
}

interface Target {
  systemId: SystemId;
  /** The easiest colony to take there. */
  colony: Colony;
}

function easiestColonyAt(ai: Ai, systemId: SystemId): Colony | undefined {
  return knownEnemyColonies(ai)
    .filter((c) => systemOf(ai, c) === systemId)
    .sort((a, b) => garrison(a) - garrison(b) || a.planetId - b.planetId)[0];
}

/**
 * Keep going after a target already under way while it can still be won;
 * otherwise pick the best value for the effort, nearest where most of the army
 * is gathering. Targets the army couldn't beat now count for much less.
 */
function chooseTarget(ai: Ai, army: Fleet[], strengthNow: Force): Target | null {
  const margin = ai.personality.aggression;
  for (const f of army) {
    const colony = easiestColonyAt(ai, destination(f));
    if (colony && outmatches(strengthNow, enemyForceAt(ai, destination(f)), 1)) return { systemId: destination(f), colony };
  }
  // Where the army is gathering (counting fleets on their way), so the choice holds while it moves.
  const hpAt = new Map<SystemId, number>();
  for (const f of army) hpAt.set(destination(f), (hpAt.get(destination(f)) ?? 0) + addFleet(emptyForce(), ai.empire, f).hp);
  const base = [...hpAt].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? ai.empire.homeSystemId;
  let best: { t: Target; score: number } | null = null;
  const gates = new Set(keystoneSites(ai.state).map((s) => s.planetId));
  for (const c of knownEnemyColonies(ai)) {
    const systemId = systemOf(ai, c);
    const dist = ai.distances(base)[systemId]!;
    if (dist === Infinity) continue;
    const e = enemyForceAt(ai, systemId);
    const effort = 1 + e.hp * (1 + damagePerRound(e.guns, 0)) / 20 + garrison(c) * 3;
    // A keystone gate going up is worth stopping above anything else.
    const gate = gates.has(c.planetId) ? 4 : 1;
    const value = gate * (planetValue(ai.state.seed, ai.state.galaxy.planets[c.planetId]!) + c.population * 2);
    const feasible = outmatches(strengthNow, e, margin) ? 1 : 0.05;
    const score = (feasible * value) / effort / (1 + dist / 400);
    if (!best || score > best.score || (score === best.score && c.planetId < best.t.colony.planetId)) {
      best = { t: { systemId, colony: c }, score };
    }
  }
  return best?.t ?? null;
}

/** Ships of best design to add to a force until it outmatches the enemy, up to a limit. */
function shipsToWin(ours: Force, theirs: Force, design: ShipDesign | undefined, margin: number, limit: number): number {
  if (outmatches(ours, theirs, margin)) return 0;
  if (!design) return limit;
  const f: Force = { ...ours, guns: [...ours.guns] };
  for (let k = 1; k <= limit; k++) {
    addDesign(f, design);
    if (outmatches(f, theirs, margin)) return k;
  }
  return limit;
}

/**
 * The army: merge ships that share a system, defend colonies under attack, and
 * gather at the colony nearest the chosen target until strong enough to take it.
 * Returns the warships and landers it wants in total.
 */
export function planMilitary(ai: Ai): ShipDemand[] {
  const p = ai.personality;
  const isArmy = (f: Fleet) => fleetKind(ai, f) === "army";
  const armed = (f: Fleet) => addFleet(emptyForce(), ai.empire, f).guns.length > 0;

  // Ships holding at the same place in a system fight better as one fleet.
  const bySystem = new Map<string, Fleet[]>();
  for (const f of myFleets(ai)) {
    if (!isArmy(f) || !isStationary(f)) continue;
    const place = `${f.systemId}:${f.orbit}:${f.bound}`;
    bySystem.set(place, [...(bySystem.get(place) ?? []), f]);
  }
  for (const group of bySystem.values()) {
    for (const f of group.slice(1)) issue(ai, { type: "MergeFleets", fleetId: f.id, into: group[0]!.id });
  }

  const army = myFleets(ai).filter(isArmy);
  const colonies = myColonies(ai);
  if (colonies.length === 0) return [];
  const total = emptyForce();
  for (const f of army) addFleet(total, ai.empire, f);
  const queued = queuedDesigns(ai);
  const planned = { ...total, guns: [...total.guns] };
  for (const d of queued) if (roleOf(designStats(d)) === "warship") addDesign(planned, d);

  const warship = bestDesign(ai, "warship");
  const lander = bestDesign(ai, "lander");
  const count = (role: string) =>
    army.reduce((n, f) => n + f.ships.filter((s) => roleOf(designStats(findDesign(ai.empire, s.design)!)) === role).length, 0) +
    queued.filter((d) => roleOf(designStats(d)) === role).length;
  const warships = count("warship");
  const landers = count("lander");

  const baseline = Math.min(
    4 + 3 * colonies.length,
    Math.floor(p.military * (0.5 + colonies.length * 0.5 + ai.state.turn / 30)),
  );
  const demands: ShipDemand[] = [];
  const free = new Set(army.filter(isStationary).map((f) => f.id));
  const danger = dangerousSystems(ai);
  /** Order a fleet somewhere, unless it's already there or on its way. Only an attack goes through enemy guns. */
  const moveTo = (f: Fleet, to: SystemId, attack = false) => {
    free.delete(f.id);
    if (destination(f) === to) return;
    if (attack || moveSafely(ai, f, to, danger)) {
      if (attack) issue(ai, { type: "MoveFleet", fleetId: f.id, to });
      return;
    }
    // No safe way round: fight through if strong enough for everything on the way, otherwise wait for company.
    const route = planRoute(ai.state, f, to) ?? [];
    const force = addFleet(emptyForce(), ai.empire, f);
    if (route.every((s) => !danger.has(s) || outmatches(force, enemyForceAt(ai, s), 1.2))) {
      issue(ai, { type: "MoveFleet", fleetId: f.id, to });
    }
  };

  // Defence first: enemy warships sitting in one of our systems.
  let defend: { systemId: SystemId; force: Force; s: number } | null = null;
  const ours = new Set(colonies.map((c) => systemOf(ai, c)));
  for (const fleet of visibleEnemyFleets(ai)) {
    if (!ours.has(fleet.systemId)) continue;
    const owner = ai.state.empires.find((e) => e.id === fleet.empireId)!;
    const force = addFleet(emptyForce(), owner, fleet);
    if (force.guns.length === 0) continue;
    const local = emptyForce();
    for (const c of colonies) if (systemOf(ai, c) === fleet.systemId) addColony(local, c);
    if (outmatches(local, force, 1)) continue;
    const s = strength(force, total);
    if (!defend || s > defend.s) defend = { systemId: fleet.systemId, force, s };
  }
  let target = chooseTarget(ai, army, planned);
  if (defend) {
    // Enemy warships in a system we share with their colony: that colony is the fight to win.
    const shared = easiestColonyAt(ai, defend.systemId);
    if (shared) {
      target = { systemId: defend.systemId, colony: shared };
    } else {
      if (outmatches(total, defend.force, 0.8)) {
        // Fleets besieging an enemy colony stay at it.
        for (const f of army) if (free.has(f.id) && !easiestColonyAt(ai, f.systemId)) moveTo(f, defend.systemId);
      }
      const k = shipsToWin(planned, defend.force, warship, 1, 6);
      demands.push({ role: "warship", total: Math.max(baseline, warships + k), urgent: true, near: defend.systemId });
      return demands;
    }
  }

  // Gather at the safe colony nearest the target (or any colony, if none is safe).
  const safe = [...ours].filter((s) => !danger.has(s));
  const rally = target
    ? (safe.length > 0 ? safe : [...ours]).sort(
        (a, b) => ai.distances(a)[target.systemId]! - ai.distances(b)[target.systemId]! || a - b,
      )[0]!
    : ai.empire.homeSystemId;

  if (!target) {
    for (const f of army) if (free.has(f.id)) moveTo(f, rally);
    demands.push({ role: "warship", total: baseline, urgent: false, near: rally });
    return demands;
  }

  const enemy = enemyForceAt(ai, target.systemId);
  const defenders = garrison(target.colony);
  // Build troops with a margin, since the garrison keeps growing while they're on their way; launch with a little less.
  const troopsNeeded = Math.ceil((defenders + 1) * CONTENT.ai.planning.landerMargin) + 4;
  const troopsToLaunch = Math.ceil((defenders + 1) * 1.15) + 2;

  // Fleets already at the target: land troops when they're enough, fall back when beaten.
  const sieging = army.filter((f) => isStationary(f) && f.systemId === target.systemId);
  for (const f of sieging) {
    free.delete(f.id);
    const force = addFleet(emptyForce(), ai.empire, f);
    const weakest = easiestColonyAt(ai, target.systemId);
    if (weakest && force.troops > garrison(weakest)) {
      issue(ai, { type: "Invade", fleetId: f.id, planetId: weakest.planetId });
    } else if (force.guns.length === 0 || !outmatches(force, enemy, 0.5)) {
      if (rally !== target.systemId) moveTo(f, rally);
    }
  }

  // Gather at the rally point; go once the gathered force is enough, or to reinforce a siege.
  const gathered = emptyForce();
  const atRally = army.filter((f) => free.has(f.id) && f.systemId === rally);
  for (const f of atRally) addFleet(gathered, ai.empire, f);
  const siegeOn = sieging.some(armed);
  const ready = outmatches(gathered, enemy, p.aggression) && gathered.troops >= troopsToLaunch;
  // Reinforcements for a siege go when armed, or when the way there is clear; otherwise troop ships wait for an escort.
  const clearRoad = (planRoute(ai.state, { systemId: rally, route: [], progress: 0 }, target.systemId) ?? [])
    .slice(0, -1)
    .every((s) => !danger.has(s));
  let escortWanted = false;
  for (const f of atRally) {
    if (ready || (siegeOn && (armed(f) || clearRoad))) moveTo(f, target.systemId, true);
    else if (siegeOn) escortWanted = true;
  }
  for (const f of atRally) free.delete(f.id);
  for (const f of army) if (free.has(f.id)) moveTo(f, rally);

  const k = shipsToWin(planned, enemy, warship, p.aggression, 8);
  const where = { sieging: 0, rally: 0, moving: 0, elsewhere: 0 };
  for (const f of army) {
    const hp = addFleet(emptyForce(), ai.empire, f).hp;
    if (!isStationary(f)) where.moving += hp;
    else if (f.systemId === target.systemId) where.sieging += hp;
    else if (f.systemId === rally) where.rally += hp;
    else where.elsewhere += hp;
  }
  ai.notes.military = {
    where,
    target: target.colony.planetId,
    targetSystem: target.systemId,
    rally,
    enemy: { guns: enemy.guns.length, hp: enemy.hp, shield: enemy.shield },
    gathered: { guns: gathered.guns.length, hp: gathered.hp, troops: gathered.troops },
    total: { guns: total.guns.length, hp: total.hp, troops: total.troops },
    troopsNeeded,
    ready,
    siegeOn,
    shipsToWin: k,
  };
  const warshipDemand: ShipDemand = {
    role: "warship",
    total: Math.max(baseline, warships + k) + (escortWanted ? 1 : 0),
    urgent: defend !== null || escortWanted,
    near: rally,
  };
  // Troops are worth building once the warships could at least hold their own there; during a siege they come first.
  // Troop ships stuck somewhere with no safe way to the rally don't count.
  if (lander && shipsToWin(planned, enemy, warship, 1, 2) <= 1) {
    const usable = army
      .filter((f) => !isStationary(f) || f.systemId === rally || f.systemId === target.systemId || pathAvoiding(ai.state.galaxy, f.systemId, rally, danger))
      .reduce((n, f) => n + addFleet(emptyForce(), ai.empire, f).troops, 0);
    const troops = usable + queued.filter((d) => roleOf(designStats(d)) === "lander").reduce((n, d) => n + designStats(d).troops, 0);
    const more = Math.max(0, Math.ceil((troopsNeeded - troops) / designStats(lander).troops));
    demands.push({ role: "lander", total: landers + more, urgent: siegeOn, near: rally });
  }
  demands.push(warshipDemand);
  return demands;
}
