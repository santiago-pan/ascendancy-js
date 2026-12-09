import type { CombatRules } from "@game/content";
import type { Rng } from "../rng";

/** One gun: a ship's weapon part, or a colony's defence building. */
export interface Gun {
  /** The part or building it comes from. */
  part: string;
  name: string;
  /** Damage of a hit, before shields. */
  damage: number;
  /** Chance to hit a target that isn't evading, from 0 to 1. */
  accuracy: number;
  /** Points of the target's shield this gun ignores. */
  pierce: number;
  /** Points of shield each hit strips from the target for the rest of the battle. */
  drain: number;
}

/** Anything that takes part in a battle: a ship, or a colony's defences. */
export interface Combatant {
  /** Unique within the battle, e.g. "s12" for ship 12, "p3" for planet 3. */
  key: string;
  empireId: string;
  kind: "ship" | "colony";
  name: string;
  /** The ship's hull part, so a viewer can draw it; null for a colony. */
  hull: string | null;
  guns: Gun[];
  shield: number;
  maxHp: number;
  hp: number;
}

export interface Shot {
  from: string;
  to: string;
  /** Which of the shooter's guns. */
  gun: number;
  hit: boolean;
  /** Damage done; 0 for a miss. */
  damage: number;
  /** Shield stripped by this hit. */
  drain: number;
}

export interface BattleRound {
  shots: Shot[];
  /** Ships that evaded this round instead of firing. */
  evading: string[];
}

/**
 * Everything needed to replay a battle: who was there, every shot fired, and
 * how it ended. Plain data, so it travels in turn events.
 */
export interface BattleReport {
  systemId: number;
  /** Empires that took part, sorted. */
  empires: string[];
  /** The empires each one fires on. */
  foes: Record<string, string[]>;
  /** As they stood when the battle began. */
  combatants: Combatant[];
  rounds: BattleRound[];
  /** Hit points left per combatant key. */
  final: Record<string, number>;
}

/** What one combatant does in a round. */
export interface CombatantOrder {
  /** A ship that evades doesn't fire, but is much harder to hit. */
  evade?: boolean;
  /** A target per gun, by key; null holds that gun's fire. A missing or invalid target is chosen automatically. */
  targets?: (string | null)[];
}

/** One empire's orders for a round, by combatant key. Combatants left out fight on their own. */
export type RoundOrders = Record<string, CombatantOrder>;

/** An empire's orders for a whole battle: round by round, or "auto" to let its captains decide. */
export type BattlePlan = "auto" | RoundOrders[];

/** The state of a battle at the start of a round. */
export interface BattleSnapshot {
  round: number;
  /** The battle so far: the rounds already fought. */
  report: BattleReport;
  hp: Record<string, number>;
  shield: Record<string, number>;
}

/** Where a side's orders come from each round; "auto" for the built-in tactics. */
export type OrderSource = (empireId: string, snapshot: BattleSnapshot) => RoundOrders | "auto";

/** Whether two empires fire on each other. The sim passes empires at war; see `atWar`. */
export type Hostility = (a: string, b: string) => boolean;

/** Everyone against everyone: for battles outside a game, as in tests. */
export const everyoneHostile: Hostility = (a, b) => a !== b;

function canFight(alive: readonly Combatant[], hostile: Hostility): boolean {
  return alive.some((c) => c.guns.length > 0 && alive.some((t) => hostile(c.empireId, t.empireId)));
}

/** Whether these combatants would fight at all. */
export function battleLikely(combatants: readonly Combatant[], hostile: Hostility = everyoneHostile): boolean {
  return canFight(combatants.filter((c) => c.hp > 0), hostile);
}

/** The chance a gun hits a target, which may be evading. */
export function hitChance(gun: Gun, evading: boolean, rules: CombatRules): number {
  return gun.accuracy * (evading ? rules.evadeFactor : 1);
}

/** Damage a hit does through a shield. */
export function hitDamage(gun: Gun, shield: number, rules: CombatRules): number {
  return Math.max(rules.minDamage, gun.damage - Math.max(0, shield - gun.pierce));
}

/** Damage a gun can be expected to do to a target in a round. */
export function expectedDamage(gun: Gun, shield: number, evading: boolean, rules: CombatRules): number {
  return hitChance(gun, evading, rules) * hitDamage(gun, shield, rules);
}

/** Whether a combatant has anything to decide in a round: ships can evade, and anything armed can pick targets. */
export function hasChoices(c: Combatant): boolean {
  return c.kind === "ship" || c.guns.length > 0;
}

/**
 * The built-in tactics, for the AI and for anything a player leaves to its
 * captains. Unarmed ships evade. Guns concentrate fire: each goes where it
 * does the most good, weighing the damage it would do, how dangerous the
 * target is and how close it is to going down, and skipping targets already
 * finished by guns assigned before it.
 */
export function autoOrders(
  empireId: string,
  alive: readonly Combatant[],
  shield: Readonly<Record<string, number>>,
  rules: CombatRules,
  hostile: Hostility = everyoneHostile,
): RoundOrders {
  const orders: RoundOrders = {};
  const enemies = alive.filter((t) => hostile(empireId, t.empireId));
  const threat = (t: Combatant) =>
    t.guns.reduce((n, g) => n + g.accuracy * g.damage, 0);
  const planned = new Map<string, number>();
  for (const c of alive) {
    if (c.empireId !== empireId) continue;
    if (c.guns.length === 0) {
      if (c.kind === "ship") orders[c.key] = { evade: true };
      continue;
    }
    const targets: (string | null)[] = [];
    for (const gun of c.guns) {
      let best: Combatant | null = null;
      let bestScore = -Infinity;
      for (const t of enemies) {
        const left = t.hp - (planned.get(t.key) ?? 0);
        const expected = expectedDamage(gun, shield[t.key] ?? t.shield, false, rules);
        // Already finished by guns aimed before this one: only worth it if nothing else is.
        const score = left <= 0 ? -1 / (1 + expected) : (expected * (1 + threat(t))) / Math.max(left, expected);
        if (score > bestScore) {
          bestScore = score;
          best = t;
        }
      }
      targets.push(best?.key ?? null);
      if (best) planned.set(best.key, (planned.get(best.key) ?? 0) + expectedDamage(gun, shield[best.key] ?? best.shield, false, rules));
    }
    orders[c.key] = { targets };
  }
  return orders;
}

