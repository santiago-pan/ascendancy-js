import { CONTENT } from "@game/content";
import { describe, expect, it } from "vitest";
import { attitude, findRelation, firstContact } from "../src/diplomacy/relations";
import { strike } from "../src/events/random";
import { cloneData } from "../src/hash";
import { Rng } from "../src/rng";
import { deserializeGame, serializeGame } from "../src/save";
import { type GameState, createGame, findColony } from "../src/state";
import { applyOrders, resolveTurn } from "../src/turn";
import { keystoneSites, score, standings } from "../src/victory";
import { picket, relate } from "./helpers";

function game(extra: Partial<Parameters<typeof createGame>[0]> = {}, seed = "endgame"): GameState {
  return createGame({
    seed,
    galaxySize: "small",
    empires: [
      { id: "a", name: "A", species: "quorra", human: true },
      { id: "b", name: "B", species: "lithari" },
    ],
    ...extra,
  });
}
const empire = (s: GameState, id: string) => s.empires.find((e) => e.id === id)!;
const home = (s: GameState, id: string) => findColony(s, empire(s, id).homePlanetId)!;
const freeTile = (s: GameState, id: string) =>
  home(s, id).tiles.findIndex((t) => t.building === null && CONTENT.terrain[t.terrain].buildable);

describe("score", () => {
  it("counts population, colonies and techs", () => {
    const s = game();
    const v = CONTENT.victory.score;
    empire(s, "a").research.known.push("b_soil", "p_field");
    expect(score(s, "a")).toBe(home(s, "a").population * v.population + v.colony + 2 * v.tech);
    expect(standings(s)[0]!.empireId).toBe("a");
    empire(s, "a").eliminated = true;
    expect(score(s, "a")).toBe(0);
  });
});

describe("victory", () => {
  it("goes to the last empire standing, and ends the game", () => {
    const s = game();
    empire(s, "b").eliminated = true;
    const r = resolveTurn(s, []);
    expect(r.state.victory).toEqual({ winner: "a", kind: "conquest", turn: 1 });
    expect(r.events).toContainEqual({ type: "GameWon", empireId: "b", winner: "a", kind: "conquest" });
    expect(() => resolveTurn(r.state, [])).toThrow(/game is over/);
  });

  it("isn't conquest in a game for one", () => {
    const s = createGame({ seed: "solo", galaxySize: "small", empires: [{ id: "a", name: "A" }] });
    expect(resolveTurn(s, []).state.victory).toBeNull();
  });

  it("goes to the best score when the turn limit is reached", () => {
    let s = game({ turnLimit: 3 });
    empire(s, "b").research.known.push("b_soil", "p_field", "e_yards");
    for (let i = 0; i < 2; i++) s = resolveTurn(s, []).state;
    expect(s.victory).toBeNull();
    s = resolveTurn(s, []).state;
    expect(s.victory).toEqual({ winner: "b", kind: "score", turn: 3 });
  });

  it("goes to whoever completes a keystone gate", () => {
    const s = game();
    const b = empire(s, "b");
    const queue = { type: "QueueBuilding" as const, planetId: b.homePlanetId, building: "keystone", tile: freeTile(s, "b") };
    expect(applyOrders(s, [{ empireId: "b", commands: [queue] }]).events[0]).toMatchObject({
      reason: "Keystone Gate needs Keystone Theory",
    });
    b.research.known.push("s_keystone");
    const r = applyOrders(s, [{ empireId: "b", commands: [queue] }]);
    expect(r.events).toEqual([
      { type: "KeystoneBegun", empireId: "a", by: "b", planetId: b.homePlanetId },
      { type: "KeystoneBegun", empireId: "b", by: "b", planetId: b.homePlanetId },
    ]);
    expect(keystoneSites(r.state)).toEqual([{ empireId: "b", planetId: b.homePlanetId, percent: 0 }]);
    // Only one per empire.
    const other = { ...queue, tile: home(r.state, "b").tiles.findIndex((t, i) => i !== queue.tile && t.building === null && CONTENT.terrain[t.terrain].buildable) };
    expect(applyOrders(r.state, [{ empireId: "b", commands: [other] }]).events[0]).toMatchObject({
      reason: "you can only raise one Keystone Gate",
    });

    const building = r.state;
    home(building, "b").progress = CONTENT.buildings.keystone!.cost - 1; // finishes with this turn's industry
    const done = resolveTurn(building, []);
    expect(done.state.victory).toEqual({ winner: "b", kind: "ascension", turn: 1 });
  });
});

