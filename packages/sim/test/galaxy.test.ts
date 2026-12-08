import { describe, expect, it } from "vitest";
import { GALAXY_SIZES } from "../src/galaxy/tables";
import { distanceSq, hopDistances, isConnected, laneAdjacency } from "../src/galaxy/graph";
import { generateGalaxy, orbitZone, placeHomes } from "../src/galaxy/generate";
import { toRoman } from "../src/galaxy/names";
import type { GalaxySize } from "../src/galaxy/types";
import { checksum } from "../src/hash";
import { Rng } from "../src/rng";
import { createGame } from "../src/state";

const SIZES: GalaxySize[] = ["small", "medium", "large"];
const SEEDS = Array.from({ length: 12 }, (_, i) => `seed-${i}`);

const gen = (seed: string, size: GalaxySize) => generateGalaxy(Rng.fromSeed(seed), size);

describe("generateGalaxy", () => {
  it("is deterministic for a seed and differs across seeds", () => {
    expect(checksum(gen("same", "medium"))).toBe(checksum(gen("same", "medium")));
    expect(checksum(gen("one", "medium"))).not.toBe(checksum(gen("two", "medium")));
  });

  it("is pinned to a golden checksum (update only when generation changes on purpose)", () => {
    expect(checksum(gen("golden", "medium"))).toMatchInlineSnapshot(`"17421335"`);
  });

  for (const size of SIZES) {
    describe(`${size} clusters`, () => {
      const spec = GALAXY_SIZES[size];
      const galaxies = SEEDS.map((s) => gen(s, size));

      it("have the right number of systems, with ids matching indexes", () => {
        for (const g of galaxies) {
          expect(g.systems).toHaveLength(spec.systems);
          g.systems.forEach((s, i) => expect(s.id).toBe(i));
          g.planets.forEach((p, i) => expect(p.id).toBe(i));
        }
      });

      it("keep stars inside the ellipsoid on integer coordinates, at least minSpacing apart", () => {
        const minSq = spec.minSpacing ** 2;
        for (const g of galaxies) {
          for (const s of g.systems) {
            for (const v of [s.position.x, s.position.y, s.position.z]) expect(Number.isInteger(v)).toBe(true);
            expect(Math.abs(s.position.x)).toBeLessThanOrEqual(spec.radius);
            expect(Math.abs(s.position.z)).toBeLessThanOrEqual(spec.radius);
          }
          for (let i = 0; i < g.systems.length; i++) {
            for (let j = i + 1; j < g.systems.length; j++) {
              expect(distanceSq(g.systems[i]!.position, g.systems[j]!.position)).toBeGreaterThanOrEqual(minSq);
            }
          }
        }
      });

      it("have a connected lane network with sorted, unique, non-self lanes", () => {
        for (const g of galaxies) {
          expect(isConnected(g)).toBe(true);
          const keys = new Set<string>();
          g.lanes.forEach((l, i) => {
            expect(l.id).toBe(i);
            expect(l.a).toBeLessThan(l.b);
            expect(l.length).toBeGreaterThan(0);
            keys.add(`${l.a}-${l.b}`);
            if (i > 0) {
              const prev = g.lanes[i - 1]!;
              expect(prev.a < l.a || (prev.a === l.a && prev.b < l.b)).toBe(true);
            }
          });
          expect(keys.size).toBe(g.lanes.length);
        }
      });

      it("have a sparse, playable lane density", () => {
        for (const g of galaxies) {
          const adj = laneAdjacency(g);
          const avgDegree = (2 * g.lanes.length) / g.systems.length;
          expect(avgDegree).toBeGreaterThanOrEqual(2);
          expect(avgDegree).toBeLessThanOrEqual(4.5);
          for (const n of adj) expect(n.length).toBeGreaterThanOrEqual(1);
        }
      });

      it("give every system planets on unique, sorted orbits with matching zones and names", () => {
        for (const g of galaxies) {
          const names = new Set(g.systems.map((s) => s.name));
          expect(names.size).toBe(g.systems.length);
          for (const s of g.systems) {
            expect(s.planetIds.length).toBeGreaterThanOrEqual(1);
            const orbits = s.planetIds.map((pid) => g.planets[pid]!.orbit);
            expect(orbits).toEqual([...new Set(orbits)].sort((a, b) => a - b));
            for (const pid of s.planetIds) {
              const p = g.planets[pid]!;
              expect(p.systemId).toBe(s.id);
              expect(p.zone).toBe(orbitZone(s.starClass, p.orbit));
              expect(p.name).toBe(`${s.name} ${toRoman(p.orbit)}`);
              if (p.kind === "gas") expect(["large", "huge"]).toContain(p.size);
            }
          }
        }
      });

      it("are JSON-safe", () => {
        for (const g of galaxies) expect(JSON.parse(JSON.stringify(g))).toEqual(g);
      });
    });
  }
});

describe("placeHomes", () => {
  for (const size of SIZES) {
    it(`spreads ${GALAXY_SIZES[size].maxEmpires} empires apart in ${size} clusters with terran homeworlds`, () => {
      const count = GALAXY_SIZES[size].maxEmpires;
      for (const seed of SEEDS) {
        const g = gen(seed, size);
        const homes = placeHomes(g, Rng.fromSeed(`${seed}-homes`), count);
        expect(new Set(homes.map((h) => h.systemId)).size).toBe(count);

        const adj = laneAdjacency(g);
        for (const h of homes) {
          const planet = g.planets[h.planetId]!;
          expect(planet.systemId).toBe(h.systemId);
          expect(planet.kind).toBe("terran");
          expect(["medium", "large", "huge"]).toContain(planet.size);

          // No two homes adjacent: every rival is at least 2 lane hops away.
          const hops = hopDistances(adj, h.systemId);
          for (const other of homes) {
            if (other !== h) expect(hops[other.systemId]).toBeGreaterThanOrEqual(2);
          }
        }
      }
    });
  }
});

describe("createGame with a galaxy", () => {
  it("gives each empire a distinct home and keeps the state JSON-safe", () => {
    const s = createGame({
      seed: "cg",
      galaxySize: "medium",
      empires: [
        { id: "p1", name: "One" },
        { id: "p2", name: "Two" },
        { id: "p3", name: "Three" },
      ],
    });
    expect(new Set(s.empires.map((e) => e.homeSystemId)).size).toBe(3);
    for (const e of s.empires) expect(s.galaxy.planets[e.homePlanetId]!.systemId).toBe(e.homeSystemId);
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
  });

  it("refuses more empires than the cluster supports", () => {
    const empires = Array.from({ length: 5 }, (_, i) => ({ id: `e${i}`, name: `E${i}` }));
    expect(() => createGame({ seed: "x", galaxySize: "small", empires })).toThrow(/at most 4/);
  });
});
