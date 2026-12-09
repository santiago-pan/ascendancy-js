import { CONTENT } from "@game/content";
import { type GameState, colonyYield, createGame, empireModifiers, resolveTurn, stanceBetween } from "@game/sim";
import { describe, expect, it } from "vitest";
import { CHEAT_LIST, runCheat } from "../src/game/cheats";
import { PLAYER_ID } from "../src/game/player";

function fresh(): GameState {
  return createGame({
    seed: "cheats",
    galaxySize: "small",
    empires: [
      { id: PLAYER_ID, name: "You", human: true },
      { id: "e2", name: "Rival" },
    ],
  });
}

const ctx = { playerId: PLAYER_ID, here: null };
const me = (g: GameState) => g.empires.find((e) => e.id === PLAYER_ID)!;
const cheat = (g: GameState, line: string) => {
  const r = runCheat(g, line, ctx);
  if (!r.state) throw new Error(r.lines.join("\n"));
  return r.state;
};

describe("cheats", () => {
  it("never change the game they're given", () => {
    const g = fresh();
    const before = JSON.stringify(g);
    for (const c of CHEAT_LIST) runCheat(g, c.name, ctx);
    expect(JSON.stringify(g)).toBe(before);
  });

  it("learn every tech, or one with what it needs", () => {
    const all = cheat(fresh(), "research all");
    expect(me(all).research.known.length).toBe(Object.keys(CONTENT.techs).length);
    const one = cheat(fresh(), "research s_keystone");
    const known = me(one).research.known;
    expect(known).toContain("s_keystone");
    // Every tech comes after what it needs.
    known.forEach((id, i) => {
      for (const p of CONTENT.techs[id]!.prereqs) expect(known.indexOf(p)).toBeLessThan(i);
    });
  });

  it("finish the build queue and fill colonies", () => {
    const g = fresh();
    const home = g.colonies.find((c) => c.empireId === PLAYER_ID)!;
    const tile = home.tiles.findIndex((t) => t.building === null);
    home.queue.push({ kind: "building", building: "dwelling", tile });
    const built = cheat(cheat(g, "build"), "grow");
    const after = built.colonies.find((c) => c.planetId === home.planetId)!;
    expect(after.tiles[tile]!.building).toBe("dwelling");
    expect(after.queue).toEqual([]);
    expect(after.population).toBe(colonyYield(after, empireModifiers(me(built))).housing);
  });

  it("stage a battle: a rival fleet at home, at war", () => {
    const g = cheat(cheat(fresh(), "fleet 2"), "enemy 3");
    expect(stanceBetween(g, PLAYER_ID, "e2")).toBe("war");
    const home = me(g).homeSystemId;
    expect(g.fleets.filter((f) => f.empireId === "e2" && f.systemId === home).flatMap((f) => f.ships)).toHaveLength(3);
    // The ships are real ones: the turn plays.
    const r = resolveTurn(g, []);
    expect(r.events.some((e) => e.type === "Battle")).toBe(true);
  });

  it("play cycles through, and report bad input without changing anything", () => {
    const g = cheat(fresh(), "skip 3");
    expect(g.turn).toBe(4);
    expect(runCheat(fresh(), "warp 9", ctx).state).toBeNull();
    expect(runCheat(fresh(), "research nothing-like-this", ctx).lines[0]).toMatch(/No tech/);
  });
});
