import { type GameState, createGame } from "@game/sim";
import { describe, expect, it } from "vitest";
import { COACH_STEPS, type CoachContext, currentStep, finishedSteps } from "../src/game/tutorial";

function context(patch: Partial<CoachContext> = {}): CoachContext {
  const game = createGame({ seed: "coach", galaxySize: "small", empires: ["e1", "e2"].map((id) => ({ id, name: id })) });
  return { game, playerId: "e1", startTurn: game.turn, inSystem: false, colonyOpen: false, techOpen: false, fleetSelected: false, ...patch };
}

const ids = COACH_STEPS.map((s) => s.id);
const upTo = (id: string) => ids.slice(0, ids.indexOf(id));

describe("tutorial coach", () => {
  it("starts with the welcome", () => {
    expect(currentStep(context(), [])?.id).toBe("welcome");
  });

  it("moves on as the player does what each tip asks", () => {
    const c = context();
    expect(currentStep(c, ["welcome"])?.id).toBe("homeworld");
    expect(currentStep({ ...c, colonyOpen: true }, ["welcome"])?.id).toBe("build");

    const home = c.game.colonies.find((col) => col.empireId === "e1")!;
    home.queue.push({ kind: "building", building: "farm", tile: 0 } as never);
    expect(currentStep({ ...c, colonyOpen: true }, ["welcome"])?.id).toBe("research");
  });

  it("waits for the first turn before talking about settling", () => {
    const c = context();
    const seen = upTo("settle");
    expect(currentStep(c, seen)).toBeNull();
    const later: GameState = { ...c.game, turn: c.game.turn + 1 };
    expect(currentStep({ ...c, game: later }, seen)?.id).toBe("settle");
  });

  it("remembers steps done before they were shown", () => {
    const c = context();
    const me = c.game.empires.find((e) => e.id === "e1")!;
    me.research.queue.push("x" as never);
    expect(finishedSteps(c, [])).toEqual(["research"]);
    expect(finishedSteps(c, ["research"])).toEqual([]);
  });

  it("has nothing more to say once every tip is seen", () => {
    expect(currentStep(context(), ids)).toBeNull();
  });
});
