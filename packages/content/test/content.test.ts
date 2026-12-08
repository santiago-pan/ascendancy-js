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
