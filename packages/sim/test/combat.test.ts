import { CONTENT } from "@game/content";
import { describe, expect, it } from "vitest";
import {
  type BattlePlan,
  type Combatant,
  type Gun,
  type RoundOrders,
  autoOrders,
  battleLikely,
  battleStateAt,
  fight,
} from "../src/combat/battle";
import { colonyDefense, garrison } from "../src/combat/defense";
import type { Command } from "../src/commands";
import { laneAdjacency } from "../src/galaxy/graph";
import { checksum } from "../src/hash";
import { Rng } from "../src/rng";
import { findFleet, spawnFleet } from "../src/ships/fleet";
import { shortestPath } from "../src/ships/route";
import type { Fleet } from "../src/ships/types";
import { type Empire, type GameState, createGame, findColony } from "../src/state";
import { type TurnEvent, applyOrders, resolveTurn, stepTurn } from "../src/turn";
import { withLaneShips } from "./helpers";

const rules = CONTENT.combat;

/** A gun that never misses, unless told otherwise. */
function gun(damage: number, extra: Partial<Gun> = {}): Gun {
  return { part: "test", name: "Test gun", damage, accuracy: 1, pierce: 0, drain: 0, ...extra };
}

function unit(key: string, empireId: string, weapons: (number | Gun)[], hp: number, shield = 0, kind: Combatant["kind"] = "ship"): Combatant {
  const guns = weapons.map((w) => (typeof w === "number" ? gun(w) : w));
  return { key, empireId, kind, name: key, hull: kind === "ship" ? "hull_small" : null, guns, shield, maxHp: hp, hp };
}

/** A colony-like target: it can't evade. */
const post = (key: string, empireId: string, hp: number, shield = 0) => unit(key, empireId, [], hp, shield, "colony");

/** Two empires at war. Their species have no say in combat, so the rules under test are the plain ones. */
function game(seed = "combat-tests"): GameState {
  const s = createGame({
    seed,
    galaxySize: "small",
    empires: [
      { id: "a", name: "A", species: "lithari" },
      { id: "b", name: "B", species: "quorra" },
    ],
  });
  s.relations.push({ a: "a", b: "b", met: 1, since: 1, stance: "war", trade: false, research: false, attitude: [0, 0] });
  return withLaneShips(s);
}

const empire = (s: GameState, id: string): Empire => s.empires.find((e) => e.id === id)!;

/** Give an empire a design (skipping research) and a fleet of it at a system. */
function arm(s: GameState, id: string, name: string, hull: string, parts: string[], count: number, at: number): Fleet {
  const e = empire(s, id);
  let design = e.designs.find((d) => d.name === name);
  if (!design) {
    design = { id: s.nextId++, name, hull, parts };
    e.designs.push(design);
  }
  return spawnFleet(s, e, at, Array.from({ length: count }, () => design.id));
}

const picket = (s: GameState, id: string, count: number, at: number) =>
  arm(s, id, "Gunship", "hull_small", ["ion_drive", "pulse_laser", "pulse_laser"], count, at);
const troopers = (s: GameState, id: string, count: number, at: number) =>
  arm(s, id, "Lander", "hull_small", ["ion_drive", "troop_bay", "troop_bay"], count, at);

const battles = (events: TurnEvent[]) => events.filter((e) => e.type === "Battle");

