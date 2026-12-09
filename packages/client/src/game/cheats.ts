import { planTurn } from "@game/ai";
import { CONTENT } from "@game/content";
import {
  type Empire,
  type GameState,
  type SystemId,
  addRelation,
  cloneData,
  colonyYield,
  designStats,
  empireModifiers,
  findDesign,
  findRelation,
  firstContact,
  resolveTurn,
  spawnFleet,
} from "@game/sim";

/**
 * Cheats, for testing: commands typed into the cheat console (or passed to
 * `lanefall.cheat()` in the browser console) that change the game directly,
 * outside the rules. They edit a copy of the state and never touch the sim.
 */

export interface CheatContext {
  playerId: string;
  /** The system the player is looking at or has selected, if any. */
  here: SystemId | null;
}

export interface CheatResult {
  /** The changed game, or null if nothing changed. */
  state: GameState | null;
  /** What happened, a line at a time. */
  lines: string[];
}

interface Cheat {
  usage: string;
  help: string;
  run(s: GameState, args: string[], ctx: CheatContext): string[] | CheatResult;
}

const num = (x: string | undefined, fallback: number) => {
  const n = Number(x);
  return x !== undefined && Number.isFinite(n) ? n : fallback;
};

const player = (s: GameState, ctx: CheatContext) => s.empires.find((e) => e.id === ctx.playerId)!;
const rivals = (s: GameState, ctx: CheatContext) => s.empires.filter((e) => e.id !== ctx.playerId && !e.eliminated);

/** An empire by id ("e2"), position in the list ("2") or the start of its name. */
function findEmpireArg(s: GameState, ctx: CheatContext, arg: string | undefined): Empire | string {
  const others = rivals(s, ctx);
  if (!arg) return others[0] ?? "there are no rivals left";
  const a = arg.toLowerCase();
  const found =
    s.empires.find((e) => e.id.toLowerCase() === a) ??
    s.empires[Number(a) - 1] ??
    s.empires.find((e) => e.name.toLowerCase().startsWith(a));
  if (!found || found.id === ctx.playerId) return `no rival called "${arg}" (try ${others.map((e) => e.id).join(", ")})`;
  return found;
}

/** A tech by id or by part of its name. */
function findTech(arg: string): string | null {
  const a = arg.toLowerCase();
  if (CONTENT.techs[a]) return a;
  const hit = Object.entries(CONTENT.techs).find(([, t]) => t.name.toLowerCase().includes(a));
  return hit?.[0] ?? null;
}

/** Learn a tech and everything it needs. */
function learn(empire: Empire, id: string): string[] {
  if (empire.research.known.includes(id)) return [];
  const learned: string[] = [];
  for (const p of CONTENT.techs[id]!.prereqs) learned.push(...learn(empire, p));
  empire.research.known.push(id);
  empire.research.queue = empire.research.queue.filter((q) => q !== id);
  return [...learned, CONTENT.techs[id]!.name];
}

function systemArg(s: GameState, ctx: CheatContext): SystemId {
  return ctx.here ?? player(s, ctx).homeSystemId;
}

/** A design made up on the spot, or the one made earlier under that name. */
function cheatDesign(s: GameState, empire: Empire, name: string, hull: string, parts: string[]): number {
  const existing = empire.designs.find((d) => d.name === name);
  if (existing) return existing.id;
  const design = { id: s.nextId++, name, hull, parts };
  empire.designs.push(design);
  return design.id;
}

/** A capital ship as strong as the parts allow, for `fleet`. */
const dreadnought = (s: GameState, empire: Empire) =>
  cheatDesign(s, empire, "Dreadnought", "hull_large", [
    "fusion_drive",
    "particle_beam",
    "particle_beam",
    "plasma_lance",
    "ion_cannon",
    "pulse_laser",
    "phase_shield",
    "reactive_armor",
    "reactive_armor",
  ]);

