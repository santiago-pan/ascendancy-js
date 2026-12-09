import { CONTENT } from "@game/content";
import { describe, expect, it } from "vitest";
import { foundColony } from "../src/colony/found";
import { HEX_DIRECTIONS, hexCount, hexDistance, hexIndex, hexesInRadius, neighbourIndexes } from "../src/colony/hex";
import { canSettle, generateSurface } from "../src/colony/surface";
import type { Colony, Tile } from "../src/colony/types";
import { colonyYield, freeWorkers, growthCost, placementDelta, placementGain } from "../src/colony/yield";
import type { Command } from "../src/commands";
import type { Planet } from "../src/galaxy/types";
import { checksum } from "../src/hash";
import { type GameState, createGame, findColony } from "../src/state";
import { applyOrders, resolveTurn } from "../src/turn";

const planet = (over: Partial<Planet> = {}): Planet => ({
  id: 7,
  systemId: 0,
  orbit: 3,
  name: "Test III",
  size: "medium",
  kind: "terran",
  zone: "temperate",
  ...over,
});

/** A radius-1 colony (7 tiles) with every tile plain unless overridden. Centre is index 3. */
function tinyColony(
  buildings: Record<string, string>,
  opts: { population?: number; terrain?: Record<string, Tile["terrain"]> } = {},
): Colony {
  const tiles: Tile[] = hexesInRadius(1).map(({ q, r }) => ({
    q,
    r,
    terrain: opts.terrain?.[`${q},${r}`] ?? "plain",
    building: buildings[`${q},${r}`] ?? null,
  }));
  return {
    planetId: 1,
    empireId: "a",
    population: opts.population ?? 0,
    foodStore: 0,
    radius: 1,
    tiles,
    queue: [],
    progress: 0,
  };
}

const at = (q: number, r: number) => hexIndex(1, { q, r });

describe("hex grid", () => {
  it("has 3R(R+1)+1 tiles, in a stable order, with symmetric neighbours", () => {
    for (let radius = 0; radius <= 5; radius++) {
      const hexes = hexesInRadius(radius);
      expect(hexes).toHaveLength(hexCount(radius));
      const nb = neighbourIndexes(radius);
      nb.forEach((list, i) => {
        for (const j of list) {
          expect(nb[j]).toContain(i);
          expect(hexDistance(hexes[i]!, hexes[j]!)).toBe(1);
        }
      });
      if (radius >= 1) expect(nb[hexIndex(radius, { q: 0, r: 0 })]).toHaveLength(6);
      hexes.forEach((h, i) => expect(hexIndex(radius, h)).toBe(i));
    }
    expect(HEX_DIRECTIONS).toHaveLength(6);
    expect(hexIndex(2, { q: 3, r: 0 })).toBe(-1);
  });
});

describe("surfaces", () => {
  it("are deterministic per seed and planet, and sized by planet size", () => {
    const a = generateSurface("seed", planet());
    expect(generateSurface("seed", planet())).toEqual(a);
    expect(generateSurface("other", planet())).not.toEqual(a);
    expect(a).toHaveLength(hexCount(CONTENT.surfaces.radiusBySize.medium));
    expect(generateSurface("seed", planet({ size: "huge" }))).toHaveLength(hexCount(CONTENT.surfaces.radiusBySize.huge));
  });

  it("use only terrain from the planet kind's table", () => {
    for (const [kind, table] of Object.entries(CONTENT.surfaces.terrainByKind)) {
      const allowed = new Set(table!.map(([t]) => t));
      const tiles = generateSurface("seed", planet({ kind: kind as Planet["kind"], size: "huge" }))!;
      for (const t of tiles) expect(allowed.has(t.terrain)).toBe(true);
    }
  });

  it("exist for gas giants, but only a species that can may settle one", () => {
    const gas = planet({ kind: "gas", size: "huge" });
    expect(generateSurface("seed", gas)).not.toBeNull();
    expect(canSettle(gas)).toBe(false);
    expect(canSettle(gas, { species: "lithari" })).toBe(false);
    expect(canSettle(gas, { species: "vaelune" })).toBe(true);
    expect(canSettle(planet({ kind: "ice" }), { species: "lithari" })).toBe(true);
  });
});