describe("battles", () => {
  it("are fought in simultaneous rounds until one side can't fire", () => {
    const a = unit("a1", "a", [3, 3], 10);
    const b = post("b1", "b", 10);
    const report = fight(0, [a, b], Rng.fromSeed("x"), rules);
    expect(report.rounds).toHaveLength(2); // 6 damage a round against 10 hp
    expect(b.hp).toBe(0);
    expect(report.final).toEqual({ a1: 10, b1: 0 });
    expect(report.empires).toEqual(["a", "b"]);
  });

  it("let shields soak each hit down to the minimum damage", () => {
    const a = unit("a1", "a", [3], 100);
    const b = post("b1", "b", 100, 5);
    const report = fight(0, [a, b], Rng.fromSeed("x"), rules);
    expect(report.rounds).toHaveLength(rules.maxRounds);
    expect(b.hp).toBe(100 - rules.maxRounds * rules.minDamage);
  });

  it("lands damage at the end of each round, so both sides fire in the round they die", () => {
    const a = unit("a1", "a", [10], 10);
    const b = unit("b1", "b", [10], 10);
    fight(0, [a, b], Rng.fromSeed("x"), rules);
    expect([a.hp, b.hp]).toEqual([0, 0]);
  });

  it("don't happen without guns or without enemies", () => {
    expect(battleLikely([unit("a1", "a", [], 5), unit("b1", "b", [], 5)])).toBe(false);
    expect(battleLikely([unit("a1", "a", [3], 5), unit("a2", "a", [3], 5)])).toBe(false);
    expect(battleLikely([unit("a1", "a", [3], 5), unit("b1", "b", [], 5)])).toBe(true);
  });

  it("are deterministic for a given RNG state", () => {
    const make = () => [unit("a1", "a", [3, 3], 20), unit("a2", "a", [3], 20), unit("b1", "b", [6], 30), unit("b2", "b", [2], 12)];
    const r1 = fight(0, make(), Rng.fromSeed("same"), rules);
    const r2 = fight(0, make(), Rng.fromSeed("same"), rules);
    expect(r2).toEqual(r1);
  });

  it("can miss: each shot rolls against the gun's accuracy", () => {
    const a = unit("a1", "a", [gun(1, { accuracy: 0.5 })], 100);
    const report = fight(0, [a, post("b1", "b", 100)], Rng.fromSeed("misses"), rules);
    const shots = report.rounds.flatMap((r) => r.shots);
    expect(shots.some((x) => x.hit) && shots.some((x) => !x.hit)).toBe(true);
    expect(shots.filter((x) => !x.hit).every((x) => x.damage === 0)).toBe(true);
  });

  it("make evading ships harder to hit, and they hold their fire", () => {
    const hits = (evade: boolean) => {
      const a = unit("a1", "a", [gun(1, { accuracy: 0.8 })], 100);
      const b = unit("b1", "b", [1], 1000);
      const report = fight(0, [a, b], Rng.fromSeed("evade"), { ...rules, maxRounds: 200 }, undefined, (e) =>
        e === "b" ? { b1: { evade } } : "auto",
      );
      if (evade) expect(report.rounds.every((r) => r.evading.includes("b1") && r.shots.every((x) => x.from !== "b1"))).toBe(true);
      const shots = report.rounds.flatMap((r) => r.shots).filter((x) => x.from === "a1");
      return shots.filter((x) => x.hit).length / shots.length;
    };
    expect(hits(true)).toBeLessThan(hits(false) * 0.6);
  });

  it("fire where they're told, gun by gun; null holds a gun's fire, a bad target falls back", () => {
    const a = unit("a1", "a", [2, 2, 2], 100);
    const b1 = post("b1", "b", 100);
    const b2 = post("b2", "b", 100);
    const report = fight(0, [a, b1, b2], Rng.fromSeed("x"), { ...rules, maxRounds: 1 }, undefined, (e) =>
      e === "a" ? { a1: { targets: ["b2", null, "nobody"] } } : "auto",
    );
    const shots = report.rounds[0]!.shots;
    expect(shots.map((x) => [x.gun, x.to])).toEqual([
      [0, "b2"],
      [2, expect.stringMatching(/^b[12]$/)],
    ]);
  });

  it("let piercing guns cut through shields, and ion guns wear them down", () => {
    const pierce = fight(0, [unit("a1", "a", [gun(6, { pierce: 4 })], 50), post("b1", "b", 50, 5)], Rng.fromSeed("x"), { ...rules, maxRounds: 1 });
    expect(pierce.rounds[0]!.shots[0]!.damage).toBe(5); // 6 against a shield of 5, 4 of it ignored
    const ion = fight(0, [unit("a1", "a", [gun(4, { drain: 2 })], 50), post("b1", "b", 50, 5)], Rng.fromSeed("x"), { ...rules, maxRounds: 3 });
    expect(ion.rounds.map((r) => r.shots[0]!.damage)).toEqual([1, 1, 3]); // shield 5, then 3, then 1
    expect(battleStateAt(ion, 3).shield.b1).toBe(0);
  });

  it("concentrate fire on their own: guns finish a damaged enemy before moving on", () => {
    const a = unit("a1", "a", [5, 5, 5], 50);
    const hurt = unit("b1", "b", [3], 5);
    const fresh = unit("b2", "b", [3], 40);
    const orders = autoOrders("a", [a, hurt, fresh], { a1: 0, b1: 0, b2: 0 }, rules);
    expect(orders.a1!.targets).toEqual(["b1", "b2", "b2"]);
    expect(autoOrders("b", [a, post("p", "b", 10), unit("u", "b", [], 10)], {}, rules)).toMatchObject({ u: { evade: true } });
  });
});

