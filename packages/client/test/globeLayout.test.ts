import { describe, expect, it } from "vitest";
import { SQ3, capAngle, projector } from "../src/render/globeLayout";

describe("colony globe layout", () => {
  it("puts the middle tile at the centre of the globe's face", () => {
    const p = projector(3)(0, 0);
    expect(p.x).toBeCloseTo(0);
    expect(p.y).toBeCloseTo(0);
    expect(p.z).toBeCloseTo(1);
  });

  it("keeps every point on the sphere and inside the cap", () => {
    for (const radius of [1, 2, 3, 4, 5]) {
      const project = projector(radius);
      const edge = SQ3 * radius + 1;
      for (const [x, y] of [
        [edge, 0],
        [0, -edge],
        [-edge * 0.7, edge * 0.7],
        [1.3, -0.4],
      ] as const) {
        const p = project(x, y);
        expect(p.length()).toBeCloseTo(1);
        expect(Math.acos(p.z)).toBeLessThanOrEqual(capAngle(radius) + 1e-9);
      }
    }
  });

  it("keeps screen directions: up on the flat map is up on the globe", () => {
    const project = projector(2);
    expect(project(0, -1.5).y).toBeGreaterThan(0);
    expect(project(1.5, 0).x).toBeGreaterThan(0);
  });

  it("never wraps past the visible half of the planet", () => {
    for (let r = 1; r <= 8; r++) expect(capAngle(r)).toBeLessThan(Math.PI / 2);
  });
});
