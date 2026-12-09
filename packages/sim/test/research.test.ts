import { CONTENT } from "@game/content";
import { describe, expect, it } from "vitest";
import { colonyYield, placementGain } from "../src/colony/yield";
import type { Command } from "../src/commands";
import { checksum } from "../src/hash";
import { type GameState, createGame, empireModifiers, findColony } from "../src/state";
import { NO_MODIFIERS, isTerrainBuildable, modifiersFor } from "../src/tech/modifiers";
import {
  buildingAvailable,
  canResearchNow,
  partAvailable,
  queuedDependents,
  researchPath,
  tech,
} from "../src/tech/research";
import { applyOrders, resolveTurn } from "../src/turn";

function solo(): GameState {
  return createGame({ seed: "research-tests", galaxySize: "small", empires: [{ id: "a", name: "A", species: "quorra" }] });
}

const order = (state: GameState, ...commands: Command[]) => applyOrders(state, [{ empireId: "a", commands }]);
const empire = (s: GameState) => s.empires[0]!;

describe("tech helpers", () => {
  it("lists a tech's unresearched prerequisites first, in dependency order", () => {
    const path = researchPath("e_nano", []);
    expect(path.at(-1)).toBe("e_nano");
    expect(new Set(path)).toEqual(new Set(["e_modular", "e_drill", "p_field", "p_compute", "e_nano"]));
    for (const [i, t] of path.entries()) {
      for (const p of tech(t).prereqs) expect(path.indexOf(p)).toBeLessThan(i);
    }
    expect(researchPath("e_nano", ["e_modular", "e_drill"])).toEqual(["p_field", "p_compute", "e_nano"]);
  });

  it("finds queued techs that depend on another, transitively", () => {
    expect(queuedDependents("p_field", ["p_field", "p_compute", "e_modular", "e_drill", "e_nano"])).toEqual([
      "p_compute",
      "e_nano",
    ]);
  });

  it("knows which buildings and parts are locked", () => {
    expect(buildingAvailable("forge", [])).toBe(true);
    expect(buildingAvailable("bio_vat", [])).toBe(false);
    expect(buildingAvailable("bio_vat", ["b_soil", "b_vat"])).toBe(true);
    expect(buildingAvailable("core", [])).toBe(false);
    expect(partAvailable("hull_small", [])).toBe(true);
    expect(partAvailable("hull_medium", [])).toBe(false);
    expect(partAvailable("hull_medium", ["e_yards", "e_frames"])).toBe(true);
    expect(canResearchNow("b_vat", [])).toBe(false);
    expect(canResearchNow("b_vat", ["b_soil"])).toBe(true);
  });
});

describe("modifiers", () => {
  it("are empty with no techs, and add up across techs", () => {
    expect(modifiersFor([])).toBe(NO_MODIFIERS);
    const m = modifiersFor(["b_soil", "b_genesis"]);
    expect(m.output.get("grow_dome")?.food).toBe(3);
    expect(modifiersFor(["b_genesis", "b_soil"])).toBe(m); // cached regardless of order
    expect(modifiersFor(["b_compact", "s_logistics"]).housing).toEqual(
      new Map([
        ["dwelling", 1],
        ["core", 2],
      ]),
    );
  });

  it("change colony output and housing", () => {
    const s = solo();
    const colony = findColony(s, empire(s).homePlanetId)!;
    const plain = colonyYield(colony);
    const better = colonyYield(colony, modifiersFor(["b_soil", "s_logistics"]));
    expect(better.total.food).toBe(plain.total.food + 1); // one staffed Grow Dome on the homeworld
    expect(better.housing).toBe(plain.housing + 2);
  });

  it("make rough ground buildable", () => {
    expect(isTerrainBuildable("rough", NO_MODIFIERS)).toBe(false);
    expect(isTerrainBuildable("rough", modifiersFor(["e_modular", "e_shaping"]))).toBe(true);
  });

  it("feed into placement previews", () => {
    const s = solo();
    const colony = findColony(s, empire(s).homePlanetId)!;
    const free = colony.tiles.findIndex((t) => t.building === null && t.terrain === "plain");
    const base = placementGain(colony, free, "spire").research;
    expect(placementGain(colony, free, "spire", modifiersFor(["p_field"])).research).toBeGreaterThan(base);
  });
});

