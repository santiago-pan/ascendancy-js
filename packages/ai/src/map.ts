import { CONTENT } from "@game/content";
import { type Galaxy, type Planet, type SystemId, generateSurface } from "@game/sim";

/** Shortest lane distance from `from` to every system (Infinity where unreachable). */
export function distancesFrom(galaxy: Galaxy, from: SystemId): number[] {
  return dijkstra(galaxy, from, new Set()).dist;
}

/**
 * Shortest path that doesn't pass through any system in `avoid` (the
 * destination itself may be one), as the systems after `from`. Null if there's none.
 */
export function pathAvoiding(galaxy: Galaxy, from: SystemId, to: SystemId, avoid: ReadonlySet<SystemId>): SystemId[] | null {
  if (from === to) return [];
  const { dist, prev } = dijkstra(galaxy, from, new Set([...avoid].filter((s) => s !== to && s !== from)));
  if (dist[to] === Infinity) return null;
  const path: SystemId[] = [];
  for (let s = to; s !== from; s = prev[s]!) path.push(s);
  return path.reverse();
}

function dijkstra(galaxy: Galaxy, from: SystemId, blocked: ReadonlySet<SystemId>) {
  const n = galaxy.systems.length;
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
    if (cur === -1) return { dist, prev };
    done[cur] = true;
    if (blocked.has(cur) && cur !== from) continue;
    for (const e of adj[cur]!) {
      const d = dist[cur]! + e.length;
      if (d < dist[e.to]!) {
        dist[e.to] = d;
        prev[e.to] = cur;
      }
    }
  }
}

const valueCache = new Map<string, number>();

/**
 * How much a planet is worth settling, from its surface: buildable tiles count
 * with diminishing returns, bonus terrain counts extra. The surface is derived
 * from the seed, so this is what any player previewing the planet would see.
 */
export function planetValue(seed: string, planet: Planet): number {
  const key = `${seed}/${planet.id}`;
  const cached = valueCache.get(key);
  if (cached !== undefined) return cached;
  const tiles = generateSurface(seed, planet);
  let value = 0;
  if (tiles) {
    let buildable = 0;
    let bonus = 0;
    for (const t of tiles) {
      const terrain = CONTENT.terrain[t.terrain];
      if (terrain.buildable) buildable++;
      if (Object.keys(terrain.bonus).length > 0) bonus++;
    }
    value = Math.pow(buildable, 0.7) + bonus * 0.5;
  }
  if (valueCache.size > 50_000) valueCache.clear();
  valueCache.set(key, value);
  return value;
}
