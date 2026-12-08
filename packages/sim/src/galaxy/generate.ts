import type { Rng } from "../rng";
import { distanceSq, hopDistances, laneAdjacency } from "./graph";
import { NameGenerator, toRoman } from "./names";
import {
  EXTRA_LANE_CHANCE,
  EXTRA_LANE_MAX_DEGREE,
  EXTRA_LANE_MAX_LENGTH,
  GALAXY_SIZES,
  GAS_GIANT_SIZES,
  MAX_ORBIT,
  PLANET_KINDS_BY_ZONE,
  PLANET_SIZES,
  STAR_CLASSES,
  type StarClassSpec,
  VERTICAL_FLATTENING,
} from "./tables";
import type {
  Galaxy,
  GalaxySize,
  Lane,
  OrbitZone,
  Planet,
  PlanetId,
  StarClass,
  StarSystem,
  SystemId,
  Vec3,
} from "./types";

/*
 * Only + - * / and Math.sqrt / Math.round are used on numbers here. Those are
 * exactly specified by IEEE 754, so generation is identical on every engine.
 * (Math.sin, Math.cbrt etc. are not, so they must stay out of the sim.)
 */

function weightedPick<T>(rng: Rng, table: readonly (readonly [T, number])[]): T {
  let total = 0;
  for (const [, w] of table) total += w;
  let roll = rng.int(1, total);
  for (const [item, w] of table) {
    roll -= w;
    if (roll <= 0) return item;
  }
  throw new Error("weightedPick: empty table");
}

function starSpec(starClass: StarClass): StarClassSpec {
  const entry = STAR_CLASSES.find(([c]) => c === starClass);
  if (!entry) throw new Error(`unknown star class ${starClass}`);
  return entry[1];
}

export function orbitZone(starClass: StarClass, orbit: number): OrbitZone {
  const [lo, hi] = starSpec(starClass).temperate;
  if (orbit < lo) return "hot";
  if (orbit > hi) return "cold";
  return "temperate";
}

/** Rejection-sample star positions inside the ellipsoid with a minimum spacing. */
function placeStars(rng: Rng, size: GalaxySize): Vec3[] {
  const spec = GALAXY_SIZES[size];
  const r = spec.radius;
  const ry = Math.round(r * VERTICAL_FLATTENING);
  const minSq = spec.minSpacing * spec.minSpacing;
  const points: Vec3[] = [];
  const maxAttempts = spec.systems * 2000;

  for (let attempt = 0; points.length < spec.systems; attempt++) {
    if (attempt >= maxAttempts) {
      throw new Error(`placeStars: could not fit ${spec.systems} stars (size ${size})`);
    }
    const p: Vec3 = { x: rng.int(-r, r), y: rng.int(-ry, ry), z: rng.int(-r, r) };
    const inside = (p.x * p.x) / (r * r) + (p.y * p.y) / (ry * ry) + (p.z * p.z) / (r * r) <= 1;
    if (!inside) continue;
    if (points.some((q) => distanceSq(p, q) < minSq)) continue;
    points.push(p);
  }
  return points;
}

/**
 * Lanes: the relative neighbourhood graph (which contains the minimum spanning
 * tree, so the network is always connected), plus a random sprinkling of extra
 * lanes from the Gabriel graph to create loops and alternate routes.
 * Both graphs are subgraphs of the Delaunay triangulation, so lanes never pass
 * close to another star.
 */
function buildLanes(rng: Rng, positions: readonly Vec3[], minSpacing: number): Lane[] {
  const n = positions.length;
  const d2: number[][] = positions.map((p) => positions.map((q) => distanceSq(p, q)));
  const pairs: { a: number; b: number; rng: boolean }[] = [];

  for (let a = 0; a < n; a++) {
    for (let b = a + 1; b < n; b++) {
      const ab = d2[a]![b]!;
      let isRng = true;
      let isGabriel = true;
      for (let c = 0; c < n && isGabriel; c++) {
        if (c === a || c === b) continue;
        const ac = d2[a]![c]!;
        const bc = d2[b]![c]!;
        if (Math.max(ac, bc) < ab) isRng = false;
        if (ac + bc < ab) isGabriel = false;
      }
      if (isGabriel) pairs.push({ a, b, rng: isRng });
    }
  }

  const degree = new Array<number>(n).fill(0);
  const chosen: { a: number; b: number }[] = [];
  for (const p of pairs) {
    if (!p.rng) continue;
    chosen.push(p);
    degree[p.a]! += 1;
    degree[p.b]! += 1;
  }

  const maxExtraSq = (EXTRA_LANE_MAX_LENGTH * minSpacing) ** 2;
  for (const p of pairs) {
    if (p.rng) continue;
    if (d2[p.a]![p.b]! > maxExtraSq) continue;
    if (degree[p.a]! >= EXTRA_LANE_MAX_DEGREE || degree[p.b]! >= EXTRA_LANE_MAX_DEGREE) continue;
    if (!rng.chance(EXTRA_LANE_CHANCE)) continue;
    chosen.push(p);
    degree[p.a]! += 1;
    degree[p.b]! += 1;
  }

  chosen.sort((x, y) => x.a - y.a || x.b - y.b);
  return chosen.map(({ a, b }, id) => ({ id, a, b, length: Math.round(Math.sqrt(d2[a]![b]!)) }));
}