describe("research commands", () => {
  it("queue a tech behind its missing prerequisites", () => {
    const s = order(solo(), { type: "QueueResearch", tech: "b_vat", position: "back" }).state;
    expect(empire(s).research.queue).toEqual(["b_soil", "b_vat"]);
  });

  it("move a tech and its prerequisites to the front", () => {
    const s = order(
      solo(),
      { type: "QueueResearch", tech: "p_field", position: "back" },
      { type: "QueueResearch", tech: "e_modular", position: "back" },
      { type: "QueueResearch", tech: "e_drill", position: "front" },
    ).state;
    expect(empire(s).research.queue).toEqual(["e_modular", "e_drill", "p_field"]);
  });

  it("dequeue a tech together with what depends on it", () => {
    const s = order(
      solo(),
      { type: "QueueResearch", tech: "e_nano", position: "back" },
      { type: "QueueResearch", tech: "b_soil", position: "back" },
      { type: "DequeueResearch", tech: "p_field" },
    ).state;
    expect(empire(s).research.queue).toEqual(["e_modular", "e_drill", "b_soil"]);
  });

  it("reject unknown, known, duplicate and unqueued techs", () => {
    let s = solo();
    empire(s).research.known.push("b_soil");
    s = order(s, { type: "QueueResearch", tech: "p_field", position: "back" }).state;
    const rejected = order(
      s,
      { type: "QueueResearch", tech: "nope", position: "back" },
      { type: "QueueResearch", tech: "b_soil", position: "back" },
      { type: "QueueResearch", tech: "p_field", position: "back" },
      { type: "DequeueResearch", tech: "e_yards" },
    ).events.filter((e) => e.type === "CommandRejected");
    expect(rejected).toHaveLength(4);
  });

  it("refuse locked buildings until their tech is known", () => {
    const s = solo();
    const planetId = empire(s).homePlanetId;
    const tile = findColony(s, planetId)!.tiles.findIndex((t) => t.building === null && t.terrain !== "rough");
    const q: Command = { type: "QueueBuilding", planetId, building: "bio_vat", tile };
    const before = order(s, q).events.find((e) => e.type === "CommandRejected");
    expect(before).toMatchObject({ reason: expect.stringContaining("Gene-Tailored Crops") });
    empire(s).research.known.push("b_soil", "b_vat");
    expect(order(s, q).events).toHaveLength(0);
  });

  it("allow building on rough ground only with the right tech", () => {
    const s = solo();
    const planetId = empire(s).homePlanetId;
    const rough = findColony(s, planetId)!.tiles.findIndex((t) => t.terrain === "rough" && t.building === null);
    expect(rough).toBeGreaterThanOrEqual(0);
    const q: Command = { type: "QueueBuilding", planetId, building: "forge", tile: rough };
    expect(order(s, q).events).toHaveLength(1);
    empire(s).research.known.push("e_modular", "e_shaping");
    expect(order(s, q).events).toHaveLength(0);
  });
});

describe("research phase", () => {
  it("banks points with an empty queue and spends them when a tech is queued", () => {
    let s = solo();
    while (empire(s).stockpile.research < CONTENT.techs.p_field!.cost) s = resolveTurn(s, []).state;
    const banked = empire(s).stockpile.research;
    expect(banked).toBeGreaterThanOrEqual(CONTENT.techs.p_field!.cost);

    const r = resolveTurn(s, [{ empireId: "a", commands: [{ type: "QueueResearch", tech: "p_field", position: "back" }] }]);
    expect(empire(r.state).research.known).toEqual(["p_field"]);
    expect(empire(r.state).research.queue).toEqual([]);
    expect(r.events).toContainEqual({ type: "TechResearched", empireId: "a", tech: "p_field" });
    // The turn's own research was added before spending.
    const income = colonyYield(findColony(s, empire(s).homePlanetId)!).total.research;
    expect(empire(r.state).stockpile.research).toBe(banked + income - CONTENT.techs.p_field!.cost);
  });

  it("learns several techs in one turn if the bank covers them, in queue order", () => {
    const s = solo();
    empire(s).stockpile.research = 1000;
    const r = resolveTurn(s, [{ empireId: "a", commands: [{ type: "QueueResearch", tech: "b_vat", position: "back" }] }]);
    expect(empire(r.state).research.known).toEqual(["b_soil", "b_vat"]);
  });

  it("applies new techs from the next turn's production", () => {
    const s = solo();
    empire(s).stockpile.research = 1000;
    const learned = resolveTurn(s, [
      { empireId: "a", commands: [{ type: "QueueResearch", tech: "b_soil", position: "back" }] },
    ]).state;
    const planetId = empire(s).homePlanetId;
    const mods = empireModifiers(empire(learned));
    expect(colonyYield(findColony(learned, planetId)!, mods).total.food).toBe(
      colonyYield(findColony(learned, planetId)!).total.food + 1,
    );
  });
});

