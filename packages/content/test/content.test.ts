import { describe, expect, it } from "vitest";
import { CONTENT, loadContent } from "../src/index";

const clone = () => JSON.parse(JSON.stringify(CONTENT));

describe("content", () => {
  it("loads and passes every check", () => {
    expect(Object.keys(CONTENT.buildings).length).toBeGreaterThan(0);
  });

  it("rejects a shape error", () => {
    const bad = clone();
    bad.buildings.forge.cost = -5;
    expect(() => loadContent(bad)).toThrow(/Invalid content/);
  });

  it("rejects an unknown building reference", () => {
    const bad = clone();
    bad.buildings.forge.adjacency.push({ neighbor: "nope", bonus: { industry: 1 } });
    expect(() => loadContent(bad)).toThrow(/unknown building "nope"/);
  });

  it("rejects a homeworld that needs more workers than it has people", () => {
    const bad = clone();
    bad.colony.startingPopulation = 1;
    expect(() => loadContent(bad)).toThrow(/workers/);
  });

  it("rejects a buildable core", () => {
    const bad = clone();
    bad.buildings.core.buildable = true;
    expect(() => loadContent(bad)).toThrow(/must not be buildable/);
  });

  it("gives every non-gas planet kind a surface", () => {
    for (const kinds of Object.values(CONTENT.galaxy.planetKindsByZone)) {
      for (const [kind] of kinds) {
        if (kind !== "gas") expect(CONTENT.surfaces.terrainByKind[kind], kind).toBeDefined();
      }
    }
  });
});

describe("tech web", () => {
  it("has techs in every branch and tier 1 entry points", () => {
    const techs = Object.values(CONTENT.techs);
    for (const branch of ["biology", "engineering", "physics", "society"]) {
      expect(techs.some((t) => t.branch === branch && t.tier === 1 && t.prereqs.length === 0), branch).toBe(true);
    }
  });

  it("rejects an unknown prereq", () => {
    const bad = clone();
    bad.techs.p_field.prereqs = ["nope"];
    expect(() => loadContent(bad)).toThrow(/unknown prereq "nope"/);
  });

  it("rejects a prereq from the same or a later tier", () => {
    const bad = clone();
    bad.techs.b_soil.prereqs = ["b_vat"];
    expect(() => loadContent(bad)).toThrow(/not in an earlier tier/);
  });

  it("rejects something unlocked by two techs", () => {
    const bad = clone();
    bad.techs.b_soil.unlocks.buildings = ["bio_vat"];
    expect(() => loadContent(bad)).toThrow(/already unlocked/);
  });

  it("rejects unlocking an unknown part or a tech that does nothing", () => {
    const bad = clone();
    bad.techs.p_sensors.unlocks.parts = ["warp_cannon"];
    expect(() => loadContent(bad)).toThrow(/unknown part "warp_cannon"/);
    const empty = clone();
    empty.techs.p_sensors.unlocks.parts = [];
    expect(() => loadContent(empty)).toThrow(/does nothing/);
  });

  it("rejects making already-buildable terrain buildable", () => {
    const bad = clone();
    bad.techs.e_shaping.effects = [{ type: "terrainBuildable", terrain: "plain" }];
    expect(() => loadContent(bad)).toThrow(/already buildable/);
  });
});

describe("ships", () => {
  it("gives every part category stats and has hulls with slots", () => {
    const hulls = Object.values(CONTENT.parts).filter((p) => p.category === "hull");
    expect(hulls.length).toBeGreaterThan(0);
    for (const h of hulls) expect(h.category === "hull" && h.slots > 0).toBe(true);
  });

  it("rejects a part without its stats", () => {
    const c = clone();
    delete c.parts.ion_drive.thrust;
    expect(() => loadContent(c)).toThrow(/thrust/);
  });

  it("rejects starting designs that don't fit or need research", () => {
    const c = clone();
    c.ships.startingDesigns[0].parts = ["ion_drive", "ion_drive", "ion_drive", "ion_drive"];
    expect(() => loadContent(c)).toThrow(/4 parts on a 3-slot hull/);
    const d = clone();
    d.ships.startingDesigns[0].parts = ["fusion_drive"];
    expect(() => loadContent(d)).toThrow(/needs a tech/);
    const e = clone();
    e.ships.startingShips = [99];
    expect(() => loadContent(e)).toThrow(/no starting design 99/);
  });

  it("rejects an unknown shipyard building", () => {
    const c = clone();
    c.ships.shipyardBuilding = "dock";
    expect(() => loadContent(c)).toThrow(/shipyardBuilding/);
  });
});

