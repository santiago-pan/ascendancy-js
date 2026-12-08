import { CONTENT } from "@game/content";
import {
  type CommandBatch,
  type GameState,
  type TurnEvent,
  checksum,
  cloneData,
  createGame,
  resolveTurn,
  visibleSystems,
} from "@game/sim";
import { describe, expect, it } from "vitest";
import { explainTurn, personalityFor, planTurn } from "../src/index";

function newGame(seed: string, empires = 4, galaxySize: "small" | "medium" = "medium"): GameState {
  return createGame({
    seed,
    galaxySize,
    empires: Array.from({ length: empires }, (_, i) => ({ id: `e${i + 1}`, name: `Empire ${i + 1}` })),
  });
}

/** Every empire played by the AI, for some turns. */
function play(state: GameState, turns: number, idle: string[] = []) {
  const events: TurnEvent[] = [];
  for (let t = 0; t < turns; t++) {
    const batches: CommandBatch[] = state.empires
      .filter((e) => !e.eliminated && !idle.includes(e.id))
      .map((e) => ({ empireId: e.id, commands: planTurn(state, e.id) }));
    const result = resolveTurn(state, batches);
    events.push(...result.events);
    state = result.state;
  }
  return { state, events };
}

// One long AI-only game, shared by the tests that only look at how it went.
const long = play(newGame("ai-tests"), 150);
const count = (type: TurnEvent["type"], empireId?: string) =>
  long.events.filter((e) => e.type === type && (empireId === undefined || e.empireId === empireId)).length;

describe("personalities", () => {
  it("are assigned from the seed and empire id, and always exist", () => {
    for (const id of ["e1", "e2", "e3", "e4"]) {
      const p = personalityFor("ai-tests", id);
      expect(CONTENT.ai.personalities[p]).toBeDefined();
      expect(personalityFor("ai-tests", id)).toBe(p);
    }
  });

  it("can be overridden, and every one of them plays", () => {
    const state = play(newGame("ai-personas"), 20).state;
    for (const p of Object.keys(CONTENT.ai.personalities)) {
      expect(explainTurn(state, "e1", p).notes.personality).toBe(p);
    }
    expect(() => planTurn(state, "e1", "pacifist")).toThrow(/unknown AI personality/);
  });
});

describe("planTurn", () => {
  it("gives only orders the rules accept", () => {
    expect(long.events.filter((e) => e.type === "CommandRejected")).toEqual([]);
  });

  it("is deterministic and leaves the state it reads alone", () => {
    const state = play(newGame("ai-determinism"), 40).state;
    const before = checksum(state);
    const a = planTurn(state, "e2");
    const b = planTurn(cloneData(state), "e2");
    expect(a.length).toBeGreaterThan(0);
    expect(b).toEqual(a);
    expect(checksum(state)).toBe(before);
  });

  it("doesn't see through the fog of war", () => {
    const state = play(newGame("ai-fog"), 40).state;
    const me = state.empires.find((e) => e.id === "e1")!;
    const seen = visibleSystems(state, "e1");
    const before = planTurn(state, "e1");

    // Change things the empire can't know about: colonies in systems it hasn't explored, fleets it can't see.
    const changed = cloneData(state);
    let touched = 0;
    for (const c of changed.colonies) {
      const systemId = changed.galaxy.planets[c.planetId]!.systemId;
      if (c.empireId === "e1" || me.explored.includes(systemId)) continue;
      c.population += 5;
      const empty = c.tiles.find((t) => t.building === null && t.terrain !== "rough");
      if (empty) empty.building = "battery";
      touched++;
    }
    for (const f of changed.fleets) if (f.empireId !== "e1" && !seen.has(f.systemId)) f.ships = [...f.ships, ...f.ships];
    expect(touched).toBeGreaterThan(0);
    expect(planTurn(changed, "e1")).toEqual(before);
  });

  it("returns nothing for an eliminated or unknown empire", () => {
    const state = newGame("ai-gone");
    state.empires[1]!.eliminated = true;
    expect(planTurn(state, "e2")).toEqual([]);
    expect(planTurn(state, "nobody")).toEqual([]);
  });

  it("waits a turn before building a design it has just drawn up", () => {
    // Ids of new designs are only final once every empire's orders apply, so a ship can't be queued with one yet.
    const state = play(newGame("ai-designs"), 60).state;
    const commands = planTurn(state, "e1");
    const newIds = new Set<number>();
    let next = state.nextId;
    for (const c of commands) if (c.type === "DesignShip") newIds.add(next++);
    for (const c of commands) if (c.type === "QueueShip") expect(newIds.has(c.design)).toBe(false);
  });
});

describe("an AI-only game", () => {
  it("expands, researches and builds ships", () => {
    for (const e of long.state.empires) {
      if (e.eliminated) continue;
      expect(long.state.colonies.filter((c) => c.empireId === e.id).length).toBeGreaterThanOrEqual(4);
      expect(e.research.known.length).toBeGreaterThanOrEqual(10);
      expect(e.explored.length).toBeGreaterThan(10);
      expect(count("ShipBuilt", e.id)).toBeGreaterThan(5);
      expect(e.designs.length).toBeGreaterThan(CONTENT.ships.startingDesigns.length);
    }
  });

  it("fights, and takes colonies by invasion", () => {
    expect(count("Battle")).toBeGreaterThan(20);
    const invasions = long.events.filter((e) => e.type === "Invasion" && e.empireId === e.attacker);
    expect(invasions.length).toBeGreaterThan(0);
    expect(invasions.some((e) => e.type === "Invasion" && e.success)).toBe(true);
  });

  it("finishes off an opponent that does nothing", () => {
    const { state } = play(newGame("idle-1", 2, "small"), 120, ["e2"]);
    expect(state.empires.find((e) => e.id === "e2")!.eliminated).toBe(true);
  });

  it("plays out the same every time (golden checksum)", () => {
    expect(checksum(long.state)).toMatchInlineSnapshot(`"cbc0b8c0"`);
  });
});
