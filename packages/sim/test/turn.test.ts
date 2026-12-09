import { describe, expect, it } from "vitest";
import type { CommandBatch } from "../src/commands";
import { checksum, stableStringify } from "../src/hash";
import { ReplayRecorder, runReplay } from "../src/replay";
import { colonyYield } from "../src/colony/yield";
import { type GameSetup, createGame, findColony } from "../src/state";
import { type Phase, TURN_PHASES, resolveTurn } from "../src/turn";

const setup: GameSetup = {
  seed: "test-seed",
  galaxySize: "small",
  // Deliberately unsorted, to check the sim sorts them.
  empires: [
    { id: "b", name: "Blue" },
    { id: "a", name: "Amber" },
    { id: "c", name: "Cyan" },
  ],
};

describe("createGame", () => {
  it("starts at turn 1 with empires sorted by id", () => {
    const s = createGame(setup);
    expect(s.turn).toBe(1);
    expect(s.empires.map((e) => e.id)).toEqual(["a", "b", "c"]);
  });

  it("rejects duplicate or missing empires", () => {
    expect(() => createGame({ seed: "x", galaxySize: "small", empires: [] })).toThrow();
    expect(() => createGame({ seed: "x", galaxySize: "small", empires: [{ id: "a", name: "A" }, { id: "a", name: "B" }] })).toThrow();
  });

  it("is JSON-safe: a round trip changes nothing", () => {
    const s = createGame(setup);
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
  });
});

describe("resolveTurn", () => {
  it("advances the turn and does not mutate its input", () => {
    const s0 = createGame(setup);
    const before = stableStringify(s0);
    const { state: s1 } = resolveTurn(s0, []);
    expect(s1.turn).toBe(2);
    expect(stableStringify(s0)).toBe(before);
  });

  it("pools each colony's research and influence into its empire's stockpile", () => {
    const s0 = createGame(setup);
    const perTurn = colonyYield(findColony(s0, s0.empires[0]!.homePlanetId)!).total;
    const { state: s1 } = resolveTurn(s0, []);
    expect(s1.empires[0]!.stockpile).toEqual({ research: perTurn.research, influence: perTurn.influence });
  });

  it("applies valid commands and reports invalid ones without applying them", () => {
    const s0 = createGame(setup);
    const { state, events } = resolveTurn(s0, [
      { empireId: "a", commands: [{ type: "RenameEmpire", name: "  Amber League  " }] },
      { empireId: "b", commands: [{ type: "RenameEmpire", name: "   " }] },
      { empireId: "zzz", commands: [{ type: "Resign" }] },
    ]);
    expect(state.empires.find((e) => e.id === "a")?.name).toBe("Amber League");
    expect(state.empires.find((e) => e.id === "b")?.name).toBe("Blue");
    expect(events.map((e) => e.type)).toEqual(["EmpireRenamed", "CommandRejected", "CommandRejected"]);
  });

  it("validates against the state as it changes within a turn", () => {
    const s0 = createGame(setup);
    const { state, events } = resolveTurn(s0, [
      { empireId: "c", commands: [{ type: "Resign" }, { type: "RenameEmpire", name: "Too late" }] },
    ]);
    const c = state.empires.find((e) => e.id === "c")!;
    expect(c.eliminated).toBe(true);
    expect(c.name).toBe("Cyan");
    expect(events.at(-1)).toMatchObject({ type: "CommandRejected", reason: expect.stringContaining("eliminated") });
  });

  it("eliminated empires stop producing", () => {
    const s0 = createGame(setup);
    const { state } = resolveTurn(s0, [{ empireId: "c", commands: [{ type: "Resign" }] }]);
    expect(state.empires.find((e) => e.id === "c")!.stockpile).toEqual({ research: 0, influence: 0 });
  });

  it("refuses two batches for one empire", () => {
    const s0 = createGame(setup);
    expect(() =>
      resolveTurn(s0, [
        { empireId: "a", commands: [] },
        { empireId: "a", commands: [] },
      ]),
    ).toThrow(/more than one batch/);
  });

  it("gives the same result whatever order batches arrive in", () => {
    const s0 = createGame(setup);
    const x: CommandBatch = { empireId: "a", commands: [{ type: "RenameEmpire", name: "One" }] };
    const y: CommandBatch = { empireId: "b", commands: [{ type: "Resign" }] };
    expect(checksum(resolveTurn(s0, [x, y]).state)).toBe(checksum(resolveTurn(s0, [y, x]).state));
  });

  it("threads RNG state through phases and stores it back", () => {
    const s0 = createGame(setup);
    const drawPhase: Phase = (_draft, ctx) => {
      ctx.rng.nextU32();
    };
    const { state: withDraw } = resolveTurn(s0, [], [...TURN_PHASES, drawPhase]);
    const { state: without } = resolveTurn(s0, [], TURN_PHASES);
    expect(withDraw.rng).not.toEqual(s0.rng);
    expect(without.rng).toEqual(s0.rng);
  });
});

describe("replays", () => {
  const orders: CommandBatch[][] = [
    [{ empireId: "a", commands: [{ type: "RenameEmpire", name: "Amber League" }] }],
    [],
    [{ empireId: "b", commands: [{ type: "Resign" }] }],
    ...Array.from({ length: 47 }, () => []),
  ];

  it("rebuild the same game from setup + orders", () => {
    const recorder = new ReplayRecorder(setup);
    let state = createGame(setup);
    for (const batches of orders) {
      recorder.record(batches);
      state = resolveTurn(state, batches).state;
    }
    const replayed = runReplay(JSON.parse(JSON.stringify(recorder.toReplay())));
    expect(checksum(replayed.state)).toBe(checksum(state));
    expect(replayed.checksums).toHaveLength(orders.length);
  });

  it("match the golden checksum (update only when rules change on purpose)", () => {
    const { state } = runReplay({ setup, turns: orders });
    expect(state.turn).toBe(51);
    expect(checksum(state)).toMatchInlineSnapshot(`"048c972f"`);
  });
});
