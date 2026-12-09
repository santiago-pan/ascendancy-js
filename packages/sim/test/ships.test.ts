import { CONTENT } from "@game/content";
import { describe, expect, it } from "vitest";
import { canSettle } from "../src/colony/surface";
import type { Command } from "../src/commands";
import { laneAdjacency } from "../src/galaxy/graph";
import { checksum } from "../src/hash";
import { designProblem, designStats } from "../src/ships/design";
import { systemsInRange, visibleSystems } from "../src/ships/explore";
import { findFleet, fleetStats, spawnFleet } from "../src/ships/fleet";
import { laneLengths, shortestPath, travelTurns } from "../src/ships/route";
import type { Fleet } from "../src/ships/types";
import { type Empire, type GameState, createGame, findColony } from "../src/state";
import { type TurnEvent, applyOrders, resolveTurn } from "../src/turn";
import { commandLimit } from "../src/ships/command";
import { withLaneShips } from "./helpers";

/** A new game, as empires start it: a homeworld and no ships. */
function bare(empires = 1, seed = "ship-tests"): GameState {
  const ids = ["a", "b", "c", "d"].slice(0, empires);
  return createGame({ seed, galaxySize: "small", empires: ids.map((id) => ({ id, name: id.toUpperCase(), species: "quorra" })) });
}

/** A new game with a lane scout and a lane colony ship at each home. */
const game = (empires = 1, seed = "ship-tests"): GameState => withLaneShips(bare(empires, seed));

const empire = (s: GameState, id = "a"): Empire => s.empires.find((e) => e.id === id)!;
const fleetsOf = (s: GameState, id = "a"): Fleet[] => s.fleets.filter((f) => f.empireId === id);
const designNamed = (s: GameState, name: string, id = "a") => empire(s, id).designs.find((d) => d.name === name)!;
const fleetOf = (s: GameState, design: string, id = "a") =>
  fleetsOf(s, id).find((f) => f.ships.some((sh) => sh.design === designNamed(s, design, id).id))!;

function turn(s: GameState, commands: Command[] = [], id = "a") {
  return resolveTurn(s, commands.length ? [{ empireId: id, commands }] : []);
}

function rejected(s: GameState, command: Command, id = "a"): string | undefined {
  const e = applyOrders(s, [{ empireId: id, commands: [command] }]).events.find((x) => x.type === "CommandRejected");
  return e?.type === "CommandRejected" ? e.reason : undefined;
}

/** The nearest system to `from` (by lane route) with a planet nobody has settled yet. */
function nearestSettleable(s: GameState, from: number) {
  const candidates = s.galaxy.planets
    .filter((p) => p.systemId !== from && canSettle(p) && !findColony(s, p.id))
    .map((p) => ({ planet: p, route: shortestPath(s.galaxy, from, p.systemId)! }))
    .sort((x, y) => x.route.length - y.route.length || x.planet.id - y.planet.id);
  return candidates[0]!;
}