describe("difficulty", () => {
  it("adds output for computer empires only", () => {
    const fair = resolveTurn(game({ difficulty: "fair" }), []).state;
    const hostile = resolveTurn(game({ difficulty: "hostile" }), []).state;
    expect(empire(hostile, "a").stockpile.research).toBe(empire(fair, "a").stockpile.research);
    const base = empire(fair, "b").stockpile.research;
    expect(empire(hostile, "b").stockpile.research).toBe(base + Math.floor((base * CONTENT.difficulty.hostile.output) / 100));
  });

  it("makes computer empires wary of humans they meet", () => {
    const s = game({ difficulty: "hostile" });
    const r = firstContact(s, empire(s, "a"), empire(s, "b"));
    s.relations.push(r);
    expect(attitude(s, "b", "a")).toBe(CONTENT.difficulty.hostile.wariness);
    expect(attitude(s, "a", "b")).toBe(0);
  });

  it("must be one that exists", () => {
    expect(() => game({ difficulty: "brutal" as never })).toThrow(/unknown difficulty/);
  });
});

describe("random events", () => {
  const rng = () => Rng.fromSeed(1);

  it("each do what they say", () => {
    for (const id of Object.keys(CONTENT.events.events)) {
      const s = game();
      const a = empire(s, "a");
      const colony = home(s, "a");
      colony.queue.push({ kind: "building", building: "forge", tile: freeTile(s, "a") });
      colony.progress = 20;
      colony.population = 5;
      relate(s, "a", "b", "neutral");
      const fleet = picket(s, "a", 2, s.galaxy.systems.find((x) => x.id !== a.homeSystemId)!.id);
      const before = cloneData(s);
      const e = strike(s, a, id, rng())!;
      expect(e, id).toMatchObject({ type: "RandomEvent", empireId: "a", event: id });
      if (e.type !== "RandomEvent") continue;
      const effect = CONTENT.events.events[id]!.effect;
      switch (effect.kind) {
        case "progress":
          expect(colony.progress).toBe(Math.max(0, 20 + effect.amount));
          break;
        case "population":
          expect(colony.population).toBe(5 + effect.amount);
          break;
        case "stockpile":
          expect(a.stockpile[effect.resource]).toBe(empire(before, "a").stockpile[effect.resource] + effect.amount);
          break;
        case "explore":
          expect(a.explored.length).toBe(empire(before, "a").explored.length + effect.amount);
          break;
        case "fleetDamage":
          expect(e.fleetId).toBe(fleet.id);
          expect(fleet.ships.every((x) => x.damage === effect.amount)).toBe(true);
          break;
        case "attitude":
          expect(attitude(s, "b", "a")).toBe(effect.amount);
          break;
      }
    }
  });

  it("strike nothing when there's nothing to strike", () => {
    const s = game();
    expect(strike(s, empire(s, "a"), "goodwill", rng())).toBeNull(); // no contacts
    expect(strike(s, empire(s, "a"), "solar_storm", rng())).toBeNull(); // nothing being built
    expect(findRelation(s, "a", "b")).toBeUndefined();
  });

  it("happen now and then, and never before their first turn", () => {
    let s = game();
    let count = 0;
    for (let i = 0; i < 120; i++) {
      const r = resolveTurn(s, []);
      const random = r.events.filter((e) => e.type === "RandomEvent");
      if (s.turn < CONTENT.events.minTurn) expect(random).toEqual([]);
      count += random.length;
      s = r.state;
    }
    // About 4% for each of two empires over ~110 turns: a handful.
    expect(count).toBeGreaterThanOrEqual(2);
    expect(count).toBeLessThanOrEqual(30);
  });
});

describe("save files", () => {
  it("load back exactly what was saved", () => {
    const s = resolveTurn(game(), []).state;
    const text = serializeGame(s, { name: "test" });
    const { state, meta } = deserializeGame<{ name: string }>(text);
    expect(state).toEqual(s);
    expect(meta).toEqual({ name: "test" });
  });

  it("still load saves from before the game was named", () => {
    const s = game();
    const file = JSON.parse(serializeGame(s, null));
    expect(file.format).toBe("lanefall-save");
    expect(deserializeGame(JSON.stringify({ ...file, format: "untitled-4x-save" })).state).toEqual(s);
    expect(() => deserializeGame(JSON.stringify({ ...file, format: "other-game" }))).toThrow(/isn't a saved game/);
  });

  it("refuse anything else, explaining why", () => {
    const s = game();
    const file = JSON.parse(serializeGame(s, null));
    expect(() => deserializeGame("{nope")).toThrow(/not valid JSON/);
    expect(() => deserializeGame(JSON.stringify({ hello: 1 }))).toThrow(/isn't a saved game/);
    expect(() => deserializeGame(JSON.stringify({ ...file, version: 1 }))).toThrow(/different version/);
    const tampered = cloneData(file);
    tampered.state.empires[0].stockpile.research = 9999;
    expect(() => deserializeGame(JSON.stringify(tampered))).toThrow(/damaged/);
  });
});
