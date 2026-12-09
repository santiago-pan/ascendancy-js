import { type GameState, createGame } from "@game/sim";
import { describe, expect, it } from "vitest";
import { PLAYER_ID } from "../src/game/player";
import { NONE, UNSEEN, previewOf, savedAgo, statsOf } from "../src/game/saves";

function fresh(): GameState {
  return createGame({
    seed: "saves",
    galaxySize: "small",
    empires: [
      { id: PLAYER_ID, name: "You", human: true },
      { id: "e2", name: "Rival" },
    ],
  });
}

describe("save menu pictures", () => {
  it("show only what the player has explored", () => {
    const g = fresh();
    const me = g.empires.find((e) => e.id === PLAYER_ID)!;
    const rival = g.empires.find((e) => e.id === "e2")!;
    const p = previewOf(g);
    expect(p.stars).toHaveLength(g.galaxy.systems.length);
    expect(p.home).toBe(me.homeSystemId);
    expect(p.stars[me.homeSystemId]![2]).toBe(0);
    // The rival's home hasn't been found yet, so it's drawn as an unknown star.
    expect(p.stars[rival.homeSystemId]![2]).toBe(UNSEEN);
    for (const [x, y] of p.stars) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(100);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(100);
    }
    // Every lane drawn touches somewhere the player has been.
    for (const [a, b] of p.lanes) expect(me.explored.includes(a) || me.explored.includes(b)).toBe(true);

    me.explored.push(rival.homeSystemId);
    expect(previewOf(g).stars[rival.homeSystemId]![2]).toBe(1);
  });

  it("mark explored empty systems as nobody's", () => {
    const g = fresh();
    const me = g.empires.find((e) => e.id === PLAYER_ID)!;
    const settled = new Set(g.colonies.map((c) => g.galaxy.planets[c.planetId]!.systemId));
    const empty = g.galaxy.systems.find((s) => !settled.has(s.id))!;
    me.explored.push(empty.id);
    expect(previewOf(g).stars[empty.id]![2]).toBe(NONE);
  });

  it("count the player's empire", () => {
    const g = fresh();
    const stats = statsOf(g);
    expect(stats.colonies).toBe(1);
    expect(stats.rivals).toBe(1);
    expect(stats.systems).toBe(g.galaxy.systems.length);
    expect(stats.ships).toBe(0); // empires start without ships
    expect(stats.over).toBe(false);
  });
});

describe("save times", () => {
  const now = Date.parse("2026-12-09T12:00:00Z");
  const ago = (ms: number) => savedAgo(new Date(now - ms).toISOString(), now);
  it("read naturally", () => {
    expect(ago(20_000)).toBe("just now");
    expect(ago(60_000)).toBe("1 minute ago");
    expect(ago(5 * 60_000)).toBe("5 minutes ago");
    expect(ago(3 * 3600_000)).toBe("3 hours ago");
    expect(ago(30 * 3600_000)).toBe("yesterday");
    expect(ago(4 * 86400_000)).toBe("4 days ago");
    expect(ago(40 * 86400_000)).not.toMatch(/ago/);
  });
});