const CHEATS: Record<string, Cheat> = {
  research: {
    usage: "research [all | <tech> | <points>]",
    help: "Learn every tech, one tech (by id or part of its name, with what it needs), or bank research points. Alone: finish the tech being researched.",
    run(s, [arg], ctx) {
      const me = player(s, ctx);
      if (arg === "all") {
        const all = Object.keys(CONTENT.techs).flatMap((id) => learn(me, id));
        return [`Learned ${all.length} techs.`];
      }
      if (arg !== undefined && Number.isFinite(Number(arg))) {
        me.stockpile.research += Number(arg);
        return [`+${Number(arg)} research banked (${me.stockpile.research}).`];
      }
      const id = arg ? findTech(arg) : me.research.queue[0];
      if (!id) return [arg ? `No tech matches "${arg}".` : "Nothing is being researched: name a tech, or use research all."];
      const names = learn(me, id);
      return names.length ? [`Learned ${names.join(", ")}.`] : [`Already known: ${CONTENT.techs[id]!.name}.`];
    },
  },
  influence: {
    usage: "influence [points]",
    help: "Add influence (default 500).",
    run(s, [arg], ctx) {
      const me = player(s, ctx);
      const n = num(arg, 500);
      me.stockpile.influence += n;
      return [`+${n} influence (${me.stockpile.influence}).`];
    },
  },
  build: {
    usage: "build",
    help: "Finish everything queued in your colonies now: buildings and ships, ignoring cost and the navy limit.",
    run(s, _args, ctx) {
      const me = player(s, ctx);
      let buildings = 0;
      let ships = 0;
      for (const colony of s.colonies) {
        if (colony.empireId !== me.id) continue;
        const systemId = s.galaxy.planets[colony.planetId]!.systemId;
        for (const q of colony.queue) {
          if (q.kind === "building") {
            const tile = colony.tiles[q.tile];
            if (tile && tile.building === null) {
              tile.building = q.building;
              buildings++;
            }
          } else if (findDesign(me, q.design)) {
            spawnFleet(s, me, systemId, [q.design], colony.planetId);
            ships++;
          }
        }
        colony.queue = [];
        colony.progress = 0;
      }
      return [`Built ${buildings} building${buildings === 1 ? "" : "s"} and ${ships} ship${ships === 1 ? "" : "s"}.`];
    },
  },
  grow: {
    usage: "grow",
    help: "Fill every colony of yours up to its housing.",
    run(s, _args, ctx) {
      const me = player(s, ctx);
      const mods = empireModifiers(me);
      let added = 0;
      for (const c of s.colonies) {
        if (c.empireId !== me.id) continue;
        const cap = colonyYield(c, mods).housing;
        if (c.population < cap) {
          added += cap - c.population;
          c.population = cap;
        }
      }
      return [`+${added} population.`];
    },
  },
  ships: {
    usage: "ships <design> [count]",
    help: "Add ships of one of your designs (by part of its name) at the system you're looking at, or home. Alone: list your designs.",
    run(s, args, ctx) {
      const me = player(s, ctx);
      const count = /^\d+$/.test(args.at(-1) ?? "") ? Number(args.pop()) : 1;
      const name = args.join(" ").toLowerCase();
      if (!name) return ["Your designs: " + me.designs.map((d) => d.name).join(", ")];
      const design = me.designs.find((d) => d.name.toLowerCase().startsWith(name)) ?? me.designs.find((d) => d.name.toLowerCase().includes(name));
      if (!design) return [`No design matches "${name}". Yours: ${me.designs.map((d) => d.name).join(", ")}`];
      const at = systemArg(s, ctx);
      const fleet = spawnFleet(s, me, at, Array.from({ length: Math.max(1, count) }, () => design.id));
      return [`${count}× ${design.name} at ${s.galaxy.systems[at]!.name} (${fleet.name}).`];
    },
  },
  fleet: {
    usage: "fleet [count]",
    help: "Add a fleet of heavily armed capital ships (default 3) at the system you're looking at, or home.",
    run(s, [arg], ctx) {
      const me = player(s, ctx);
      const design = dreadnought(s, me);
      const n = Math.max(1, num(arg, 3));
      const at = systemArg(s, ctx);
      spawnFleet(s, me, at, Array.from({ length: n }, () => design));
      const st = designStats(findDesign(me, design)!);
      return [`${n}× Dreadnought (attack ${st.attack}, ${st.hp} hp) at ${s.galaxy.systems[at]!.name}.`];
    },
  },
  enemy: {
    usage: "enemy [count] [empire]",
    help: "A rival warfleet appears at the system you're looking at (or your home) and you're at war: end the cycle to fight it. Its ships can't leave.",
    run(s, args, ctx) {
      const count = /^\d+$/.test(args[0] ?? "") ? Number(args.shift()) : 2;
      const foe = findEmpireArg(s, ctx, args[0]);
      if (typeof foe === "string") return [foe];
      const me = player(s, ctx);
      setStance(s, me, foe, "war");
      // No drive: it stays to fight rather than flying off.
      const design = cheatDesign(s, foe, "Raider", "hull_medium", ["plasma_lance", "pulse_laser", "ion_cannon", "deflector", "armor_plate"]);
      const at = systemArg(s, ctx);
      spawnFleet(s, foe, at, Array.from({ length: Math.max(1, count) }, () => design));
      return [`${count}× Raider of ${foe.name} at ${s.galaxy.systems[at]!.name}. You're at war with them: end the cycle to fight.`];
    },
  },
  reveal: {
    usage: "reveal",
    help: "Chart every system.",
    run(s, _args, ctx) {
      const me = player(s, ctx);
      me.explored = s.galaxy.systems.map((x) => x.id);
      return [`Charted all ${me.explored.length} systems.`];
    },
  },
  meet: {
    usage: "meet",
    help: "Make contact with every rival.",
    run(s, _args, ctx) {
      const me = player(s, ctx);
      const met = rivals(s, ctx).filter((e) => !findRelation(s, me.id, e.id));
      for (const e of met) addRelation(s, firstContact(s, me, e));
      return [met.length ? `Met ${met.map((e) => e.name).join(", ")}.` : "You've met everyone already."];
    },
  },
  war: {
    usage: "war [empire]",
    help: "Go to war with a rival (by id, number or name; default the first).",
    run(s, [arg], ctx) {
      const foe = findEmpireArg(s, ctx, arg);
      if (typeof foe === "string") return [foe];
      setStance(s, player(s, ctx), foe, "war");
      return [`At war with ${foe.name}.`];
    },
  },
  peace: {
    usage: "peace [empire]",
    help: "Make peace with a rival.",
    run(s, [arg], ctx) {
      const foe = findEmpireArg(s, ctx, arg);
      if (typeof foe === "string") return [foe];
      setStance(s, player(s, ctx), foe, "peace");
      return [`At peace with ${foe.name}.`];
    },
  },
  skip: {
    usage: "skip [cycles]",
    help: "Play cycles straight through (default 10), rivals moving as usual; battles fight themselves.",
    run(s, [arg], ctx) {
      const n = Math.max(1, Math.min(500, num(arg, 10)));
      let state = s;
      let played = 0;
      for (; played < n && !state.victory; played++) {
        const ai = state.empires
          .filter((e) => e.id !== ctx.playerId && !e.eliminated)
          .map((e) => ({ empireId: e.id, commands: planTurn(state, e.id) }));
        state = resolveTurn(state, [{ empireId: ctx.playerId, commands: [] }, ...ai]).state;
      }
      return {
        state,
        lines: [`Played ${played} cycle${played === 1 ? "" : "s"}: now cycle ${state.turn}.${state.victory ? " The game is over." : ""}`],
      };
    },
  },
  win: {
    usage: "win",
    help: "Win the game now.",
    run(s, _args, ctx) {
      s.victory = { winner: ctx.playerId, kind: "conquest", turn: s.turn };
      return ["You win."];
    },
  },
};

