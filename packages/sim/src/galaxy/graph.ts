import type { Galaxy, SystemId, Vec3 } from "./types";

/** Squared distance. Exact for the integer coordinates the galaxy uses. */
export function distanceSq(a: Vec3, b: Vec3): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return dx * dx + dy * dy + dz * dz;
}

/** Neighbour lists by system id, each sorted ascending. */
export function laneAdjacency(galaxy: Galaxy): SystemId[][] {
  const adj: SystemId[][] = galaxy.systems.map(() => []);
  for (const lane of galaxy.lanes) {
    adj[lane.a]!.push(lane.b);
    adj[lane.b]!.push(lane.a);
  }
  for (const list of adj) list.sort((x, y) => x - y);
  return adj;
}

/** Lane hops from `from` to every system; -1 where unreachable. */
export function hopDistances(adj: readonly (readonly SystemId[])[], from: SystemId): number[] {
  const dist = new Array<number>(adj.length).fill(-1);
  dist[from] = 0;
  const queue: SystemId[] = [from];
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head]!;
    for (const next of adj[cur]!) {
      if (dist[next] === -1) {
        dist[next] = dist[cur]! + 1;
        queue.push(next);
      }
    }
  }
  return dist;
}

export function isConnected(galaxy: Galaxy): boolean {
  if (galaxy.systems.length === 0) return true;
  return hopDistances(laneAdjacency(galaxy), 0).every((d) => d >= 0);
}
