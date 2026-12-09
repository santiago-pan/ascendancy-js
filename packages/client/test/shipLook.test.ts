import { CONTENT } from "@game/content";
import { describe, expect, it } from "vitest";
import { shipLook } from "../src/render/shipModels";

const special = (ability: string) => Object.entries(CONTENT.parts).find(([, p]) => p.category === "special" && p.ability === ability)![0];

describe("ship looks", () => {
  it("show what a design is for", () => {
    expect(shipLook({ hull: "hull_medium", parts: ["ion_drive", "pulse_laser", "pulse_laser"] })).toEqual({
      hull: "hull_medium",
      role: "warship",
      guns: 2,
      drive: true,
    });
    expect(shipLook({ hull: "hull_medium", parts: ["ion_drive", special("colonize"), "pulse_laser"] }).role).toBe("colony");
    expect(shipLook({ hull: "hull_small", parts: [special("troops")] }).role).toBe("troop");
    expect(shipLook({ hull: "hull_small", parts: ["ion_drive", special("sensor")] }).role).toBe("scout");
    expect(shipLook({ hull: "hull_small", parts: ["armor_plate"] })).toMatchObject({ role: "hauler", drive: false });
  });

});
