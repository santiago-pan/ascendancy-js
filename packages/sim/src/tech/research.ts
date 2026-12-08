import { type BuildingId, CONTENT, type PartId, type Tech, type TechId } from "@game/content";

export interface ResearchState {
  /** In the order they were learned. */
  known: TechId[];
  /** Head is researched first. Prerequisites always come before what needs them. */
  queue: TechId[];
}

export function tech(id: TechId): Tech {
  const t = CONTENT.techs[id];
  if (!t) throw new Error(`unknown tech "${id}"`);
  return t;
}

/** Which tech unlocks each building and part. Absent means available from the start. */
export const BUILDING_UNLOCKED_BY: ReadonlyMap<BuildingId, TechId> = new Map(
  Object.entries(CONTENT.techs).flatMap(([id, t]) => t.unlocks.buildings.map((b) => [b, id] as const)),
);
export const PART_UNLOCKED_BY: ReadonlyMap<PartId, TechId> = new Map(
  Object.entries(CONTENT.techs).flatMap(([id, t]) => t.unlocks.parts.map((p) => [p, id] as const)),
);

export function buildingAvailable(id: BuildingId, known: readonly TechId[]): boolean {
  const def = CONTENT.buildings[id];
  if (!def?.buildable) return false;
  const needs = BUILDING_UNLOCKED_BY.get(id);
  return needs === undefined || known.includes(needs);
}

export function partAvailable(id: PartId, known: readonly TechId[]): boolean {
  if (!CONTENT.parts[id]) return false;
  const needs = PART_UNLOCKED_BY.get(id);
  return needs === undefined || known.includes(needs);
}

/** True when every prereq is known. */
export function canResearchNow(id: TechId, known: readonly TechId[]): boolean {
  return tech(id).prereqs.every((p) => known.includes(p));
}

/**
 * The tech plus every prereq not yet known, in an order that respects
 * prerequisites (prereqs first). Deterministic: prereqs are visited in the
 * order the content lists them.
 */
export function researchPath(id: TechId, known: readonly TechId[]): TechId[] {
  const out: TechId[] = [];
  const seen = new Set<TechId>();
  const visit = (t: TechId) => {
    if (seen.has(t) || known.includes(t)) return;
    seen.add(t);
    for (const p of tech(t).prereqs) visit(p);
    out.push(t);
  };
  visit(id);
  return out;
}

/** Every queued tech that needs `id`, directly or through another queued tech. */
export function queuedDependents(id: TechId, queue: readonly TechId[]): TechId[] {
  const doomed = new Set<TechId>([id]);
  for (const t of queue) {
    if (tech(t).prereqs.some((p) => doomed.has(p))) doomed.add(t);
  }
  doomed.delete(id);
  return queue.filter((t) => doomed.has(t));
}

/** Add a tech (with missing prereqs) to the end of the queue. */
export function enqueueBack(r: ResearchState, id: TechId): void {
  for (const t of researchPath(id, r.known)) if (!r.queue.includes(t)) r.queue.push(t);
}

/** Move a tech and every prereq it still needs to the front of the queue. */
export function enqueueFront(r: ResearchState, id: TechId): void {
  const path = researchPath(id, r.known);
  r.queue = [...path, ...r.queue.filter((t) => !path.includes(t))];
}

/** Remove a tech and everything queued that depends on it. */
export function dequeue(r: ResearchState, id: TechId): void {
  const remove = new Set([id, ...queuedDependents(id, r.queue)]);
  r.queue = r.queue.filter((t) => !remove.has(t));
}
