import { CONTENT, type PartId } from "@game/content";
import { type DesignStats, type ShipDesign, designStats, partAvailable } from "@game/sim";
import { type Ai, issue } from "./context";

/** What the AI uses a ship for, read from what it carries. */
export type Role = "scout" | "settler" | "warship" | "lander";

export function roleOf(s: DesignStats): Role | null {
  // A colony ship without a lane drive still settles the planets of its own system.
  if (s.colonize > 0) return "settler";
  if (s.speed <= 0) return null;
  if (s.troops > 0) return "lander";
  if (s.attack > 0) return "warship";
  return "scout";
}

/** Higher is better, for comparing designs of the same role. */
export function designScore(role: Role, s: DesignStats): number {
  switch (role) {
    case "warship":
      // Lanchester-style: a budget buys cost⁻¹ ships, and a fleet's strength is its total guns times its total hit points.
      return (s.attack * s.hp * (1 + s.shield / 4)) / (s.cost * s.cost);
    case "lander":
      // Bigger landers mean fewer trips to the front, so troops count a little more than linearly.
      return Math.pow(s.troops, 1.25) / s.cost + s.speed / 10_000;
    case "settler":
      // One that can cross the lanes is worth more than one stuck in its system.
      return (s.speed > 0 ? 2 + s.speed / 1000 : 1) / s.cost;
    case "scout":
      return (s.speed + 100 * s.sensor) / s.cost;
  }
}

/**
 * The empire's best design for a role, if it has one. Designs drawn up this
 * turn are left out unless asked for: their ids aren't final until the turn resolves.
 */
export function bestDesign(ai: Ai, role: Role, includeNew = false): ShipDesign | undefined {
  let best: { d: ShipDesign; score: number } | undefined;
  for (const d of ai.empire.designs) {
    if (!includeNew && d.id >= ai.firstNewId) continue;
    const s = designStats(d);
    if (roleOf(s) !== role) continue;
    const score = designScore(role, s);
    if (!best || score > best.score) best = { d, score };
  }
  return best?.d;
}

/** Minimum speed the AI wants from a combat ship. */
const CRUISE_SPEED = 80;

function available(ai: Ai, category: string): PartId[] {
  return Object.entries(CONTENT.parts)
    .filter(([id, p]) => p.category === category && partAvailable(id, ai.empire.research.known))
    .map(([id]) => id);
}

function bestBy(ids: PartId[], stat: (id: PartId) => number): PartId | undefined {
  let best: PartId | undefined;
  for (const id of ids) if (best === undefined || stat(id) > stat(best)) best = id;
  return best;
}

const stat = (id: PartId, key: "thrust" | "attack" | "shield" | "armor" | "slots" | "amount") =>
  (CONTENT.parts[id] as unknown as Record<string, number>)[key] ?? 0;

/** Hull plus enough of the best drive to reach cruising speed; null if it can't. */
function frame(ai: Ai, hullId: PartId) {
  const drive = bestBy(available(ai, "drive"), (id) => stat(id, "thrust"));
  if (!drive) return null;
  const hull = CONTENT.parts[hullId]!;
  if (hull.category !== "hull") return null;
  const drives = Math.max(1, Math.ceil((CRUISE_SPEED * hull.mass) / stat(drive, "thrust")));
  if (drives >= hull.slots) return null;
  return { hull: hullId, parts: Array<PartId>(drives).fill(drive), free: hull.slots - drives };
}

function idealWarship(ai: Ai): { hull: PartId; parts: PartId[] } | null {
  const weapon = bestBy(available(ai, "weapon"), (id) => stat(id, "attack"));
  if (!weapon) return null;
  const shield = bestBy(available(ai, "shield"), (id) => stat(id, "shield"));
  const armor = bestBy(available(ai, "armor"), (id) => stat(id, "armor"));
  let best: { hull: PartId; parts: PartId[]; score: number } | null = null;
  for (const hull of available(ai, "hull")) {
    const f = frame(ai, hull);
    if (!f) continue;
    const defence = shield || armor ? Math.floor(f.free * 0.4) : 0;
    const parts = [...f.parts, ...Array<PartId>(f.free - defence).fill(weapon)];
    for (let i = 0; i < defence; i++) parts.push(i % 2 === 0 ? (shield ?? armor!) : (armor ?? shield!));
    const score = designScore("warship", designStats({ hull, parts }));
    if (!best || score > best.score) best = { hull, parts, score };
  }
  return best;
}