describe("a scripted 80-turn game with research", () => {
  function play(turns: number): GameState {
    let s = solo();
    const planetId = empire(s).homePlanetId;
    const plan = ["p_field", "b_soil", "e_modular", "b_vat", "e_shaping", "p_compute"];
    const builds = ["grow_dome", "spire", "forge", "dwelling", "bio_vat", "data_vault", "spire"];
    let nextBuild = 0;
    for (let i = 0; i < turns; i++) {
      const commands: Command[] = [];
      if (i === 0) for (const t of plan) commands.push({ type: "QueueResearch", tech: t, position: "back" });
      const colony = findColony(s, planetId)!;
      if (colony.queue.length === 0) {
        const want = builds[nextBuild % builds.length]!;
        if (buildingAvailable(want, empire(s).research.known)) {
          const mods = empireModifiers(empire(s));
          const tile = colony.tiles.findIndex((t) => t.building === null && isTerrainBuildable(t.terrain, mods));
          if (tile >= 0) commands.push({ type: "QueueBuilding", planetId, building: want, tile });
        }
        nextBuild++;
      }
      s = resolveTurn(s, [{ empireId: "a", commands }]).state;
    }
    return s;
  }

  it("researches its plan and builds what it unlocks", () => {
    const s = play(80);
    expect(empire(s).research.known).toEqual(["p_field", "b_soil", "e_modular", "b_vat", "e_shaping", "p_compute"]);
    const built = findColony(s, empire(s).homePlanetId)!.tiles.map((t) => t.building);
    expect(built).toContain("bio_vat");
  });

  it("is pinned to a golden checksum (update only when rules change on purpose)", () => {
    expect(checksum(play(80))).toMatchInlineSnapshot(`"f6db9212"`);
  });
});

describe("research ETAs", () => {
  it("count the bank and the per-turn income", async () => {
    const { empireIncome, researchEtas } = await import("../src/economy");
    const s = solo();
    const income = empireIncome(s, "a").research;
    expect(income).toBeGreaterThan(0);
    const queued = order(s, { type: "QueueResearch", tech: "b_vat", position: "back" }).state;
    const etas = researchEtas(queued, "a");
    const soil = CONTENT.techs.b_soil!.cost;
    expect(etas).toEqual([Math.ceil(soil / income), Math.ceil((soil + CONTENT.techs.b_vat!.cost) / income)]);
    empire(queued).stockpile.research = 10_000;
    expect(researchEtas(queued, "a")).toEqual([1, 1]);
  });

  it("estimate a tech researched next, prerequisites included", async () => {
    const { empireIncome, researchNextEta } = await import("../src/economy");
    const s = solo();
    const income = empireIncome(s, "a").research;
    const cost = (id: string) => CONTENT.techs[id]!.cost;
    expect(researchNextEta(s, "a", "b_soil")).toBe(Math.ceil(cost("b_soil") / income));
    // Gene-Tailored Crops needs Soil Synthesis first.
    expect(researchNextEta(s, "a", "b_vat")).toBe(Math.ceil((cost("b_soil") + cost("b_vat")) / income));
    empire(s).research.known.push("b_soil");
    expect(researchNextEta(s, "a", "b_soil")).toBe(0);
    expect(researchNextEta(s, "a", "b_vat")).toBe(Math.ceil(cost("b_vat") / income));
    empire(s).stockpile.research = 10_000;
    expect(researchNextEta(s, "a", "e_nano")).toBe(1);
  });

  it("schedule each step of the path", async () => {
    const { empireIncome, researchNextPlan } = await import("../src/economy");
    const s = solo();
    const income = empireIncome(s, "a").research;
    const plan = researchNextPlan(s, "a", "b_symbiosis");
    expect(plan.map((p) => p.tech)).toEqual(["b_soil", "b_vat", "b_symbiosis"]);
    let total = 0;
    for (const step of plan) {
      total += CONTENT.techs[step.tech]!.cost;
      expect(step.turns).toBe(Math.ceil(total / income));
    }
  });
});