describe("colony defence", () => {
  it("adds up the colony's buildings, and garrisons by population", () => {
    const s = game();
    const colony = findColony(s, empire(s, "a").homePlanetId)!;
    const core = CONTENT.buildings.core!.defense!;
    expect(colonyDefense(colony)).toMatchObject({ attack: 0, structure: core.structure, troops: core.troops, guns: [] });
    expect(garrison(colony)).toBe(colony.population * rules.troopsPerPop + core.troops);
    const free = colony.tiles.findIndex((t) => t.building === null && t.terrain !== "rough");
    colony.tiles[free]!.building = "battery";
    expect(colonyDefense(colony).guns).toEqual([CONTENT.buildings.battery!.defense!.attack]);
  });
});

describe("the combat phase", () => {
  it("fights where hostile fleets meet, removing destroyed ships and reporting to both sides", () => {
    const s = game();
    const home = empire(s, "b").homeSystemId;
    const attackers = picket(s, "a", 8, home);
    const r = resolveTurn(s, []);
    const b = battles(r.events);
    expect(b.map((e) => e.empireId)).toEqual(["a", "b"]);
    // B's unarmed starting ships are destroyed; its colony core soaks some fire but has no guns.
    expect(r.state.fleets.filter((f) => f.empireId === "b")).toHaveLength(0);
    expect(findFleet(r.state, attackers.id)!.ships).toHaveLength(8);
  });

  it("leaves unarmed strangers alone", () => {
    const s = game();
    const pathfinder = s.fleets.find((f) => f.empireId === "a")!;
    pathfinder.systemId = empire(s, "b").homeSystemId;
    expect(battles(resolveTurn(s, []).events)).toHaveLength(0);
  });

  it("keeps damage on surviving ships and repairs it over time", () => {
    const s = game();
    const away = s.galaxy.systems.find(
      (x) => x.id !== empire(s, "a").homeSystemId && x.id !== empire(s, "b").homeSystemId,
    )!.id;
    const strong = arm(s, "a", "Brick", "hull_small", ["armor_plate", "armor_plate", "pulse_laser"], 1, away);
    picket(s, "b", 1, away);
    let r = resolveTurn(s, []);
    const ship = findFleet(r.state, strong.id)!.ships[0]!;
    expect(ship.damage).toBeGreaterThan(0);
    const before = ship.damage;
    // Ships are tough now, so the picket may still be there: take it away before the next turn.
    r.state.fleets = r.state.fleets.filter((f) => f.empireId !== "b" || f.systemId !== away);
    r = resolveTurn(r.state, []);
    expect(findFleet(r.state, strong.id)!.ships[0]!.damage).toBe(Math.max(0, before - rules.fieldRepair));

    // Back at a home colony it's repaired in full.
    const s2 = r.state;
    findFleet(s2, strong.id)!.systemId = empire(s2, "a").homeSystemId;
    findFleet(s2, strong.id)!.ships[0]!.damage = 7;
    expect(findFleet(resolveTurn(s2, []).state, strong.id)!.ships[0]!.damage).toBe(0);
  });

  it("stops fleets entering a system held by armed enemies", () => {
    const s = game();
    const scout = s.fleets.find((f) => f.empireId === "a")!;
    const target = s.galaxy.systems
      .map((x) => x.id)
      .find((id) => (shortestPath(s.galaxy, scout.systemId, id) ?? []).length >= 3)!;
    const path = shortestPath(s.galaxy, scout.systemId, target)!;
    const block = path[1]!; // the second system on the way, so the fleet would otherwise pass through
    picket(s, "b", 3, block);
    let state = applyOrders(s, [{ empireId: "a", commands: [{ type: "MoveFleet", fleetId: scout.id, to: target }] }]).state;
    const events: TurnEvent[] = [];
    for (let i = 0; i < 10 && findFleet(state, scout.id); i++) {
      const r = resolveTurn(state, []);
      events.push(...r.events);
      state = r.state;
    }
    expect(events).toContainEqual({ type: "FleetBlockaded", empireId: "a", fleetId: scout.id, systemId: block });
    // It stopped there and fought (and, being unarmed, lost), never reaching its target.
    expect(battles(events).some((e) => e.systemId === block)).toBe(true);
    expect(events.some((e) => e.type === "FleetArrived" && e.fleetId === scout.id)).toBe(false);
  });
});