function idealLander(ai: Ai): { hull: PartId; parts: PartId[] } | null {
  const bay = bestBy(
    Object.entries(CONTENT.parts)
      .filter(([id, p]) => p.category === "special" && p.ability === "troops" && partAvailable(id, ai.empire.research.known))
      .map(([id]) => id),
    (id) => stat(id, "amount"),
  );
  if (!bay) return null;
  let best: { hull: PartId; parts: PartId[]; score: number } | null = null;
  for (const hull of available(ai, "hull")) {
    const f = frame(ai, hull);
    if (!f) continue;
    const parts = [...f.parts, ...Array<PartId>(f.free).fill(bay)];
    const score = designScore("lander", designStats({ hull, parts }));
    if (!best || score > best.score) best = { hull, parts, score };
  }
  return best;
}

/** The best-scoring hull that takes a drive and one special part. */
function carrier(ai: Ai, special: PartId, role: Role): { hull: PartId; parts: PartId[] } | null {
  let best: { hull: PartId; parts: PartId[]; score: number } | null = null;
  for (const hull of available(ai, "hull")) {
    const f = frame(ai, hull);
    if (!f) continue;
    const parts = [...f.parts, special];
    const score = designScore(role, designStats({ hull, parts }));
    if (!best || score > best.score) best = { hull, parts, score };
  }
  return best;
}

function idealSettler(ai: Ai): { hull: PartId; parts: PartId[] } | null {
  const pod = Object.entries(CONTENT.parts).find(
    ([id, p]) => p.category === "special" && p.ability === "colonize" && partAvailable(id, ai.empire.research.known),
  )?.[0];
  return pod ? carrier(ai, pod, "settler") : null;
}

function idealScout(ai: Ai): { hull: PartId; parts: PartId[] } | null {
  const scanner = Object.entries(CONTENT.parts).find(
    ([id, p]) => p.category === "special" && p.ability === "sensor" && partAvailable(id, ai.empire.research.known),
  )?.[0];
  let best: { hull: PartId; parts: PartId[]; score: number } | null = null;
  for (const hull of available(ai, "hull")) {
    const f = frame(ai, hull);
    if (!f) continue;
    const parts = scanner ? [...f.parts, scanner] : f.parts;
    const score = designScore("scout", designStats({ hull, parts }));
    if (!best || score > best.score) best = { hull, parts, score };
  }
  return best;
}

const HULL_CLASS: Record<string, string> = { hull_small: "Corvette", hull_medium: "Frigate", hull_large: "Cruiser" };

function uniqueName(ai: Ai, base: string): string {
  const names = new Set(ai.empire.designs.map((d) => d.name));
  for (let n = 1; ; n++) {
    const name = n === 1 ? base : `${base} Mk ${n}`;
    if (!names.has(name)) return name;
  }
}

/** Draw up a new design for a role when research makes a clearly better one possible. */
function refresh(ai: Ai, role: Role, ideal: { hull: PartId; parts: PartId[] } | null, base: string): void {
  if (!ideal) return;
  if (ai.empire.designs.length >= CONTENT.ships.maxDesigns) return;
  const current = bestDesign(ai, role, true);
  const score = designScore(role, designStats(ideal));
  if (current && score <= designScore(role, designStats(current)) * 1.05) return;
  issue(ai, { type: "DesignShip", name: uniqueName(ai, base), hull: ideal.hull, parts: ideal.parts });
}

export function planDesigns(ai: Ai): void {
  refresh(ai, "settler", idealSettler(ai), "Colony Ship");
  refresh(ai, "scout", idealScout(ai), "Scout");
  const warship = idealWarship(ai);
  refresh(ai, "warship", warship, warship ? (HULL_CLASS[warship.hull] ?? "Warship") : "Warship");
  refresh(ai, "lander", idealLander(ai), "Lander");
}
