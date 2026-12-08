import type { Galaxy, SystemId } from "../galaxy/types";

const laneKey = (a: SystemId, b: SystemId) => (a < b ? a * 100_000 + b : b * 100_000 + a);

/** Lane lengths keyed by system pair. Built per call: galaxies are cloned every turn, so caching by identity wouldn't help. */
export function laneLengths(galaxy: Galaxy): Map<number, number> {
  return new Map(galaxy.lanes.map((l) => [laneKey(l.a, l.b), l.length]));
}

export function laneLength(lengths: ReadonlyMap<number, number>, a: SystemId, b: SystemId): number | undefined {
  return lengths.get(laneKey(a, b));
}

/**
 * Shortest path by lane length, as the systems to visit after `from` (so a
 * path to `from` itself is empty). Ties go to the lower system id. Null if
 * `to` can't be reached.
 */
export function shortestPath(galaxy: Galaxy, from: SystemId, to: SystemId): SystemId[] | null {
  const n = galaxy.systems.length;
  if (from < 0 || from >= n || to < 0 || to >= n) return null;
  if (from === to) return [];
  const adj: { to: SystemId; length: number }[][] = galaxy.systems.map(() => []);
  for (const l of galaxy.lanes) {
    adj[l.a]!.push({ to: l.b, length: l.length });
    adj[l.b]!.push({ to: l.a, length: l.length });
  }
  const dist = new Array<number>(n).fill(Infinity);
  const prev = new Array<number>(n).fill(-1);
  const done = new Array<boolean>(n).fill(false);
  dist[from] = 0;
  for (;;) {
    let cur = -1;
    for (let i = 0; i < n; i++) if (!done[i] && dist[i]! < Infinity && (cur === -1 || dist[i]! < dist[cur]!)) cur = i;
    if (cur === -1) return null;
    if (cur === to) break;
    done[cur] = true;
    for (const e of adj[cur]!) {
      const d = dist[cur]! + e.length;
      if (d < dist[e.to]!) {
        dist[e.to] = d;
        prev[e.to] = cur;
      }
    }
  }
  const path: SystemId[] = [];
  for (let s = to; s !== from; s = prev[s]!) path.push(s);
  return path.reverse();
}

/** Where a fleet is: at `systemId`, or `progress` along the lane towards `route[0]`. */
export interface Position {
  systemId: SystemId;
  route: SystemId[];
  progress: number;
}

/**
 * Move one turn's worth of `speed` along the route, mutating the position.
 * Calls `onEnter` for each system reached, in order; if it returns true the
 * fleet stops there for the turn (keeping the rest of its route). Leftover
 * distance after the final system is lost.
 */
export function advance(
  lengths: ReadonlyMap<number, number>,
  pos: Position,
  speed: number,
  onEnter: (system: SystemId) => boolean | void = () => {},
): void {
  let budget = speed;
  while (pos.route.length > 0 && budget > 0) {
    const next = pos.route[0]!;
    const length = laneLength(lengths, pos.systemId, next);
    if (length === undefined) throw new Error(`no lane between ${pos.systemId} and ${next}`);
    const remaining = length - pos.progress;
    if (budget >= remaining) {
      budget -= remaining;
      pos.systemId = next;
      pos.progress = 0;
      pos.route.shift();
      if (onEnter(next) === true) return;
    } else {
      pos.progress += budget;
      budget = 0;
    }
  }
}

/** Turns until the route is finished at this speed. Infinity if it never will be. */
export function travelTurns(galaxy: Galaxy, pos: Position, speed: number): number {
  if (pos.route.length === 0) return 0;
  if (speed <= 0) return Infinity;
  const lengths = laneLengths(galaxy);
  const p: Position = { systemId: pos.systemId, route: [...pos.route], progress: pos.progress };
  let turns = 0;
  while (p.route.length > 0) {
    advance(lengths, p, speed);
    turns++;
  }
  return turns;
}