describe("battles a player commands", () => {
  function setup() {
    const s = game();
    const home = empire(s, "b").homeSystemId;
    picket(s, "a", 2, home);
    picket(s, "b", 2, home);
    return { s, home };
  }

  it("stop the turn at each round for orders, and end as resolveTurn would with the finished plan", () => {
    const { s, home } = setup();
    const plans: Record<string, BattlePlan> = {};
    const batch = () => [{ empireId: "a", commands: [], battles: plans }];
    let step = stepTurn(s, batch());
    let rounds = 0;
    while (step.kind === "battle") {
      const { battle } = step;
      expect([battle.empireId, battle.systemId, battle.round]).toEqual(["a", home, rounds]);
      expect(battle.report.rounds).toHaveLength(rounds);
      const alive = battle.report.combatants.filter((c) => battle.hp[c.key]! > 0);
      const target = alive.find((c) => c.empireId === "b" && c.kind === "ship")!.key;
      const orders: RoundOrders = {};
      for (const c of alive) if (c.empireId === "a") orders[c.key] = { targets: c.guns.map(() => target) };
      ((plans[String(home)] ??= []) as RoundOrders[]).push(orders);
      rounds++;
      step = stepTurn(s, batch());
    }
    expect(rounds).toBeGreaterThan(1);
    const direct = resolveTurn(s, batch());
    expect(checksum(step.result.state)).toBe(checksum(direct.state));
    // Every shot of A's in the first round went where it was told.
    const report = battles(step.result.events).find((e) => e.empireId === "a")!.report;
    const first = (plans[String(home)] as RoundOrders[])[0]!;
    const told = Object.values(first)[0]!.targets![0];
    expect(report.rounds[0]!.shots.filter((x) => x.from in first).every((x) => x.to === told)).toBe(true);
  });

  it("can be left to the captains, and don't stop a turn for empires that don't command them", () => {
    const { s, home } = setup();
    expect(stepTurn(s, [{ empireId: "a", commands: [], battles: { [home]: "auto" } }]).kind).toBe("done");
    expect(checksum(resolveTurn(s, [{ empireId: "a", commands: [], battles: { [home]: "auto" } }]).state)).toBe(
      checksum(resolveTurn(s, []).state),
    );
    expect(() => resolveTurn(s, [{ empireId: "a", commands: [], battles: {} }])).toThrow(/needs orders/);
  });
});