describe("foundColony", () => {
  it("puts the core in the centre and lays out a homeworld on buildable ground", () => {
    const c = foundColony("seed", planet(), "a", true);
    const centre = c.tiles[hexIndex(c.radius, { q: 0, r: 0 })]!;
    expect(centre.building).toBe(CONTENT.colony.coreBuilding);
    for (const s of CONTENT.colony.homeworldLayout) {
      const tile = c.tiles[hexIndex(c.radius, s)]!;
      expect(tile.building).toBe(s.building);
      expect(CONTENT.terrain[tile.terrain].buildable).toBe(true);
    }
    expect(c.population).toBe(CONTENT.colony.startingPopulation);
  });

  it("gives a plain colony just the core and minimum population", () => {
    const c = foundColony("seed", planet(), "a", false);
    expect(c.tiles.filter((t) => t.building !== null)).toHaveLength(1);
    expect(c.population).toBe(CONTENT.colony.minPopulation);
  });

  it("can found a colony on a gas giant (settling one is what's restricted)", () => {
    const c = foundColony("seed", planet({ kind: "gas", size: "large" }), "a", false);
    expect(c.tiles[hexIndex(c.radius, { q: 0, r: 0 })]!.building).toBe(CONTENT.colony.coreBuilding);
  });
});

describe("colonyYield", () => {
  it("adds terrain bonuses only to resources the building already makes", () => {
    const c = tinyColony({ "1,0": "grow_dome", "0,1": "spire" }, { population: 2, terrain: { "1,0": "fertile", "0,1": "fertile" } });
    const y = colonyYield(c);
    expect(y.tiles[at(1, 0)]!.terrain.food).toBe(2);
    expect(y.tiles[at(0, 1)]!.terrain.food).toBe(0);
    expect(y.tiles[at(0, 1)]!.potential.research).toBe(CONTENT.buildings.spire!.output.research);
  });

  it("adds adjacency bonuses per matching neighbour", () => {
    // Two domes side by side, each next to the other: +1 food each.
    const c = tinyColony({ "1,0": "grow_dome", "1,-1": "grow_dome" }, { population: 2 });
    const y = colonyYield(c);
    expect(y.tiles[at(1, 0)]!.adjacency.food).toBe(1);
    expect(y.tiles[at(1, -1)]!.adjacency.food).toBe(1);
    // A forge next to the core gets the core bonus.
    const f = colonyYield(tinyColony({ "0,0": "core", "1,0": "forge" }, { population: 1 }));
    expect(f.tiles[at(1, 0)]!.adjacency.industry).toBe(1);
  });

  it("staffs by priority, then tile order, and unstaffed buildings produce nothing", () => {
    // One worker, a spire (priority 3) at a lower index than a dome (priority 1): the dome gets the worker.
    const c = tinyColony({ "0,-1": "spire", "1,0": "grow_dome" }, { population: 1 });
    const y = colonyYield(c);
    expect(y.tiles[at(1, 0)]!.staffed).toBe(true);
    expect(y.tiles[at(0, -1)]!.staffed).toBe(false);
    expect(y.tiles[at(0, -1)]!.output.research).toBe(0);
    expect(y.total.research).toBe(0);
    expect(y.jobs).toBe(2);
    expect(y.employed).toBe(1);
  });

  it("totals housing, food upkeep and growth cost", () => {
    const c = tinyColony({ "0,0": "core", "1,0": "dwelling" }, { population: 3 });
    const y = colonyYield(c);
    expect(y.housing).toBe(CONTENT.buildings.core!.housing + CONTENT.buildings.dwelling!.housing);
    expect(y.foodUpkeep).toBe(3 * CONTENT.colony.foodPerPop);
    expect(y.netFood).toBe(y.total.food - y.foodUpkeep);
    expect(y.growthCost).toBe(growthCost(3));
  });

  it("previews a placement as the change in colony totals", () => {
    const c = tinyColony({ "0,0": "core", "1,0": "forge" }, { population: 2 });
    // A second forge next to the first and the core: 3 base + 1 (forge) + 1 (core), plus +1 to the old forge.
    expect(placementDelta(c, at(1, -1), "forge").total.industry).toBe(6);
    // With no free worker it would add nothing but the neighbour's adjacency bonus.
    const full = { ...c, population: 1 };
    expect(placementDelta(full, at(1, -1), "forge").total.industry).toBe(1);
  });

  it("reports a placement's staffed gain, ignoring who'd have to move", () => {
    const c = tinyColony({ "0,0": "core", "1,0": "forge", "0,1": "spire" }, { population: 2 });
    expect(freeWorkers(c)).toBe(0);
    // Own 3 + forge neighbour 1 + core 1, plus the +1 it gives the old forge. No research lost.
    expect(placementGain(c, at(1, -1), "forge")).toEqual({ food: 0, industry: 6, research: 0, influence: 0 });
  });
});