/**
 * Fight a battle. Rounds are simultaneous: each side gives its orders (from
 * `orders`, or the built-in tactics), then every gun of everyone not evading
 * fires at its target and may miss; evading ships are harder to hit. A shield
 * soaks that much of each hit, less a gun's pierce, down to the minimum
 * damage, and ion hits wear it down. All damage lands at once. Destroyed ships
 * and silenced colonies stop firing. The battle ends when no one can fire on
 * an enemy, or after the round limit.
 *
 * Mutates the combatants' hp. `orders` may throw to stop the battle midway.
 */
export function fight(
  systemId: number,
  combatants: Combatant[],
  rng: Rng,
  rules: CombatRules,
  hostile: Hostility = everyoneHostile,
  orders: OrderSource = () => "auto",
): BattleReport {
  const empires = [...new Set(combatants.map((c) => c.empireId))].sort();
  const report: BattleReport = {
    systemId,
    empires,
    foes: Object.fromEntries(empires.map((e) => [e, empires.filter((o) => hostile(e, o))])),
    combatants: combatants.map((c) => ({ ...c, guns: c.guns.map((g) => ({ ...g })) })),
    rounds: [],
    final: {},
  };
  const shield: Record<string, number> = Object.fromEntries(combatants.map((c) => [c.key, c.shield]));

  for (let round = 0; round < rules.maxRounds; round++) {
    const alive = combatants.filter((c) => c.hp > 0);
    if (!canFight(alive, hostile)) break;
    const isAlive = new Set(alive.map((c) => c.key));
    const byKey = new Map(alive.map((c) => [c.key, c]));

    // Everyone's orders, given before anyone fires.
    const given = new Map<string, CombatantOrder>();
    for (const empireId of report.empires) {
      if (!alive.some((c) => c.empireId === empireId && hasChoices(c))) continue;
      const snapshot: BattleSnapshot = {
        round,
        report,
        hp: Object.fromEntries(combatants.map((c) => [c.key, c.hp])),
        shield: { ...shield },
      };
      const chosen = orders(empireId, snapshot);
      const auto = autoOrders(empireId, alive, shield, rules, hostile);
      for (const c of alive) {
        if (c.empireId !== empireId) continue;
        const mine = chosen === "auto" ? undefined : chosen[c.key];
        given.set(c.key, mine ?? auto[c.key] ?? {});
        // Gaps and bad targets in a player's orders fall back to the captain's choice.
        if (mine && c.guns.length > 0) {
          const fallback = auto[c.key]?.targets ?? [];
          const targets = c.guns.map((_, i) => {
            const t = mine.targets?.[i];
            if (t === null) return null;
            const target = t === undefined ? undefined : byKey.get(t);
            return target && hostile(c.empireId, target.empireId) ? t! : (fallback[i] ?? null);
          });
          given.set(c.key, { ...(mine.evade ? { evade: true } : {}), targets });
        }
      }
    }

    const evading = new Set(alive.filter((c) => c.kind === "ship" && given.get(c.key)?.evade).map((c) => c.key));
    const shots: Shot[] = [];
    const damage = new Map<string, number>();
    const drained = new Map<string, number>();
    for (const c of alive) {
      if (c.guns.length === 0 || evading.has(c.key)) continue;
      const targets = given.get(c.key)?.targets ?? [];
      c.guns.forEach((gun, i) => {
        const to = targets[i];
        if (!to || !isAlive.has(to)) return;
        const hit = rng.nextFloat() < hitChance(gun, evading.has(to), rules);
        const d = hit ? hitDamage(gun, shield[to]!, rules) : 0;
        const drain = hit ? Math.min(gun.drain, Math.max(0, shield[to]! - (drained.get(to) ?? 0))) : 0;
        shots.push({ from: c.key, to, gun: i, hit, damage: d, drain });
        damage.set(to, (damage.get(to) ?? 0) + d);
        if (drain > 0) drained.set(to, (drained.get(to) ?? 0) + drain);
      });
    }
    for (const c of alive) c.hp = Math.max(0, c.hp - (damage.get(c.key) ?? 0));
    for (const [key, d] of drained) shield[key] = Math.max(0, shield[key]! - d);
    report.rounds.push({ shots, evading: [...evading].sort() });
  }

  for (const c of combatants) report.final[c.key] = c.hp;
  return report;
}

/** Hit points and shields of every combatant after `round` rounds of a report (0: as the battle began). */
export function battleStateAt(report: BattleReport, round: number): { hp: Record<string, number>; shield: Record<string, number> } {
  const hp: Record<string, number> = {};
  const shield: Record<string, number> = {};
  for (const c of report.combatants) {
    hp[c.key] = c.hp;
    shield[c.key] = c.shield;
  }
  for (const r of report.rounds.slice(0, round)) {
    for (const s of r.shots) {
      hp[s.to] = Math.max(0, hp[s.to]! - s.damage);
      shield[s.to] = Math.max(0, shield[s.to]! - s.drain);
    }
  }
  return { hp, shield };
}