describe("invasion", () => {
  function setup(guns: boolean) {
    const s = game();
    const b = empire(s, "b");
    s.fleets = s.fleets.filter((f) => f.empireId !== "b"); // B has only its homeworld
    const colony = findColony(s, b.homePlanetId)!;
    if (guns) {
      const free = colony.tiles.findIndex((t) => t.building === null && t.terrain !== "rough");
      colony.tiles[free]!.building = "battery";
    }
    return { s, b, colony };
  }

  const invade = (fleet: Fleet, planetId: number): Command => ({ type: "Invade", fleetId: fleet.id, planetId });

  it("takes a colony when the troops outnumber the garrison, eliminating an empire left with nothing", () => {
    const { s, b, colony } = setup(false);
    const landers = troopers(s, "a", 2, b.homeSystemId); // 16 troops against 3 × 2 + 2 = 8
    expect(garrison(colony)).toBe(8);
    const r = resolveTurn(s, [{ empireId: "a", commands: [invade(landers, colony.planetId)] }]);
    expect(findColony(r.state, colony.planetId)!.empireId).toBe("a");
    expect(findFleet(r.state, landers.id)).toBeUndefined(); // troop ships are used up
    const inv = r.events.filter((e) => e.type === "Invasion");
    expect(inv.map((e) => e.empireId)).toEqual(["a", "b"]);
    expect(inv[0]).toMatchObject({ success: true, troops: 16, garrison: 8 });
    expect(r.events).toContainEqual({ type: "EmpireEliminated", empireId: "b" });
    expect(empire(r.state, "b").eliminated).toBe(true);
  });

  it("fails when the garrison holds, and still uses up the troops", () => {
    const { s, b, colony } = setup(false);
    const landers = troopers(s, "a", 1, b.homeSystemId); // 8 against 8
    const r = resolveTurn(s, [{ empireId: "a", commands: [invade(landers, colony.planetId)] }]);
    expect(findColony(r.state, colony.planetId)!.empireId).toBe("b");
    expect(r.events.find((e) => e.type === "Invasion")).toMatchObject({ success: false });
    expect(findFleet(r.state, landers.id)).toBeUndefined();
  });

  it("can't land while the colony's guns are firing, but can once warships silence them", () => {
    const { s, b, colony } = setup(true);
    const landers = troopers(s, "a", 2, b.homeSystemId);
    // Alone, the landers are shot to pieces (or, if any survive, the landing is called off).
    const alone = resolveTurn(s, [{ empireId: "a", commands: [invade(landers, colony.planetId)] }]);
    expect(battles(alone.events)).toHaveLength(2);
    expect(alone.events.some((e) => e.type === "Invasion")).toBe(false);
    expect(findColony(alone.state, colony.planetId)!.empireId).toBe("b");

    // With an escort strong enough to knock out the defences in one battle, the landing goes ahead.
    const escort = picket(s, "a", 6, b.homeSystemId);
    const merged = applyOrders(s, [
      { empireId: "a", commands: [{ type: "MergeFleets", fleetId: landers.id, into: escort.id }, invade(escort, colony.planetId)] },
    ]);
    expect(merged.events).toHaveLength(0);
    const r = resolveTurn(s, [
      { empireId: "a", commands: [{ type: "MergeFleets", fleetId: landers.id, into: escort.id }, invade(escort, colony.planetId)] },
    ]);
    const battle = battles(r.events)[0]!;
    expect(battle.report.final[`p${colony.planetId}`]).toBe(0);
    expect(findColony(r.state, colony.planetId)!.empireId).toBe("a");
  });

  it("refuses orders without troops, or against your own colony", () => {
    const { s, b, colony } = setup(false);
    const p = picket(s, "a", 1, b.homeSystemId);
    const reject = (c: Command) => applyOrders(s, [{ empireId: "a", commands: [c] }]).events[0];
    expect(reject(invade(p, colony.planetId))).toMatchObject({ reason: "no troops in this fleet" });
    const l = troopers(s, "a", 1, empire(s, "a").homeSystemId);
    expect(reject(invade(l, empire(s, "a").homePlanetId))).toMatchObject({ reason: "there's no enemy colony there" });
  });
});

describe("a scripted war", () => {
  /** A attacks B's home with a big fleet and landers; B defends with warships and a battery, which take some silencing now. */
  function play(turns: number): { state: GameState; events: TurnEvent[] } {
    let s = game("war-golden");
    const target = empire(s, "b");
    const home = findColony(s, target.homePlanetId)!;
    home.tiles[home.tiles.findIndex((t) => t.building === null && t.terrain !== "rough")]!.building = "battery";
    picket(s, "a", 12, empire(s, "a").homeSystemId);
    troopers(s, "a", 3, empire(s, "a").homeSystemId);
    picket(s, "b", 2, target.homeSystemId);
    const events: TurnEvent[] = [];
    for (let i = 0; i < turns && !s.victory; i++) {
      const commands: Command[] = [];
      for (const f of s.fleets.filter((x) => x.empireId === "a" && x.route.length === 0)) {
        if (f.systemId !== target.homeSystemId) commands.push({ type: "MoveFleet", fleetId: f.id, to: target.homeSystemId });
        else if (findColony(s, target.homePlanetId)!.empireId === "b") {
          commands.push({ type: "Invade", fleetId: f.id, planetId: target.homePlanetId });
        }
      }
      const r = resolveTurn(s, [{ empireId: "a", commands }]);
      events.push(...r.events);
      s = r.state;
    }
    return { state: s, events };
  }

  it("fights its way in and lands troops", () => {
    const { state, events } = play(30);
    expect(battles(events).length).toBeGreaterThan(0);
    expect(events.some((e) => e.type === "Invasion")).toBe(true);
    // A's 12 pickets against 2 pickets and a battery: B's warships shouldn't survive.
    const b = empire(state, "b");
    expect(state.fleets.some((f) => f.empireId === "b" && f.systemId === b.homeSystemId)).toBe(false);
  });

  it("is pinned to a golden checksum (update only when rules change on purpose)", () => {
    expect(checksum(play(30).state)).toMatchInlineSnapshot(`"40f4fd74"`);
  });
});

it("knows lanes (sanity for the war script)", () => {
  expect(laneAdjacency(game().galaxy).every((n) => n.length > 0)).toBe(true);
});