/** A one-empire game for exercising turn rules on the homeworld. */
function soloGame(): { state: GameState; planetId: number } {
  const state = createGame({ seed: "colony-tests", galaxySize: "small", empires: [{ id: "a", name: "A", species: "quorra" }] });
  return { state, planetId: state.empires[0]!.homePlanetId };
}

function emptyBuildableTile(state: GameState, planetId: number, skip: number[] = []): number {
  const colony = findColony(state, planetId)!;
  const i = colony.tiles.findIndex(
    (t, idx) => t.building === null && CONTENT.terrain[t.terrain].buildable && !skip.includes(idx),
  );
  if (i < 0) throw new Error("no free tile");
  return i;
}

describe("construction", () => {
  it("spends colony industry on the queue head and places it when paid for", () => {
    const { state, planetId } = soloGame();
    const tile = emptyBuildableTile(state, planetId);
    const cmd: Command = { type: "QueueBuilding", planetId, building: "grow_dome", tile };
    let s = resolveTurn(state, [{ empireId: "a", commands: [cmd] }]).state;
    const industry = colonyYield(findColony(state, planetId)!).total.industry;
    const cost = CONTENT.buildings.grow_dome!.cost;
    let turns = 1;
    while (findColony(s, planetId)!.tiles[tile]!.building === null) {
      s = resolveTurn(s, []).state;
      turns++;
      expect(turns).toBeLessThan(50);
    }
    expect(turns).toBe(Math.ceil(cost / industry));
    const colony = findColony(s, planetId)!;
    expect(colony.queue).toHaveLength(0);
    expect(colony.progress).toBe(0); // empty queue: leftover industry is lost
  });

  it("carries leftover industry into the next queued item", () => {
    const { state, planetId } = soloGame();
    const t1 = emptyBuildableTile(state, planetId);
    const t2 = emptyBuildableTile(state, planetId, [t1]);
    const colony = findColony(state, planetId)!;
    colony.progress = CONTENT.buildings.grow_dome!.cost + 3 - colonyYield(colony).total.industry;
    const s = resolveTurn(state, [
      {
        empireId: "a",
        commands: [
          { type: "QueueBuilding", planetId, building: "grow_dome", tile: t1 },
          { type: "QueueBuilding", planetId, building: "spire", tile: t2 },
        ],
      },
    ]);
    const after = findColony(s.state, planetId)!;
    expect(after.tiles[t1]!.building).toBe("grow_dome");
    expect(after.queue).toEqual([{ kind: "building", building: "spire", tile: t2 }]);
    expect(after.progress).toBe(3);
    expect(s.events.some((e) => e.type === "BuildingCompleted")).toBe(true);
  });
});

describe("growth", () => {
  it("grows with a food surplus, up to housing", () => {
    const { state, planetId } = soloGame();
    let s = state;
    const start = findColony(s, planetId)!.population;
    for (let i = 0; i < 40; i++) s = resolveTurn(s, []).state;
    const colony = findColony(s, planetId)!;
    const y = colonyYield(colony);
    expect(colony.population).toBeGreaterThan(start);
    expect(colony.population).toBeLessThanOrEqual(y.housing);
  });

  it("starves when food runs short, but not below the minimum", () => {
    const { state, planetId } = soloGame();
    const colony = findColony(state, planetId)!;
    for (const t of colony.tiles) if (t.building === "grow_dome") t.building = null;
    colony.population = 9; // more mouths than the core can feed
    let s = state;
    for (let i = 0; i < 30; i++) s = resolveTurn(s, []).state;
    const after = findColony(s, planetId)!;
    expect(after.population).toBeLessThan(9);
    expect(after.population).toBeGreaterThanOrEqual(CONTENT.colony.minPopulation);
  });
});

