import type { CombatRules } from "@game/content";
import type { Rng } from "../rng";

/** Anything that takes part in a battle: a ship, or a colony's defences. */
export interface Combatant {
  /** Unique within the battle, e.g. "s12" for ship 12, "p3" for planet 3. */
  key: string;
  empireId: string;
  kind: "ship" | "colony";
  name: string;
  /** One entry per gun: the damage it does before shields. */
  weapons: number[];
  shield: number;
  maxHp: number;
  hp: number;
}

export interface Shot {
  from: string;
  to: string;
  damage: number;
}

/**
 * Everything needed to replay a battle: who was there, every shot fired, and
 * how it ended. Plain data, so it travels in turn events.
 */
export interface BattleReport {
  systemId: number;
  /** Empires that took part, sorted. */
  empires: string[];
  /** As they stood when the battle began. */
  combatants: Combatant[];
  rounds: { shots: Shot[] }[];
  /** Hit points left per combatant key. */
  final: Record<string, number>;
}

/** Whether two empires fire on each other. The sim passes empires at war; see `atWar`. */
export type Hostility = (a: string, b: string) => boolean;

/** Everyone against everyone: for battles outside a game, as in tests. */
export const everyoneHostile: Hostility = (a, b) => a !== b;

function canFight(alive: readonly Combatant[], hostile: Hostility): boolean {
  return alive.some((c) => c.weapons.length > 0 && alive.some((t) => hostile(c.empireId, t.empireId)));
}

/** Whether these combatants would fight at all. */
export function battleLikely(combatants: readonly Combatant[], hostile: Hostility = everyoneHostile): boolean {
  return canFight(combatants.filter((c) => c.hp > 0), hostile);
}

/**
 * Fight a battle. Rounds are simultaneous: everyone still standing fires every
 * gun at a random hostile target, then all damage lands at once. A shield
 * soaks that much of each hit, down to the minimum damage. Destroyed ships and
 * silenced colonies stop firing. The battle ends when no one can fire on an
 * enemy, or after the round limit.
 *
 * Mutates the combatants' hp.
 */
export function fight(
  systemId: number,
  combatants: Combatant[],
  rng: Rng,
  rules: CombatRules,
  hostile: Hostility = everyoneHostile,
): BattleReport {
  const report: BattleReport = {
    systemId,
    empires: [...new Set(combatants.map((c) => c.empireId))].sort(),
    combatants: combatants.map((c) => ({ ...c, weapons: [...c.weapons] })),
    rounds: [],
    final: {},
  };

  for (let round = 0; round < rules.maxRounds; round++) {
    const alive = combatants.filter((c) => c.hp > 0);
    if (!canFight(alive, hostile)) break;
    const shots: Shot[] = [];
    const damage = new Map<string, number>();
    for (const c of alive) {
      if (c.weapons.length === 0) continue;
      const targets = alive.filter((t) => hostile(c.empireId, t.empireId));
      if (targets.length === 0) continue;
      for (const gun of c.weapons) {
        const target = rng.pick(targets);
        const d = Math.max(rules.minDamage, gun - target.shield);
        shots.push({ from: c.key, to: target.key, damage: d });
        damage.set(target.key, (damage.get(target.key) ?? 0) + d);
      }
    }
    for (const c of alive) c.hp = Math.max(0, c.hp - (damage.get(c.key) ?? 0));
    report.rounds.push({ shots });
  }

  for (const c of combatants) report.final[c.key] = c.hp;
  return report;
}
