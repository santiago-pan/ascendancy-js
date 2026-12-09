import { CONTENT } from "@game/content";
import { describe, expect, it } from "vitest";
import { attitude } from "../src/diplomacy/relations";
import { techCost } from "../src/tech/cost";
import { findFleet } from "../src/ships/fleet";
import { shortestPath } from "../src/ships/route";
import { createGame, findColony } from "../src/state";
import type { GameState } from "../src/state";
import { type TurnEvent, applyOrders, resolveTurn } from "../src/turn";
import type { Command } from "../src/commands";
import { addBattery, arm, empire, gameWith, picket, relate, troopers } from "./helpers";

const rejected = (s: GameState, empireId: string, command: Command) =>
  applyOrders(s, [{ empireId, commands: [command] }]).events.find((e) => e.type === "CommandRejected");

describe("species assignment", () => {
  it("gives every empire a different species, keeping any that were chosen", () => {
    const s = createGame({
      seed: "species",
      galaxySize: "medium",
      empires: [
        { id: "a", name: "A", species: "tilu" },
        { id: "b", name: "B" },
        { id: "c", name: "C" },
        { id: "d", name: "D" },
      ],
    });
    expect(empire(s, "a").species).toBe("tilu");
    const all = s.empires.map((e) => e.species);
    expect(new Set(all).size).toBe(4);
    for (const sp of all) expect(CONTENT.species[sp]).toBeDefined();
  });

  it("refuses a species that doesn't exist", () => {
    expect(() => createGame({ seed: "x", galaxySize: "small", empires: [{ id: "a", name: "A", species: "nope" }] })).toThrow(
      /unknown species/,
    );
  });

  it("every species has a personality and a rule-bending ability", () => {
    const abilities = new Set(Object.values(CONTENT.species).map((sp) => sp.ability));
    expect(abilities.size).toBe(Object.keys(CONTENT.species).length);
  });
});