describe("colony commands", () => {
  const { state, planetId } = soloGame();
  const colony = findColony(state, planetId)!;
  const free = emptyBuildableTile(state, planetId);
  const rough = colony.tiles.findIndex((t) => !CONTENT.terrain[t.terrain].buildable);
  const occupied = colony.tiles.findIndex((t) => t.building === "forge");
  const core = colony.tiles.findIndex((t) => t.building === CONTENT.colony.coreBuilding);

  const rejected = (commands: Command[], empireId = "a") =>
    applyOrders(state, [{ empireId, commands }]).events.filter((e) => e.type === "CommandRejected");

  it("accepts a valid queue order", () => {
    expect(rejected([{ type: "QueueBuilding", planetId, building: "forge", tile: free }])).toHaveLength(0);
  });

  it("rejects bad queue orders", () => {
    const cases: Command[] = [
      { type: "QueueBuilding", planetId, building: "core", tile: free },
      { type: "QueueBuilding", planetId, building: "nope", tile: free },
      { type: "QueueBuilding", planetId, building: "forge", tile: occupied },
      { type: "QueueBuilding", planetId, building: "forge", tile: 9999 },
      { type: "QueueBuilding", planetId: planetId + 1000, building: "forge", tile: free },
    ];
    if (rough >= 0) cases.push({ type: "QueueBuilding", planetId, building: "forge", tile: rough });
    for (const c of cases) expect(rejected([c]), JSON.stringify(c)).toHaveLength(1);
  });

  it("rejects queueing the same tile twice", () => {
    const q: Command = { type: "QueueBuilding", planetId, building: "forge", tile: free };
    expect(rejected([q, q])).toHaveLength(1);
  });

  it("cancels queue items and demolishes anything but the core", () => {
    const res = applyOrders(state, [
      {
        empireId: "a",
        commands: [
          { type: "QueueBuilding", planetId, building: "forge", tile: free },
          { type: "CancelQueued", planetId, index: 0 },
          { type: "Demolish", planetId, tile: occupied },
          { type: "Demolish", planetId, tile: core },
          { type: "CancelQueued", planetId, index: 0 },
        ],
      },
    ]);
    const after = findColony(res.state, planetId)!;
    expect(after.queue).toHaveLength(0);
    expect(after.tiles[occupied]!.building).toBeNull();
    expect(after.tiles[core]!.building).toBe(CONTENT.colony.coreBuilding);
    expect(res.events.filter((e) => e.type === "CommandRejected")).toHaveLength(2);
  });

  it("applyOrders previews orders without resolving the turn", () => {
    const res = applyOrders(state, [
      { empireId: "a", commands: [{ type: "QueueBuilding", planetId, building: "forge", tile: free }] },
    ]);
    expect(res.state.turn).toBe(state.turn);
    expect(findColony(res.state, planetId)!.queue).toHaveLength(1);
    expect(findColony(state, planetId)!.queue).toHaveLength(0);
  });
});

describe("a scripted 60-turn homeworld", () => {
  /** Queue a rotation of buildings whenever the queue is empty. */
  function play(turns: number): GameState {
    let { state } = soloGame();
    const planetId = state.empires[0]!.homePlanetId;
    const rotation = ["grow_dome", "forge", "dwelling", "spire", "grow_dome", "assembly"];
    let next = 0;
    for (let i = 0; i < turns; i++) {
      const colony = findColony(state, planetId)!;
      const commands: Command[] = [];
      if (colony.queue.length === 0) {
        const tile = colony.tiles.findIndex((t) => t.building === null && CONTENT.terrain[t.terrain].buildable);
        if (tile >= 0) commands.push({ type: "QueueBuilding", planetId, building: rotation[next++ % rotation.length]!, tile });
      }
      state = resolveTurn(state, [{ empireId: "a", commands }]).state;
    }
    return state;
  }

  it("develops: more buildings, more people, research piling up", () => {
    const s = play(60);
    const colony = findColony(s, s.empires[0]!.homePlanetId)!;
    expect(colony.tiles.filter((t) => t.building !== null).length).toBeGreaterThan(8);
    expect(colony.population).toBeGreaterThan(CONTENT.colony.startingPopulation);
    expect(s.empires[0]!.stockpile.research).toBeGreaterThan(100);
  });

  it("is pinned to a golden checksum (update only when colony rules change on purpose)", () => {
    expect(checksum(play(60))).toMatchInlineSnapshot(`"8129360e"`);
  });
});
