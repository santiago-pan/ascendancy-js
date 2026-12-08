import { CONTENT, type Defense } from "@game/content";
import type { Colony } from "../colony/types";

/** A colony's total defence from its buildings. Built buildings count whether or not they're staffed. */
export function colonyDefense(colony: Colony): Defense & { guns: number[] } {
  const total = { attack: 0, shield: 0, structure: 0, troops: 0, guns: [] as number[] };
  for (const tile of colony.tiles) {
    const d = tile.building ? CONTENT.buildings[tile.building]?.defense : undefined;
    if (!d) continue;
    total.attack += d.attack;
    total.shield += d.shield;
    total.structure += d.structure;
    total.troops += d.troops;
    if (d.attack > 0) total.guns.push(d.attack);
  }
  return total;
}

/** Troops defending a colony against invasion. */
export function garrison(colony: Colony): number {
  return colony.population * CONTENT.combat.troopsPerPop + colonyDefense(colony).troops;
}