/** Generate a cluster. Draws only from `rng`; same rng state → same galaxy. */
export function generateGalaxy(rng: Rng, size: GalaxySize): Galaxy {
  const spec = GALAXY_SIZES[size];
  const positions = placeStars(rng.fork("stars"), size);
  const lanes = buildLanes(rng.fork("lanes"), positions, spec.minSpacing);

  const bodyRng = rng.fork("bodies");
  const names = new NameGenerator(rng.fork("names"));
  const orbits = Array.from({ length: MAX_ORBIT }, (_, i) => i + 1);
  const systems: StarSystem[] = [];
  const planets: Planet[] = [];

  positions.forEach((position, id) => {
    const starClass = weightedPick(bodyRng, STAR_CLASSES.map(([c, s]) => [c, s.weight] as const));
    const cls = starSpec(starClass);
    const name = names.next();
    const count = bodyRng.int(cls.minPlanets, cls.maxPlanets);
    const used = bodyRng.shuffle(orbits).slice(0, count).sort((x, y) => x - y);
    const planetIds: PlanetId[] = [];

    for (const orbit of used) {
      const zone = orbitZone(starClass, orbit);
      const kind = weightedPick(bodyRng, PLANET_KINDS_BY_ZONE[zone]);
      const planetSize = weightedPick(bodyRng, kind === "gas" ? GAS_GIANT_SIZES : PLANET_SIZES);
      const planet: Planet = {
        id: planets.length,
        systemId: id,
        orbit,
        name: `${name} ${toRoman(orbit)}`,
        size: planetSize,
        kind,
        zone,
      };
      planets.push(planet);
      planetIds.push(planet.id);
    }

    systems.push({ id, name, position, starClass, planetIds });
  });

  return { size, systems, planets, lanes };
}

export interface HomeAssignment {
  systemId: SystemId;
  planetId: PlanetId;
}

/**
 * Choose one home system per empire, spread as far apart as the lane network
 * allows (greedy farthest-point by lane hops), and make sure each has a
 * temperate terran homeworld. Mutates the galaxy's home planets.
 */
export function placeHomes(galaxy: Galaxy, rng: Rng, count: number): HomeAssignment[] {
  if (count > galaxy.systems.length) throw new Error("placeHomes: more empires than systems");

  const hasTemperate = (s: StarSystem) =>
    s.planetIds.some((pid) => galaxy.planets[pid]!.zone === "temperate");
  let candidates = galaxy.systems.filter(hasTemperate).map((s) => s.id);
  if (candidates.length < count) candidates = galaxy.systems.map((s) => s.id);

  const adj = laneAdjacency(galaxy);
  const hops = galaxy.systems.map((s) => hopDistances(adj, s.id));

  const homes: SystemId[] = [rng.pick(candidates)];
  while (homes.length < count) {
    let best = -1;
    let bestIds: SystemId[] = [];
    for (const c of candidates) {
      if (homes.includes(c)) continue;
      const nearest = Math.min(...homes.map((h) => hops[h]![c]!));
      if (nearest > best) {
        best = nearest;
        bestIds = [c];
      } else if (nearest === best) {
        bestIds.push(c);
      }
    }
    homes.push(rng.pick(bestIds));
  }

  return homes.map((systemId) => {
    const system = galaxy.systems[systemId]!;
    const own = system.planetIds.map((pid) => galaxy.planets[pid]!);
    const temperate = own.filter((p) => p.zone === "temperate");
    const planet =
      temperate.find((p) => p.kind === "terran") ??
      temperate.find((p) => p.kind !== "gas") ??
      temperate[0] ??
      own.find((p) => p.kind !== "gas") ??
      own[0]!;
    planet.kind = "terran";
    if (planet.size === "tiny" || planet.size === "small") planet.size = "medium";
    planet.zone = "temperate";
    return { systemId, planetId: planet.id };
  });
}