describe("species abilities", () => {
  it("Lithari build on rough ground; others can't", () => {
    for (const [species, ok] of [["lithari", true], ["quorra", false]] as const) {
      const s = gameWith({ a: species, b: "tilu" });
      const home = findColony(s, empire(s, "a").homePlanetId)!;
      const tile = home.tiles.findIndex((t) => t.building === null && !CONTENT.terrain[t.terrain].buildable);
      expect(tile).toBeGreaterThanOrEqual(0);
      const r = rejected(s, "a", { type: "QueueBuilding", planetId: home.planetId, building: "forge", tile });
      expect(r === undefined, species).toBe(ok);
    }
  });

  it("Ostrani start with the whole cluster charted", () => {
    const s = gameWith({ a: "ostrani", b: "quorra" });
    expect(empire(s, "a").explored).toHaveLength(s.galaxy.systems.length);
    expect(empire(s, "b").explored).toHaveLength(1);
  });

  it("Vaelune settle gas giants; others can't", () => {
    for (const [species, ok] of [["vaelune", true], ["quorra", false]] as const) {
      const s = gameWith({ a: species, b: "tilu" });
      const gas = s.galaxy.planets.find((p) => p.kind === "gas")!;
      const e = empire(s, "a");
      const settler = arm(s, "a", "Ark", "hull_small", ["ion_drive", "colony_pod"], 1, gas.systemId);
      settler.orbit = gas.id;
      if (!e.explored.includes(gas.systemId)) e.explored.push(gas.systemId);
      const r = resolveTurn(s, [{ empireId: "a", commands: [{ type: "Colonize", fleetId: settler.id, planetId: gas.id }] }]);
      expect(findColony(r.state, gas.id)?.empireId === "a", species).toBe(ok);
    }
  });

  it("Krosk board a colony under fire; others call the landing off", () => {
    for (const [species, ok] of [["krosk", true], ["quorra", false]] as const) {
      const s = gameWith({ a: species, b: "tilu" });
      relate(s, "a", "b", "war");
      const b = empire(s, "b");
      s.fleets = s.fleets.filter((f) => f.empireId !== "b");
      addBattery(s, b.homePlanetId);
      // Armour-heavy landers so some survive the guns.
      const landers = arm(s, "a", "Boarder", "hull_medium", ["ion_drive", "troop_bay", "troop_bay", "troop_bay", "armor_plate", "armor_plate"], 4, b.homeSystemId);
      const r = resolveTurn(s, [{ empireId: "a", commands: [{ type: "Invade", fleetId: landers.id, planetId: b.homePlanetId }] }]);
      expect(r.events.some((e) => e.type === "Invasion" && e.empireId === "a"), species).toBe(ok);
    }
  });

  it("Sefirae slip past blockades", () => {
    for (const [species, blocked] of [["sefirae", false], ["quorra", true]] as const) {
      const s = gameWith({ a: species, b: "tilu" });
      relate(s, "a", "b", "war");
      const scout = s.fleets.find((f) => f.empireId === "a")!;
      const target = s.galaxy.systems
        .map((x) => x.id)
        .find((id) => (shortestPath(s.galaxy, scout.systemId, id) ?? []).length >= 3)!;
      const block = shortestPath(s.galaxy, scout.systemId, target)![1]!;
      picket(s, "b", 1, block);
      let state = applyOrders(s, [{ empireId: "a", commands: [{ type: "MoveFleet", fleetId: scout.id, to: target }] }]).state;
      const events: TurnEvent[] = [];
      for (let i = 0; i < 10 && findFleet(state, scout.id); i++) {
        const r = resolveTurn(state, []);
        events.push(...r.events);
        state = r.state;
      }
      expect(events.some((e) => e.type === "FleetBlockaded"), species).toBe(blocked);
    }
  });

  it("Tilu make peace with everyone they meet", () => {
    const s = gameWith({ a: "tilu", b: "krosk" });
    s.fleets.find((f) => f.empireId === "b")!.systemId = empire(s, "a").homeSystemId;
    const r = resolveTurn(s, []);
    expect(r.events).toContainEqual({ type: "Contact", empireId: "b", other: "a", stance: "peace" });
    const rel = r.state.relations[0]!;
    expect(rel.stance).toBe("peace");
    // The other side warms to the envoys; the Tilu themselves start out level.
    expect(attitude(r.state, "b", "a")).toBeGreaterThanOrEqual(CONTENT.diplomacy.attitude.envoys);
    expect(attitude(r.state, "a", "b")).toBeLessThan(CONTENT.diplomacy.attitude.envoys);
  });

  it("Myrrhid ships heal fully anywhere", () => {
    for (const [species, healed] of [["myrrhid", true], ["quorra", false]] as const) {
      const s = gameWith({ a: species, b: "tilu" });
      const away = s.galaxy.systems.find((x) => x.id !== empire(s, "a").homeSystemId && x.id !== empire(s, "b").homeSystemId)!.id;
      const f = arm(s, "a", "Brick", "hull_small", ["armor_plate", "armor_plate", "pulse_laser"], 1, away);
      f.ships[0]!.damage = 7;
      const after = findFleet(resolveTurn(s, []).state, f.id)!.ships[0]!.damage;
      expect(after === 0, species).toBe(healed);
    }
  });

  it("Quorra research half price what an empire they've met already knows", () => {
    const s = gameWith({ a: "quorra", b: "tilu" });
    const tech = Object.keys(CONTENT.techs).find((id) => !empire(s, "a").research.known.includes(id))!;
    const full = CONTENT.techs[tech]!.cost;
    expect(techCost(s, empire(s, "a"), tech)).toBe(full);
    empire(s, "b").research.known.push(tech);
    expect(techCost(s, empire(s, "a"), tech)).toBe(full); // not met yet
    relate(s, "a", "b", "war");
    expect(techCost(s, empire(s, "a"), tech)).toBe(Math.ceil(full / 2));
    expect(techCost(s, empire(s, "b"), tech)).toBe(full);
  });
});
