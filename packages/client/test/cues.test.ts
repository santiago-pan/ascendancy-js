import { type TurnEvent, createGame } from "@game/sim";
import { describe, expect, it } from "vitest";
import { musicMood, turnCue } from "../src/audio/cues";

const ev = (e: Record<string, unknown>) => e as unknown as TurnEvent;

describe("turn cues", () => {
  it("is silent for a quiet turn", () => {
    expect(turnCue([ev({ type: "ColonyGrew", empireId: "e1" })], "e1")).toBeNull();
    expect(turnCue([], "e1")).toBeNull();
  });

  it("ignores what happened to other empires", () => {
    expect(turnCue([ev({ type: "Battle", empireId: "e2" }), ev({ type: "TechResearched", empireId: "e3" })], "e1")).toBeNull();
  });

  it("picks the most dramatic of the player's events", () => {
    const events = [
      ev({ type: "TechResearched", empireId: "e1" }),
      ev({ type: "ColonyFounded", empireId: "e1" }),
      ev({ type: "Battle", empireId: "e1" }),
    ];
    expect(turnCue(events, "e1")).toBe("battle");
    expect(turnCue([...events, ev({ type: "WarDeclared", empireId: "e1" })], "e1")).toBe("war");
    expect(turnCue(events.slice(0, 2), "e1")).toBe("colony");
    expect(turnCue(events.slice(0, 1), "e1")).toBe("research");
    expect(turnCue([ev({ type: "ProposalReceived", empireId: "e1" })], "e1")).toBe("alert");
  });

  it("tells winning from losing", () => {
    expect(turnCue([ev({ type: "GameWon", empireId: "e1", winner: "e1" })], "e1")).toBe("victory");
    expect(turnCue([ev({ type: "GameWon", empireId: "e1", winner: "e2" })], "e1")).toBe("defeat");
    expect(turnCue([ev({ type: "EmpireEliminated", empireId: "e1" })], "e1")).toBe("defeat");
  });
});

describe("music mood", () => {
  it("turns tense only when the player is at war", () => {
    const game = createGame({ seed: "mood", galaxySize: "small", empires: ["e1", "e2", "e3"].map((id) => ({ id, name: id })) });
    expect(musicMood(game, "e1")).toBe("calm");
    const base = { met: 0, since: 0, trade: false, research: false, attitude: [0, 0] as [number, number] };
    game.relations.push({ ...base, a: "e2", b: "e3", stance: "war" });
    expect(musicMood(game, "e1")).toBe("calm");
    game.relations.push({ ...base, a: "e1", b: "e2", stance: "war" });
    expect(musicMood(game, "e1")).toBe("tense");
  });
});
