import { CONTENT } from "@game/content";
import {
  type CommandBatch,
  type GameState,
  type TurnEvent,
  addRelation,
  checksum,
  cloneData,
  createGame,
  hopDistances,
  laneAdjacency,
  resolveTurn,
  spawnFleet,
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
  for (let t = 0; t < turns && !state.victory; t++) {
    const batches: CommandBatch[] = state.empires
      .filter((e) => !e.eliminated && !idle.includes(e.id))
      .map((e) => ({ empireId: e.id, commands: planTurn(state, e.id) }));
    const result = resolveTurn(state, batches);
    events.push(...result.events);
    state = result.state;
  }
  return { state, events };
}

// One long AI-only game, shared by the tests that only look at how it went. Games are slow to start now: no ships, then yards, then lane drives.
const long = play(newGame("ai-tests"), 250);

/** A lane-capable warship design for e1, which the starting designs aren't. */
/** Give an empire (e1 unless told) a lane-capable gunship design. */
function gunship(s: GameState, empireId = "e1") {
  const empire = s.empires.find((e) => e.id === empireId)!;
  const design = { id: s.nextId++, name: "Gunship", hull: "hull_small", parts: ["ion_drive", "pulse_laser", "pulse_laser"] };
  empire.designs.push(design);
  return design;
}
const count = (type: TurnEvent["type"], empireId?: string) =>
  long.events.filter((e) => e.type === type && (empireId === undefined || e.empireId === empireId)).length;

