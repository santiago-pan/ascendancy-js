import { mkdirSync, writeFileSync } from "node:fs";
import { createGame, resolveTurn } from "../../packages/sim/src/index.ts";
import { planTurn } from "../../packages/ai/src/index.ts";

// The cluster the trailer is filmed in: an AI-only game, played this many cycles.
const seed = process.argv[2] ?? "lanefall";
const turns = Number(process.argv[3] ?? 140);
const setup = {
  seed,
  galaxySize: "medium" as const,
  difficulty: "fair" as const,
  turnLimit: null,
  empires: [1, 2, 3, 4].map((i) => ({
    id: `e${i}`,
    name: i === 1 ? "Your Empire" : `Empire ${i}`,
    ...(i === 1 ? { human: true, species: "lithari" } : {}),
  })),
};
let state = createGame(setup);
let lastBattle = -1;
for (let t = 0; t < turns && !state.victory; t++) {
  const orders = state.empires.filter((e) => !e.eliminated).map((e) => ({ empireId: e.id, commands: planTurn(state, e.id) }));
  const r = resolveTurn(state, orders);
  if (r.events.some((e) => e.type === "Battle" && e.empireId === "e1")) lastBattle = state.turn;
  state = r.state;
}
const e1 = state.empires[0]!;
console.log(JSON.stringify({
  turn: state.turn,
  victory: state.victory,
  colonies: state.empires.map((e) => [e.id, e.species, state.colonies.filter((c) => c.empireId === e.id).length, state.fleets.filter((f) => f.empireId === e.id).length, e.eliminated]),
  known: e1.research.known.length,
  relations: state.relations.filter((r) => r.a === "e1").map((r) => [r.b, r.stance]),
  lastBattle,
}));
const out = new URL("./out/", import.meta.url).pathname;
mkdirSync(out, { recursive: true });
writeFileSync(`${out}state.json`, JSON.stringify(state));