function setStance(s: GameState, me: Empire, other: Empire, stance: "war" | "peace"): void {
  let r = findRelation(s, me.id, other.id);
  if (!r) {
    r = firstContact(s, me, other);
    addRelation(s, r);
    r = findRelation(s, me.id, other.id)!;
  }
  r.stance = stance;
  r.since = s.turn;
  if (stance === "war") {
    r.trade = false;
    r.research = false;
  }
}

/** Every cheat, for help and suggestions. */
export const CHEAT_LIST = Object.entries(CHEATS).map(([name, c]) => ({ name, usage: c.usage, help: c.help }));

/**
 * Run one line of cheat input against a copy of the game. Give it the game
 * with this cycle's orders applied: the result has them baked in.
 */
export function runCheat(game: GameState, input: string, ctx: CheatContext): CheatResult {
  const [name, ...args] = input.trim().split(/\s+/);
  if (!name) return { state: null, lines: [] };
  const key = name.toLowerCase();
  if (key === "help" || key === "?") {
    const one = args[0] && CHEATS[args[0].toLowerCase()];
    if (one) return { state: null, lines: [one.usage, one.help] };
    return { state: null, lines: CHEAT_LIST.map((c) => `${c.usage.padEnd(28)} ${c.help}`) };
  }
  const cheat = CHEATS[key];
  if (!cheat) return { state: null, lines: [`Unknown cheat "${name}". Type help for the list.`] };
  if (game.victory) return { state: null, lines: ["The game is over."] };
  const s = cloneData(game);
  const out = cheat.run(s, args, ctx);
  return Array.isArray(out) ? { state: s, lines: out } : out;
}
