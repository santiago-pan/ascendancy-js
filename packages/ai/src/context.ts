import { type AiPersonality, CONTENT, type ResourceId } from "@game/content";
import {
  type Colony,
  type Command,
  type Empire,
  type EmpireId,
  type Fleet,
  type GameState,
  type SystemId,
  applyCommand,
  cloneData,
  empireIncome,
  findEmpire,
  hashString,
  hopDistances,
  laneAdjacency,
  validateCommand,
  visibleSystems,
} from "@game/sim";
import { distancesFrom } from "./map";

/**
 * Everything one AI empire knows while it plans a turn. The AI works on its own
 * copy of the game and applies each order to it as it gives it, so later
 * decisions see earlier ones (a queue that just filled up, a fleet that just
 * merged) and every order it returns is valid.
 *
 * It only reads what its player could see: its own empire, colonies in systems
 * it has explored, and fleets in systems it can currently see.
 */
export interface Ai {
  state: GameState;
  empire: Empire;
  personalityId: string;
  personality: AiPersonality;
  commands: Command[];
  /** Ids from here on were made by this turn's own orders; they may differ once every empire's orders apply. */
  firstNewId: number;
  /** What the AI decided and why, for debugging and tests. Never read back by the AI. */
  notes: Record<string, unknown>;
  /** How much a point of each resource is worth to this empire right now. */
  weights: Record<ResourceId, number>;
  explored: ReadonlySet<SystemId>;
  visible: ReadonlySet<SystemId>;
  adjacency: SystemId[][];
  /** Lane distance from a system to every other, computed on demand. */
  distances(from: SystemId): number[];
  /** Lane jumps from a system to every other, computed on demand. */
  hops(from: SystemId): number[];
}

/** Which personality an empire plays, fixed for the whole game by the seed and its id. */
export function personalityFor(seed: string, empireId: EmpireId): string {
  const ids = Object.keys(CONTENT.ai.personalities).sort();
  return ids[hashString(`${seed}/ai/${empireId}`) % ids.length]!;
}

export function createAi(state: GameState, empireId: EmpireId, personalityId?: string): Ai | null {
  const draft = cloneData(state);
  const empire = findEmpire(draft, empireId);
  if (!empire || empire.eliminated) return null;
  const id = personalityId ?? personalityFor(state.seed, empireId);
  const personality = CONTENT.ai.personalities[id];
  if (!personality) throw new Error(`unknown AI personality "${id}"`);

  const adjacency = laneAdjacency(draft.galaxy);
  const distCache = new Map<SystemId, number[]>();
  const hopCache = new Map<SystemId, number[]>();
  return {
    state: draft,
    empire,
    personalityId: id,
    personality,
    commands: [],
    firstNewId: draft.nextId,
    notes: { personality: id },
    weights: currentWeights(draft, empire, personality),
    explored: new Set(empire.explored),
    visible: visibleSystems(draft, empireId),
    adjacency,
    distances(from) {
      let d = distCache.get(from);
      if (!d) distCache.set(from, (d = distancesFrom(draft.galaxy, from)));
      return d;
    },
    hops(from) {
      let d = hopCache.get(from);
      if (!d) hopCache.set(from, (d = hopDistances(adjacency, from)));
      return d;
    },
  };
}

/** Give an order: checked and applied to the AI's copy at once. Returns false (and drops it) if it isn't valid. */
export function issue(ai: Ai, command: Command): boolean {
  if (!validateCommand(ai.state, ai.empire.id, command).ok) return false;
  applyCommand(ai.state, ai.empire.id, command);
  ai.commands.push(command);
  return true;
}

export const myColonies = (ai: Ai): Colony[] => ai.state.colonies.filter((c) => c.empireId === ai.empire.id);
export const myFleets = (ai: Ai): Fleet[] => ai.state.fleets.filter((f) => f.empireId === ai.empire.id);
export const systemOf = (ai: Ai, colony: Colony): SystemId => ai.state.galaxy.planets[colony.planetId]!.systemId;

const active = (ai: Ai, empireId: EmpireId) => {
  const e = findEmpire(ai.state, empireId);
  return !!e && !e.eliminated;
};

/** Other empires' colonies in systems this empire has explored. */
export function knownEnemyColonies(ai: Ai): Colony[] {
  return ai.state.colonies.filter(
    (c) => c.empireId !== ai.empire.id && active(ai, c.empireId) && ai.explored.has(systemOf(ai, c)),
  );
}

/** Other empires' fleets in systems this empire can see. */
export function visibleEnemyFleets(ai: Ai): Fleet[] {
  return ai.state.fleets.filter(
    (f) => f.empireId !== ai.empire.id && f.progress === 0 && active(ai, f.empireId) && ai.visible.has(f.systemId),
  );
}

/** Where a fleet is heading: the end of its route, or where it sits. */
export const destination = (f: Fleet): SystemId => f.route[f.route.length - 1] ?? f.systemId;

/**
 * The personality's resource weights, steered towards the balance it aims
 * for: research is pushed up when it lags too far behind industry (and down
 * once there's little left to learn), industry the other way round.
 */
function currentWeights(state: GameState, empire: Empire, p: AiPersonality): Record<ResourceId, number> {
  const w = { ...p.weights };
  const income = empireIncome(state, empire.id);
  const left = Object.keys(CONTENT.techs).length - empire.research.known.length;
  if (left === 0) {
    w.research *= 0.1;
    return w;
  }
  const aim = 0.35 * (p.weights.research / p.weights.industry);
  const ratio = (income.research + 1) / (income.industry + 1);
  const push = Math.min(3, Math.max(1 / 3, aim / ratio));
  w.research *= Math.sqrt(push);
  w.industry /= Math.sqrt(push);
  return w;
}
