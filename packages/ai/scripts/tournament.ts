/**
 * AI-only games, headless. Every empire is played by the AI; the script reports
 * how each game went and how long the AI took to plan.
 *
 *   npm run tournament -w @game/ai -- [games=4] [size=medium] [turns=200] [empires=4]
 */
import {
  type GalaxySize,
  type GameState,
  type TurnEvent,
  checksum,
  createGame,
  empireIncome,
  resolveTurn,
  stanceBetween,
} from "@game/sim";
import { personalityFor, planTurn } from "../src/index";

declare const process: { argv: string[] };
declare const console: { log(...args: unknown[]): void };

const [games = "4", size = "medium", turns = "200", empires = "4"] = process.argv.slice(2);

interface Stats {
  battles: number;
  invasions: number;
  captures: number;
  rejected: number;
  wars: number;
  treaties: number;
  slowest: number;
  planMs: number;
  plans: number;
}

function play(seed: string): void {
  let state: GameState = createGame({
    seed,
    galaxySize: size as GalaxySize,
    empires: Array.from({ length: Number(empires) }, (_, i) => ({ id: `e${i + 1}`, name: `Empire ${i + 1}` })),
  });
  const stats: Stats = { battles: 0, invasions: 0, captures: 0, rejected: 0, wars: 0, treaties: 0, slowest: 0, planMs: 0, plans: 0 };
  const firstCapture: Record<string, number> = {};
  const start = Date.now();

  for (let t = 0; t < Number(turns); t++) {
    const batches = state.empires
      .filter((e) => !e.eliminated)
      .map((e) => {
        const t0 = Date.now();
        const commands = planTurn(state, e.id);
        const ms = Date.now() - t0;
        stats.planMs += ms;
        stats.plans++;
        stats.slowest = Math.max(stats.slowest, ms);
        return { empireId: e.id, commands };
      });
    const result = resolveTurn(state, batches);
    tally(result.events, stats, firstCapture, state.turn);
    state = result.state;
    if (state.victory) break;
  }

  const elapsed = Date.now() - start;
  const v = state.victory;
  console.log(`\n=== ${seed} · ${size} · turn ${state.turn} · ${(elapsed / 1000).toFixed(1)}s · checksum ${checksum(state)}`);
  console.log(v ? `won by ${v.winner} (${v.kind}) on turn ${v.turn}` : "no winner yet");
  console.log(
    `battles ${stats.battles} · invasions ${stats.invasions} (${stats.captures} taken) · rejected orders ${stats.rejected}` +
      ` · wars ${stats.wars} · treaties ${stats.treaties}` +
      ` · plan avg ${(stats.planMs / stats.plans).toFixed(1)}ms, slowest ${stats.slowest}ms`,
  );
  for (const e of state.empires) {
    const colonies = state.colonies.filter((c) => c.empireId === e.id);
    const pop = colonies.reduce((n, c) => n + c.population, 0);
    const ships = state.fleets.filter((f) => f.empireId === e.id).reduce((n, f) => n + f.ships.length, 0);
    const income = empireIncome(state, e.id);
    console.log(
      `${e.id} ${e.species.padEnd(8)} ${personalityFor(state, e.id).padEnd(8)} ${e.eliminated ? "ELIMINATED" : "".padEnd(10)}` +
        ` colonies ${String(colonies.length).padStart(2)} pop ${String(pop).padStart(3)} ships ${String(ships).padStart(3)}` +
        ` techs ${String(e.research.known.length).padStart(2)} explored ${String(e.explored.length).padStart(2)}` +
        ` food ${income.food} ind ${income.industry} res ${income.research} inf ${income.influence}` +
        (firstCapture[e.id] ? ` first capture t${firstCapture[e.id]}` : ""),
    );
  }
  const stances = state.empires.flatMap((a, i) =>
    state.empires.slice(i + 1).map((b) => `${a.id}-${b.id} ${stanceBetween(state, a.id, b.id)}`),
  );
  console.log(`stances: ${stances.join(" · ")}`);
}

function tally(events: TurnEvent[], s: Stats, firstCapture: Record<string, number>, turn: number): void {
  const battles = new Set<string>();
  for (const e of events) {
    if (e.type === "Battle") battles.add(`${e.systemId}`);
    // Diplomatic events go to both sides; count each once, from the side that acted or the lower id.
    if (e.type === "WarDeclared" && e.empireId === e.by) {
      s.wars++;
      console.log(`  t${turn} ${e.by} declares war on ${e.against}${e.broke ? ` (breaking ${e.broke})` : ""}`);
    }
    if (e.type === "KeystoneBegun" && e.empireId === e.by) console.log(`  t${turn} ${e.by} begins a keystone gate`);
    if (e.type === "TreatySigned" && e.empireId < e.other) {
      s.treaties++;
      console.log(`  t${turn} ${e.empireId} and ${e.other} sign ${e.treaty}`);
    }
    if (e.type === "CommandRejected") {
      s.rejected++;
      console.log(`  rejected t${turn} ${e.empireId}: ${e.command.type} — ${e.reason}`);
    }
    if (e.type === "Invasion" && e.empireId === e.attacker) {
      s.invasions++;
      if (e.success) {
        s.captures++;
        firstCapture[e.attacker] ??= turn;
      }
    }
  }
  s.battles += battles.size;
}

for (let i = 1; i <= Number(games); i++) play(`tournament-${i}`);