describe("designs", () => {
  it("add up cost and stats from the hull and parts", () => {
    const s = designStats({ hull: "hull_medium", parts: ["ion_drive", "ion_drive", "pulse_laser", "colony_pod"] });
    const p = CONTENT.parts;
    const cost = p.hull_medium!.cost + 2 * p.ion_drive!.cost + p.pulse_laser!.cost + p.colony_pod!.cost;
    expect(s.cost).toBe(cost);
    expect(s.used).toBe(4);
    expect(s.slots).toBe(6);
    expect(s.thrust).toBe(220);
    expect(s.speed).toBe(110); // thrust / mass 2
    expect(s.attack).toBe(3);
    expect(s.colonize).toBe(1);
    expect(designStats({ hull: "hull_small", parts: [] }).speed).toBe(0);
  });

  it("must fit the hull and use only researched parts", () => {
    expect(designProblem("Ok", "hull_small", ["pulse_laser"], [])).toBeNull();
    expect(designProblem("X", "hull_small", ["ion_drive", "pulse_laser"], [])).toMatch(/isn't researched/);
    expect(designProblem("Ok", "hull_small", ["ion_drive", "pulse_laser"], ["e_yards", "e_lanes"])).toBeNull();
    expect(designProblem("  ", "hull_small", [], [])).toMatch(/name/);
    expect(designProblem("X", "ion_drive", [], [])).toMatch(/not a hull/);
    expect(designProblem("X", "hull_small", ["ion_drive", "ion_drive", "ion_drive", "ion_drive"], [])).toMatch(/3 slots/);
    expect(designProblem("X", "hull_small", ["hull_small"], [])).toMatch(/one hull/);
    expect(designProblem("X", "hull_small", ["fusion_drive"], [])).toMatch(/isn't researched/);
    expect(designProblem("X", "hull_medium", [], [])).toMatch(/isn't researched/);
    expect(designProblem("X", "hull_medium", ["fusion_drive"], ["e_yards", "e_frames", "e_fusion"])).toBeNull();
  });

  it("are saved by command, with unique names", () => {
    const s = game();
    empire(s).research.known.push("e_lanes");
    const cmd: Command = { type: "DesignShip", name: "Lancer", hull: "hull_small", parts: ["ion_drive", "pulse_laser"] };
    const after = applyOrders(s, [{ empireId: "a", commands: [cmd] }]).state;
    const d = designNamed(after, "Lancer");
    expect(d).toMatchObject({ hull: "hull_small", parts: ["ion_drive", "pulse_laser"] });
    expect(d.id).toBe(s.nextId);
    expect(rejected(after, cmd)).toMatch(/exists/);
    expect(rejected(s, { ...cmd, parts: ["plasma_lance"] })).toMatch(/researched/);
  });
});

describe("a new game", () => {
  it("gives every empire the starting designs and its home explored, but no ships", () => {
    const s = bare(2);
    for (const e of s.empires) {
      expect(e.designs.map((d) => d.name)).toEqual(CONTENT.ships.startingDesigns.map((d) => d.name));
      // The starting designs have no lane drive: they never leave their system.
      for (const d of e.designs) expect(designStats(d).speed).toBe(0);
      expect(fleetsOf(s, e.id)).toHaveLength(CONTENT.ships.startingShips.length);
      expect(e.explored).toEqual([e.homeSystemId]);
    }
    const ids = [...s.empires.flatMap((e) => e.designs.map((d) => d.id)), ...s.fleets.flatMap((f) => [f.id, ...f.ships.map((x) => x.id)])];
    expect(new Set(ids).size).toBe(ids.length);
    expect(Math.max(...ids)).toBe(s.nextId - 1);
  });
});

describe("routes", () => {
  it("follow lanes and are never longer than the fewest-jumps route", () => {
    const s = game();
    const lengths = laneLengths(s.galaxy);
    const adj = laneAdjacency(s.galaxy);
    const n = s.galaxy.systems.length;
    for (let from = 0; from < n; from += 3) {
      for (let to = 0; to < n; to += 5) {
        const path = shortestPath(s.galaxy, from, to)!;
        expect(path.at(-1) ?? from).toBe(to);
        let total = 0;
        let at = from;
        for (const next of path) {
          expect(adj[at]).toContain(next);
          total += lengths.get(at < next ? at * 100_000 + next : next * 100_000 + at)!;
          at = next;
        }
        // Compare with a breadth-first (fewest jumps) path.
        const prev = new Map<number, number>([[from, -1]]);
        const queue = [from];
        while (queue.length) {
          const cur = queue.shift()!;
          for (const nb of adj[cur]!) if (!prev.has(nb)) (prev.set(nb, cur), queue.push(nb));
        }
        let bfs = 0;
        for (let x = to; x !== from; x = prev.get(x)!) {
          const p = prev.get(x)!;
          bfs += lengths.get(p < x ? p * 100_000 + x : x * 100_000 + p)!;
        }
        expect(total).toBeLessThanOrEqual(bfs);
      }
    }
  });

  it("estimate travel time by simulating the moves", () => {
    const s = game();
    const [a, b] = [s.galaxy.lanes[0]!.a, s.galaxy.lanes[0]!.b];
    const len = s.galaxy.lanes[0]!.length;
    expect(travelTurns(s.galaxy, { systemId: a, route: [b], progress: 0 }, len)).toBe(1);
    expect(travelTurns(s.galaxy, { systemId: a, route: [b], progress: 0 }, len - 1)).toBe(2);
    expect(travelTurns(s.galaxy, { systemId: a, route: [b], progress: 1 }, len - 1)).toBe(1);
    expect(travelTurns(s.galaxy, { systemId: a, route: [], progress: 0 }, 0)).toBe(0);
    expect(travelTurns(s.galaxy, { systemId: a, route: [b], progress: 0 }, 0)).toBe(Infinity);
  });

  it("can see sensor range in jumps", () => {
    const s = game();
    const home = empire(s).homeSystemId;
    expect(systemsInRange(s.galaxy, home, 0)).toEqual([home]);
    const one = systemsInRange(s.galaxy, home, 1);
    expect(one).toEqual([home, ...laneAdjacency(s.galaxy)[home]!].sort((x, y) => x - y));
  });
});

describe("movement", () => {
  it("moves fleets along their route at their speed, exploring as they go", () => {
    let s = game();
    const scout = fleetOf(s, "Pathfinder");
    const far = s.galaxy.systems.map((x) => x.id).find((id) => (shortestPath(s.galaxy, scout.systemId, id) ?? []).length >= 3)!;
    s = applyOrders(s, [{ empireId: "a", commands: [{ type: "MoveFleet", fleetId: scout.id, to: far }] }]).state;
    const route = [...findFleet(s, scout.id)!.route];
    const speed = fleetStats(empire(s), findFleet(s, scout.id)!).speed;
    expect(speed).toBe(220);
    const eta = travelTurns(s.galaxy, findFleet(s, scout.id)!, speed);

    const events: TurnEvent[] = [];
    for (let i = 0; i < eta; i++) {
      const r = turn(s);
      events.push(...r.events);
      s = r.state;
      if (i < eta - 1) expect(findFleet(s, scout.id)!.systemId).not.toBe(far);
    }
    expect(findFleet(s, scout.id)).toMatchObject({ systemId: far, route: [], progress: 0 });
    expect(events).toContainEqual({ type: "FleetArrived", empireId: "a", fleetId: scout.id, systemId: far });
    for (const sys of route) expect(empire(s).explored).toContain(sys);
    expect(events.filter((e) => e.type === "SystemExplored")).toHaveLength(route.length);
  });

  it("finishes the lane it is on before turning round", () => {
    let s = game();
    const scout = fleetOf(s, "Pathfinder");
    const home = scout.systemId;
    const lane = s.galaxy.lanes.filter((l) => (l.a === home || l.b === home) && l.length > 220).at(0);
    if (!lane) return; // every lane from this home is short; nothing to test
    const next = lane.a === home ? lane.b : lane.a;
    s = turn(s, [{ type: "MoveFleet", fleetId: scout.id, to: next }]).state;
    expect(findFleet(s, scout.id)!.progress).toBe(220);
    const back = applyOrders(s, [{ empireId: "a", commands: [{ type: "MoveFleet", fleetId: scout.id, to: home }] }]).state;
    expect(findFleet(back, scout.id)!.route).toEqual([next, home]);
  });

  it("stops a fleet sent where it already is, and refuses fleets with no drive", () => {
    let s = game();
    const scout = fleetOf(s, "Pathfinder");
    const away = laneAdjacency(s.galaxy)[scout.systemId]![0]!;
    s = applyOrders(s, [
      { empireId: "a", commands: [{ type: "MoveFleet", fleetId: scout.id, to: away }, { type: "MoveFleet", fleetId: scout.id, to: scout.systemId }] },
    ]).state;
    expect(findFleet(s, scout.id)!.route).toEqual([]);

    s = applyOrders(s, [{ empireId: "a", commands: [{ type: "DesignShip", name: "Buoy", hull: "hull_small", parts: [] }] }]).state;
    const buoy = spawnFleet(s, empire(s), scout.systemId, [designNamed(s, "Buoy").id]);
    expect(rejected(s, { type: "MoveFleet", fleetId: buoy.id, to: away })).toMatch(/lane drive/);
    expect(rejected(s, { type: "MoveFleet", fleetId: buoy.id, to: buoy.systemId })).toBeUndefined();
    expect(rejected(s, { type: "MoveFleet", fleetId: buoy.id, to: 9999 })).toMatch(/no such system/);
  });

  it("moves at the slowest ship's speed", () => {
    const s = game();
    const scout = fleetOf(s, "Pathfinder");
    const settler = fleetOf(s, "Wayfarer");
    const merged = applyOrders(s, [{ empireId: "a", commands: [{ type: "MergeFleets", fleetId: scout.id, into: settler.id }] }]).state;
    expect(fleetStats(empire(merged), findFleet(merged, settler.id)!).speed).toBe(110);
  });
});

describe("inside a system", () => {
  /** A driveless colony ship at the edge of the home system, and a planet there it could settle. */
  function setup() {
    const s = bare();
    const e = empire(s);
    const ship = spawnFleet(s, e, e.homeSystemId, [designNamed(s, "Settler").id]);
    const target = s.galaxy.systems[e.homeSystemId]!.planetIds.map((id) => s.galaxy.planets[id]!).find((p) => canSettle(p) && !findColony(s, p.id));
    return { s, ship, target };
  }

  it("lets any ship fly between planets, but only lane drives leave", () => {
    const { s, ship } = setup();
    const e = empire(s);
    const other = s.galaxy.systems[e.homeSystemId]!.planetIds.find((p) => p !== e.homePlanetId)!;
    const r = turn(s, [{ type: "MoveInSystem", fleetId: ship.id, planetId: other }]);
    expect(findFleet(r.state, ship.id)).toMatchObject({ systemId: e.homeSystemId, orbit: other, bound: null });
    const away = laneAdjacency(s.galaxy)[e.homeSystemId]![0]!;
    expect(rejected(s, { type: "MoveFleet", fleetId: ship.id, to: away })).toMatch(/lane drive/);
    const elsewhere = s.galaxy.planets.find((p) => p.systemId !== e.homeSystemId)!;
    expect(rejected(s, { type: "MoveInSystem", fleetId: ship.id, planetId: elsewhere.id })).toMatch(/isn't in this system/);
  });

  it("settles a planet of the home system without ever leaving it", () => {
    const { s, ship, target } = setup();
    if (!target) return; // nothing settleable at this home
    let r = turn(s, [{ type: "Colonize", fleetId: ship.id, planetId: target.id }]);
    expect(findColony(r.state, target.id)).toBeUndefined();
    r = turn(r.state);
    expect(findColony(r.state, target.id)).toMatchObject({ empireId: "a" });
  });

  it("only merges fleets at the same place", () => {
    const { s, ship } = setup();
    const e = empire(s);
    const other = spawnFleet(s, e, e.homeSystemId, [designNamed(s, "Picket").id], e.homePlanetId);
    expect(rejected(s, { type: "MergeFleets", fleetId: ship.id, into: other.id })).toMatch(/different places/);
    ship.orbit = e.homePlanetId;
    expect(rejected(s, { type: "MergeFleets", fleetId: ship.id, into: other.id })).toBeUndefined();
  });

  it("leaves orbit for the lanes and arrives at the edge of the next system", () => {
    let s = game();
    const scout = fleetOf(s, "Pathfinder");
    scout.orbit = empire(s).homePlanetId;
    const away = laneAdjacency(s.galaxy)[scout.systemId]![0]!;
    s = turn(s, [{ type: "MoveFleet", fleetId: scout.id, to: away }]).state;
    while (findFleet(s, scout.id)!.route.length > 0) s = turn(s).state;
    expect(findFleet(s, scout.id)).toMatchObject({ systemId: away, orbit: null });
  });
});

describe("fleet orders", () => {
  it("merge and split fleets holding position in the same system", () => {
    let s = game();
    const scout = fleetOf(s, "Pathfinder");
    const settler = fleetOf(s, "Wayfarer");
    s = applyOrders(s, [{ empireId: "a", commands: [{ type: "MergeFleets", fleetId: scout.id, into: settler.id }] }]).state;
    expect(fleetsOf(s)).toHaveLength(1);
    expect(findFleet(s, settler.id)!.ships).toHaveLength(2);

    const shipId = findFleet(s, settler.id)!.ships[0]!.id;
    expect(rejected(s, { type: "SplitFleet", fleetId: settler.id, ships: findFleet(s, settler.id)!.ships.map((x) => x.id) })).toMatch(/every ship/);
    const before = s.nextId;
    s = applyOrders(s, [{ empireId: "a", commands: [{ type: "SplitFleet", fleetId: settler.id, ships: [shipId] }] }]).state;
    const split = findFleet(s, before)!;
    expect(split.ships.map((x) => x.id)).toEqual([shipId]);
    expect(split.systemId).toBe(settler.systemId);
    expect(s.fleets.map((f) => f.id)).toEqual([...s.fleets.map((f) => f.id)].sort((a, b) => a - b));
  });

  it("refuse other empires' fleets, moving fleets and bad names", () => {
    const s = game(2);
    const theirs = fleetsOf(s, "b")[0]!;
    const mine = fleetOf(s, "Pathfinder");
    expect(rejected(s, { type: "MoveFleet", fleetId: theirs.id, to: 0 })).toMatch(/not your fleet/);
    expect(rejected(s, { type: "RenameFleet", fleetId: mine.id, name: " " })).toMatch(/empty/);
    const moving = applyOrders(s, [
      { empireId: "a", commands: [{ type: "MoveFleet", fleetId: mine.id, to: laneAdjacency(s.galaxy)[mine.systemId]![0]! }] },
    ]).state;
    expect(rejected(moving, { type: "MergeFleets", fleetId: mine.id, into: fleetOf(s, "Wayfarer").id })).toMatch(/holding/);
  });
});

describe("colonization", () => {
  it("settles a planet with a colony ship, using up the ship", () => {
    let s = game();
    const settler = fleetOf(s, "Wayfarer");
    const { planet } = nearestSettleable(s, settler.systemId);
    expect(rejected(s, { type: "Colonize", fleetId: settler.id, planetId: planet.id })).toMatch(/isn't in this system/);

    s = turn(s, [{ type: "MoveFleet", fleetId: settler.id, to: planet.systemId }]).state;
    while (findFleet(s, settler.id)!.route.length > 0) s = turn(s).state;
    expect(rejected(s, { type: "Colonize", fleetId: fleetOf(s, "Pathfinder").id, planetId: planet.id })).toBeDefined();

    // It arrives at the edge of the system, so it first flies into orbit...
    expect(findFleet(s, settler.id)!.orbit).toBeNull();
    const flying = turn(s, [{ type: "Colonize", fleetId: settler.id, planetId: planet.id }]);
    expect(flying.events.map((e) => e.type)).not.toContain("ColonyFounded");
    expect(findFleet(flying.state, settler.id)).toMatchObject({ orbit: planet.id, bound: null, colonize: planet.id });
    // ...and settles the cycle after.
    const r = turn(flying.state);
    expect(r.events).toContainEqual({ type: "ColonyFounded", empireId: "a", planetId: planet.id, fleetId: settler.id });
    const colony = findColony(r.state, planet.id)!;
    expect(colony).toMatchObject({ empireId: "a", population: CONTENT.colony.minPopulation });
    expect(findFleet(r.state, settler.id)).toBeUndefined();
    expect(r.state.colonies.map((c) => c.planetId)).toEqual([...r.state.colonies.map((c) => c.planetId)].sort((a, b) => a - b));
    expect(visibleSystems(r.state, "a")).toContain(planet.systemId);
  });

  it("gives a contested planet to one claimant, chosen by the turn's RNG", () => {
    const s = game(2);
    const a = fleetOf(s, "Wayfarer", "a");
    const b = fleetOf(s, "Wayfarer", "b");
    const { planet } = nearestSettleable(s, a.systemId);
    for (const f of [a, b]) {
      f.systemId = planet.systemId;
      f.orbit = planet.id;
    }
    const r = resolveTurn(s, [
      { empireId: "a", commands: [{ type: "Colonize", fleetId: a.id, planetId: planet.id }] },
      { empireId: "b", commands: [{ type: "Colonize", fleetId: b.id, planetId: planet.id }] },
    ]);
    const founded = r.events.filter((e) => e.type === "ColonyFounded");
    const failed = r.events.filter((e) => e.type === "ColonizeFailed");
    expect(founded).toHaveLength(1);
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({ reason: expect.stringMatching(/another empire/) });
    const loser = founded[0]!.empireId === "a" ? b : a;
    expect(findFleet(r.state, loser.id)!.ships).toHaveLength(1);
    // Same inputs, same winner.
    const again = resolveTurn(s, [
      { empireId: "b", commands: [{ type: "Colonize", fleetId: b.id, planetId: planet.id }] },
      { empireId: "a", commands: [{ type: "Colonize", fleetId: a.id, planetId: planet.id }] },
    ]);
    expect(again.events.filter((e) => e.type === "ColonyFounded")).toEqual(founded);
  });
});

describe("shipbuilding", () => {
  function withShipyard(s: GameState) {
    const colony = findColony(s, empire(s).homePlanetId)!;
    const tile = colony.tiles.findIndex((t) => t.building === null && t.terrain !== "rough");
    colony.tiles[tile]!.building = CONTENT.ships.shipyardBuilding;
    return colony;
  }

  it("needs a shipyard", () => {
    const s = bare();
    const cmd: Command = { type: "QueueShip", planetId: empire(s).homePlanetId, design: designNamed(s, "Picket").id };
    expect(rejected(s, cmd)).toMatch(/shipyard/);
    withShipyard(s);
    expect(rejected(s, cmd)).toBeUndefined();
    expect(rejected(s, { ...cmd, design: 9999 })).toMatch(/no such design/);
  });

  it("builds a ship with colony industry and launches it as a new fleet, in orbit of its yard", () => {
    let s = bare();
    withShipyard(s);
    const design = designNamed(s, "Picket");
    s = turn(s, [{ type: "QueueShip", planetId: empire(s).homePlanetId, design: design.id }]).state;
    let built: TurnEvent | undefined;
    for (let i = 0; i < 40 && !built; i++) {
      const r = turn(s);
      s = r.state;
      built = r.events.find((e) => e.type === "ShipBuilt");
    }
    expect(built).toBeDefined();
    const fleet = findFleet(s, (built as { fleetId: number }).fleetId)!;
    expect(fleet).toMatchObject({
      empireId: "a",
      systemId: empire(s).homeSystemId,
      orbit: empire(s).homePlanetId,
      ships: [{ design: design.id }],
    });
    expect(fleet.name).toMatch(/^Picket \d+$/);
  });

  it("launches one ship a cycle from each yard", () => {
    const s = bare();
    const colony = withShipyard(s);
    const picket = designNamed(s, "Picket").id;
    colony.progress = 10_000;
    const r = turn(s, [
      { type: "QueueShip", planetId: colony.planetId, design: picket },
      { type: "QueueShip", planetId: colony.planetId, design: picket },
    ]);
    expect(r.events.filter((e) => e.type === "ShipBuilt")).toHaveLength(1);
    expect(turn(r.state).events.filter((e) => e.type === "ShipBuilt")).toHaveLength(1);
  });

  it("stops at the navy's limit, which shipyards and other buildings raise", () => {
    let s = bare();
    expect(commandLimit(s, "a")).toBe(CONTENT.ships.baseCommand);
    const colony = withShipyard(s);
    const limit = commandLimit(s, "a");
    expect(limit).toBe(CONTENT.ships.baseCommand + CONTENT.buildings[CONTENT.ships.shipyardBuilding]!.command!);
    const queue: Command = { type: "QueueShip", planetId: colony.planetId, design: designNamed(s, "Picket").id };
    s = applyOrders(s, [{ empireId: "a", commands: Array.from({ length: limit }, () => queue) }]).state;
    expect(rejected(s, queue)).toMatch(/limit/);

    // Ships in service count too: a full navy can't queue more.
    const t = bare();
    withShipyard(t);
    for (let i = 0; i < limit; i++) spawnFleet(t, empire(t), empire(t).homeSystemId, [designNamed(t, "Picket").id]);
    expect(rejected(t, queue)).toMatch(/limit/);
    const dock = findColony(t, empire(t).homePlanetId)!.tiles.find((x) => x.building === null && x.terrain !== "rough")!;
    dock.building = "drydock";
    expect(rejected(t, queue)).toBeUndefined();
  });

  it("allows one shipyard and one dry dock per colony", () => {
    let s = bare();
    const colony = withShipyard(s);
    empire(s).research.known.push("e_yards", "e_drydock");
    const free = () => findColony(s, colony.planetId)!.tiles.findIndex((t, i) => t.building === null && t.terrain !== "rough" && !findColony(s, colony.planetId)!.queue.some((q) => q.kind === "building" && q.tile === i));
    expect(rejected(s, { type: "QueueBuilding", planetId: colony.planetId, building: "shipyard", tile: free() })).toMatch(/only one/);
    s = applyOrders(s, [{ empireId: "a", commands: [{ type: "QueueBuilding", planetId: colony.planetId, building: "drydock", tile: free() }] }]).state;
    expect(rejected(s, { type: "QueueBuilding", planetId: colony.planetId, building: "drydock", tile: free() })).toMatch(/only one/);
  });

  it("drops a queued ship if the shipyard is gone", () => {
    const s = bare();
    const colony = withShipyard(s);
    const yard = colony.tiles.findIndex((t) => t.building === CONTENT.ships.shipyardBuilding);
    const r = turn(s, [
      { type: "QueueShip", planetId: colony.planetId, design: designNamed(s, "Settler").id },
      { type: "Demolish", planetId: colony.planetId, tile: yard },
    ]);
    expect(r.events.map((e) => e.type)).toContain("ShipCancelled");
    expect(findColony(r.state, colony.planetId)!.queue).toEqual([]);
  });
});

describe("a scripted 100-cycle game with ships", () => {
  /** Yards, then lane drives; settle the home system with driveless Settlers, then fly Wayfarers further out. */
  function play(turns: number): GameState {
    let s = bare(2, "ship-golden");
    for (let i = 0; i < turns; i++) {
      const batches = s.empires.map((e) => {
        const commands: Command[] = [];
        if (i === 0) {
          commands.push({ type: "QueueResearch", tech: "e_yards", position: "back" });
          commands.push({ type: "QueueResearch", tech: "e_lanes", position: "back" });
        }
        const wayfarer = e.designs.find((d) => d.name === "Wayfarer");
        if (!wayfarer && e.research.known.includes("e_lanes")) {
          commands.push({ type: "DesignShip", name: "Wayfarer", hull: "hull_small", parts: ["ion_drive", "colony_pod"] });
        }
        for (const f of fleetsOf(s, e.id)) {
          if (f.route.length > 0 || f.bound !== null || f.colonize !== null) continue;
          const stats = fleetStats(e, f);
          if (stats.colonizers.length === 0) continue;
          const here = s.galaxy.systems[f.systemId]!.planetIds.find((p) => canSettle(s.galaxy.planets[p]!) && !findColony(s, p));
          if (here !== undefined) commands.push({ type: "Colonize", fleetId: f.id, planetId: here });
          else if (stats.speed > 0) commands.push({ type: "MoveFleet", fleetId: f.id, to: nearestSettleable(s, f.systemId).planet.systemId });
        }
        const home = findColony(s, e.homePlanetId)!;
        if (home.queue.length === 0) {
          const yard = home.tiles.some((t) => t.building === CONTENT.ships.shipyardBuilding);
          const free = home.tiles.findIndex((t) => t.building === null && t.terrain !== "rough");
          const homeFree = s.galaxy.systems[e.homeSystemId]!.planetIds.some((p) => canSettle(s.galaxy.planets[p]!) && !findColony(s, p));
          if (!yard && e.research.known.includes("e_yards") && free >= 0) {
            commands.push({ type: "QueueBuilding", planetId: home.planetId, building: "shipyard", tile: free });
          } else if (yard && (homeFree || wayfarer)) {
            const design = homeFree ? e.designs.find((d) => d.name === "Settler")! : wayfarer!;
            commands.push({ type: "QueueShip", planetId: home.planetId, design: design.id });
          } else if (free >= 0) {
            commands.push({ type: "QueueBuilding", planetId: home.planetId, building: "forge", tile: free });
          }
        }
        return { empireId: e.id, commands };
      });
      s = resolveTurn(s, batches).state;
    }
    return s;
  }

  it("builds yards, settles at home first, then crosses the lanes", () => {
    const s = play(100);
    for (const e of s.empires) {
      expect(e.research.known).toContain("e_lanes");
      expect(s.colonies.filter((c) => c.empireId === e.id).length).toBeGreaterThan(1);
    }
  });

  it("is pinned to a golden checksum (update only when rules change on purpose)", () => {
    expect(checksum(play(100))).toMatchInlineSnapshot(`"ab07b9af"`);
  });
});