describe("personalities", () => {
  it("come from each empire's species", () => {
    const state = newGame("ai-tests");
    for (const e of state.empires) {
      expect(personalityFor(state, e.id)).toBe(CONTENT.species[e.species]!.personality);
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

describe("diplomacy", () => {
  /** Two empires that know each other, standing as given, each with the other's home explored. */
  function pair(stance: "neutral" | "peace" | "war", feel: [number, number]) {
    const s = newGame("ai-diplomacy-6", 2, "small") // homes four jumps apart;
    const [e1, e2] = s.empires as [GameState["empires"][0], GameState["empires"][0]];
    addRelation(s, { a: "e1", b: "e2", met: 1, since: 1, stance, trade: false, research: false, attitude: feel });
    e1.explored.push(e2.homeSystemId);
    e2.explored.push(e1.homeSystemId);
    return { s, e1, e2 };
  }
  const types = (commands: { type: string }[]) => commands.map((c) => c.type);

  it("takes up offers from empires it likes, and ignores them from ones it doesn't", () => {
    for (const [feel, accepts] of [[40, true], [-40, false]] as const) {
      const { s } = pair("peace", [feel, 0]);
      s.proposals.push({ from: "e2", to: "e1", treaty: "trade", turn: s.turn - 1 });
      expect(planTurn(s, "e1", "builder").some((c) => c.type === "AcceptProposal"), String(feel)).toBe(accepts);
    }
  });

  it("offers peace to someone it doesn't mind, when it has the influence", () => {
    const { s, e1 } = pair("neutral", [20, 0]);
    e1.stockpile.influence = 0;
    expect(types(planTurn(s, "e1", "scholar"))).not.toContain("ProposeTreaty");
    e1.stockpile.influence = 100;
    expect(planTurn(s, "e1", "scholar")).toContainEqual({ type: "ProposeTreaty", to: "e2", treaty: "peace" });
  });

  it("goes to war with a neighbour it dislikes when its fleet is strong enough, and not otherwise", () => {
    const { s, e1, e2 } = pair("neutral", [-15, 0]);
    const adj = laneAdjacency(s.galaxy);
    expect(hopDistances(adj, e1.homeSystemId)[e2.homeSystemId]).toBeLessThanOrEqual(CONTENT.ai.diplomacy.warReach);
    s.fleets = s.fleets.filter((f) => f.empireId !== "e1");
    expect(types(planTurn(s, "e1", "warlord"))).not.toContain("DeclareWar"); // no warships
    const picket = gunship(s);
    spawnFleet(s, e1, e1.homeSystemId, Array.from({ length: 8 }, () => picket.id));
    expect(planTurn(s, "e1", "warlord")).toContainEqual({ type: "DeclareWar", on: "e2" });
    // A trusting scholar feels better about the same neighbour and stays at peace.
    expect(types(planTurn(s, "e1", "scholar"))).not.toContain("DeclareWar");
  });

  it("keeps a fresh peace, and doesn't send its army against empires it isn't at war with", () => {
    const { s, e1 } = pair("peace", [-80, 0]);
    findRelationOf(s).since = s.turn;
    const picket = gunship(s);
    spawnFleet(s, e1, e1.homeSystemId, Array.from({ length: 8 }, () => picket.id));
    const commands = planTurn(s, "e1", "warlord");
    expect(types(commands)).not.toContain("DeclareWar");
    expect(types(commands)).not.toContain("Invade");
  });

  it("goes to war with anyone raising a keystone gate, peace or no peace", () => {
    const { s, e2 } = pair("peace", [60, 60]);
    const home = s.colonies.find((c) => c.planetId === e2.homePlanetId)!;
    home.queue.push({ kind: "building", building: "keystone", tile: home.tiles.findIndex((t) => t.building === null) });
    expect(planTurn(s, "e1", "scholar")).toContainEqual({ type: "DeclareWar", on: "e2" });
  });

  it("neither offers nor accepts peace with an empire raising a keystone gate, even losing", () => {
    const { s, e2 } = pair("war", [60, 60]);
    const home = s.colonies.find((c) => c.planetId === e2.homePlanetId)!;
    // Stronger than us, so peace would otherwise look wise.
    const picket = gunship(s, "e2");
    spawnFleet(s, e2, e2.homeSystemId, Array.from({ length: 8 }, () => picket.id));
    s.empires[0]!.stockpile.influence = 100;
    s.proposals.push({ from: "e2", to: "e1", treaty: "peace", turn: s.turn - 1 });
    const peace = (c: { type: string; treaty?: string }) => c.treaty === "peace";
    expect(planTurn(s, "e1", "scholar").some(peace)).toBe(true); // accepts or offers: no gate yet
    home.queue.push({ kind: "building", building: "keystone", tile: home.tiles.findIndex((t) => t.building === null) });
    expect(planTurn(s, "e1", "scholar").some(peace)).toBe(false);
  });

  it("happens in an AI-only game: contact, treaties and wars", () => {
    expect(count("Contact")).toBeGreaterThan(0);
    expect(count("TreatySigned")).toBeGreaterThan(0);
    expect(count("WarDeclared")).toBeGreaterThan(0);
  });
});

const findRelationOf = (s: GameState) => s.relations[0]!;

describe("the keystone gate", () => {
  it("is raised, at the colony with the most industry, as soon as it can be", () => {
    const state = play(newGame("ai-keystone"), 30).state;
    state.empires[0]!.research.known.push("s_keystone");
    const { commands, notes } = explainTurn(state, "e1");
    expect(commands).toContainEqual(expect.objectContaining({ type: "QueueBuilding", building: "keystone" }));
    expect(notes.gate).toBeDefined();
    // And only once.
    const after = play(state, 1).state;
    expect(planTurn(after, "e1").some((c) => c.type === "QueueBuilding" && c.building === "keystone")).toBe(false);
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

  it("is won by someone", () => {
    expect(long.state.victory).not.toBeNull();
    expect(count("GameWon")).toBe(long.state.empires.length);
  });

  it("fights, and takes colonies by invasion", () => {
    expect(count("Battle")).toBeGreaterThan(20);
    const invasions = long.events.filter((e) => e.type === "Invasion" && e.empireId === e.attacker);
    expect(invasions.length).toBeGreaterThan(0);
    expect(invasions.some((e) => e.type === "Invasion" && e.success)).toBe(true);
  });

  it("finishes off an opponent that does nothing", () => {
    const { state } = play(newGame("idle-1", 2, "small"), 250, ["e2"]);
    expect(state.empires.find((e) => e.id === "e2")!.eliminated).toBe(true);
  });

  it("plays out the same every time (golden checksum)", () => {
    expect(checksum(long.state)).toMatchInlineSnapshot(`"45b873a5"`);
  });
});
