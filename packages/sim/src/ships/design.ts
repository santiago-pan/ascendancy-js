import { CONTENT, type HullPart, type Part, type PartId, type TechId } from "@game/content";
import { partAvailable } from "../tech/research";

export function part(id: PartId): Part {
  const p = CONTENT.parts[id];
  if (!p) throw new Error(`unknown part "${id}"`);
  return p;
}

export function hull(id: PartId): HullPart {
  const p = part(id);
  if (p.category !== "hull") throw new Error(`"${id}" is not a hull`);
  return p;
}

export interface DesignStats {
  cost: number;
  slots: number;
  /** Slots filled. */
  used: number;
  mass: number;
  thrust: number;
  /** Lane distance per turn: thrust over mass, rounded down. 0 means it can't leave the system. */
  speed: number;
  attack: number;
  /** Each weapon's attack, in slot order. */
  weapons: number[];
  shield: number;
  armor: number;
  structure: number;
  /** Structure plus armor. */
  hp: number;
  colonize: number;
  sensor: number;
  troops: number;
}

/** What a hull and parts add up to. */
export function designStats(d: { hull: PartId; parts: readonly PartId[] }): DesignStats {
  const h = hull(d.hull);
  const s: DesignStats = {
    cost: h.cost,
    slots: h.slots,
    used: d.parts.length,
    mass: h.mass,
    thrust: 0,
    speed: 0,
    attack: 0,
    weapons: [],
    shield: 0,
    armor: 0,
    structure: h.structure,
    hp: 0,
    colonize: 0,
    sensor: 0,
    troops: 0,
  };
  for (const id of d.parts) {
    const p = part(id);
    s.cost += p.cost;
    switch (p.category) {
      case "drive":
        s.thrust += p.thrust;
        break;
      case "weapon":
        s.attack += p.attack;
        s.weapons.push(p.attack);
        break;
      case "shield":
        s.shield += p.shield;
        break;
      case "armor":
        s.armor += p.armor;
        break;
      case "special":
        s[p.ability] += p.amount;
        break;
      case "hull":
        break;
    }
  }
  s.speed = Math.floor(s.thrust / s.mass);
  s.hp = s.structure + s.armor;
  return s;
}

export const MAX_DESIGN_NAME = 30;

/** Why a design can't be saved, or null if it can. */
export function designProblem(
  name: string,
  hullId: PartId,
  parts: readonly PartId[],
  known: readonly TechId[],
): string | null {
  const trimmed = name.trim();
  if (trimmed.length === 0) return "the design needs a name";
  if (trimmed.length > MAX_DESIGN_NAME) return `name longer than ${MAX_DESIGN_NAME} characters`;
  const h = CONTENT.parts[hullId];
  if (!h || h.category !== "hull") return `"${hullId}" is not a hull`;
  if (!partAvailable(hullId, known)) return `${h.name} isn't researched yet`;
  if (parts.length > h.slots) return `${h.name} has only ${h.slots} slots`;
  for (const id of parts) {
    const p = CONTENT.parts[id];
    if (!p) return `unknown part "${id}"`;
    if (p.category === "hull") return "only one hull per design";
    if (!partAvailable(id, known)) return `${p.name} isn't researched yet`;
  }
  return null;
}