describe("combat", () => {
  it("gives the colony core structure and troops but no guns, so scouts can pass peaceful colonies", () => {
    const d = CONTENT.buildings[CONTENT.colony.coreBuilding]!.defense!;
    expect(d.attack).toBe(0);
    expect(d.structure).toBeGreaterThan(0);
    expect(d.troops).toBeGreaterThan(0);
  });

  it("unlocks every defence building with armament through research", () => {
    const unlocked = new Set(Object.values(CONTENT.techs).flatMap((t) => t.unlocks.buildings));
    for (const [id, b] of Object.entries(CONTENT.buildings)) {
      if (b.defense && b.buildable) expect(unlocked.has(id)).toBe(true);
    }
  });

  it("rejects a negative defence value", () => {
    const c = clone();
    c.buildings.battery.defense.attack = -1;
    expect(() => loadContent(c)).toThrow(/Invalid content/);
  });
});

describe("ai", () => {
  it("has personalities and only prioritises real techs", () => {
    expect(Object.keys(CONTENT.ai.personalities).length).toBeGreaterThan(0);
    const c = clone();
    c.ai.techPriorities.warp_gate = 1;
    expect(() => loadContent(c)).toThrow(/unknown tech "warp_gate"/);
  });

  it("rejects an aggression below 1", () => {
    const c = clone();
    c.ai.personalities.builder.aggression = 0.5;
    expect(() => loadContent(c)).toThrow(/Invalid content/);
  });
});

describe("species", () => {
  it("has 7 to 10 species, each bending a different rule", () => {
    const all = Object.values(CONTENT.species);
    expect(all.length).toBeGreaterThanOrEqual(7);
    expect(all.length).toBeLessThanOrEqual(10);
    expect(new Set(all.map((s) => s.ability)).size).toBe(all.length);
  });

  it("rejects an unknown personality or ability", () => {
    const c = clone();
    c.species.lithari.personality = "hermit";
    expect(() => loadContent(c)).toThrow(/unknown AI personality "hermit"/);
    const d = clone();
    d.species.lithari.ability = "teleport";
    expect(() => loadContent(d)).toThrow(/Invalid content/);
  });

  it("only restricts kinds that have a surface", () => {
    const c = clone();
    c.surfaces.restrictedKinds = ["gas", "lava"];
    expect(() => loadContent(c)).toThrow(/Invalid content/);
    const d = clone();
    delete d.surfaces.terrainByKind.gas;
    expect(() => loadContent(d)).toThrow(/"gas" has no surface/);
  });
});

describe("victory, difficulty and events", () => {
  it("has a victory building that a tech unlocks", () => {
    const gates = Object.entries(CONTENT.buildings).filter(([, b]) => b.victory);
    expect(gates.length).toBeGreaterThan(0);
    const c = clone();
    c.techs.s_keystone.unlocks.buildings = [];
    expect(() => loadContent(c)).toThrow(/no tech unlocks this victory building/);
  });

  it("has three difficulties, the fairest giving no bonus", () => {
    expect(Object.keys(CONTENT.difficulty)).toEqual(["fair", "advantaged", "hostile"]);
    expect(CONTENT.difficulty.fair).toMatchObject({ output: 0, wariness: 0 });
  });

  it("has events with known effects, whose text only uses known placeholders", () => {
    for (const [id, e] of Object.entries(CONTENT.events.events)) {
      for (const m of e.text.matchAll(/\{(\w+)\}/g)) expect(["planet", "system", "fleet", "amount"], id).toContain(m[1]);
    }
    const c = clone();
    c.events.events.solar_storm.effect.kind = "supernova";
    expect(() => loadContent(c)).toThrow(/Invalid content/);
  });
});
