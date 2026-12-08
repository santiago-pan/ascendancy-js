import { CONTENT, RESOURCE_IDS, type ResourceDelta, type TechId } from "@game/content";
import { researchPath, tech } from "@game/sim";
import { type Ai, issue, myColonies } from "./context";

/** Techs kept in the queue ahead of the one being researched. */
const QUEUE_AHEAD = 2;

const weighted = (ai: Ai, r: ResourceDelta) =>
  RESOURCE_IDS.reduce((sum, k) => sum + (r[k] ?? 0) * ai.weights[k], 0);

/** How many of a building the empire has. */
function owned(ai: Ai, building: string): number {
  let n = 0;
  for (const c of myColonies(ai)) for (const t of c.tiles) if (t.building === building) n++;
  return n;
}

/** What a tech is worth to this empire now, before its cost is considered. */
export function techValue(ai: Ai, id: TechId): number {
  const t = tech(id);
  const p = ai.personality;
  let value = p.branches[t.branch] + (CONTENT.ai.techPriorities[id] ?? 0);
  for (const b of t.unlocks.buildings) {
    const def = CONTENT.buildings[b]!;
    value += 0.3 * weighted(ai, def.output) + 0.15 * def.housing + (def.defense ? 0.5 * p.military : 0);
  }
  value += 0.4 * p.military * t.unlocks.parts.length;
  for (const e of t.effects) {
    switch (e.type) {
      case "buildingOutput":
        value += 0.25 * (owned(ai, e.building) + 1) * weighted(ai, e.bonus);
        break;
      case "buildingHousing":
        value += 0.25 * (owned(ai, e.building) + 1) * e.housing;
        break;
      case "terrainBuildable":
        value += 1;
        break;
    }
  }
  return value;
}

/** Keep the research queue topped up with the best value for research points. */
export function planResearch(ai: Ai): void {
  const r = ai.empire.research;
  while (r.queue.length < QUEUE_AHEAD) {
    let best: { id: TechId; score: number } | null = null;
    for (const id of Object.keys(CONTENT.techs)) {
      if (r.known.includes(id) || r.queue.includes(id)) continue;
      const cost = researchPath(id, r.known)
        .filter((t) => !r.queue.includes(t))
        .reduce((sum, t) => sum + tech(t).cost, 0);
      const score = techValue(ai, id) / cost;
      if (!best || score > best.score) best = { id, score };
    }
    if (!best || !issue(ai, { type: "QueueResearch", tech: best.id, position: "back" })) return;
  }
}
