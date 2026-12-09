import { type GameState, createGame, fleetStats, spawnFleet } from "@game/sim";
import { describe, expect, it } from "vitest";
import { attention } from "../src/game/attention";
import { PLAYER_ID } from "../src/game/player";

function fresh(): GameState {
  return createGame({
    seed: "attention",
    galaxySize: "small",
    empires: [
      { id: PLAYER_ID, name: "You", human: true },
      { id: "e2", name: "Rival" },
    ],
  });
}

const me = (g: GameState) => g.empires.find((e) => e.id === PLAYER_ID)!;
const kinds = (g: GameState) => attention(g).map((a) => a.kind);

describe("end-of-cycle hints", () => {
  it("flag a new game's open choices", () => {
    const g = fresh();
    const home = g.colonies.find((c) => c.empireId === PLAYER_ID)!;
    home.queue = [];
    me(g).research.queue = [];
    expect(kinds(g)).toContain("research");
    expect(attention(g)).toContainEqual({ kind: "idleColony", planetId: home.planetId });
  });

  it("clear once research is queued and every colony is building", () => {
    const g = fresh();
    me(g).research.queue = ["b_soil"];
    for (const c of g.colonies) c.queue = [{ kind: "ship", design: me(g).designs[0]!.id }];
    expect(kinds(g)).not.toContain("research");
    expect(kinds(g)).not.toContain("idleColony");
  });

  it("point out a colony ship waiting for orders, and stop once it has some", () => {
    const g = fresh();
    // Empires start without ships: give the player a settler.
    const design = me(g).designs.find((d) => d.parts.includes("colony_pod"))!;
    spawnFleet(g, me(g), me(g).homeSystemId, [design.id]);
    const settler = g.fleets.find((f) => f.empireId === PLAYER_ID && fleetStats(me(g), f).colonizers.length > 0);
    expect(settler).toBeDefined();
    settler!.route = [];
    settler!.progress = 0;
    settler!.colonize = null;
    expect(attention(g)).toContainEqual({ kind: "idleSettler", fleetId: settler!.id });
    settler!.route = [g.galaxy.lanes[0]!.b];
    expect(attention(g)).not.toContainEqual({ kind: "idleSettler", fleetId: settler!.id });
  });

  it("go quiet when the game is over", () => {
    const g = fresh();
    me(g).research.queue = [];
    g.victory = { winner: "e2", kind: "conquest", turn: g.turn };
    expect(attention(g)).toEqual([]);
  });
});
