import { type GameState, fleetStats } from "@game/sim";

/** What the coach looks at to decide which tip to show. */
export interface CoachContext {
  game: GameState;
  playerId: string;
  /** The turn the game was started or loaded on. */
  startTurn: number;
  inSystem: boolean;
  colonyOpen: boolean;
  techOpen: boolean;
  fleetSelected: boolean;
}

export interface CoachStep {
  id: string;
  title: string;
  text: string;
  /** Done by playing. Steps without it wait for the player to read them and press Next. */
  done?: (c: CoachContext) => boolean;
  /** Only shown once this holds; until then later steps may come first. */
  when?: (c: CoachContext) => boolean;
}

const me = (c: CoachContext) => c.game.empires.find((e) => e.id === c.playerId)!;
const myColonies = (c: CoachContext) => c.game.colonies.filter((col) => col.empireId === c.playerId);
const myFleets = (c: CoachContext) => c.game.fleets.filter((f) => f.empireId === c.playerId);

export const COACH_STEPS: readonly CoachStep[] = [
  {
    id: "welcome",
    title: "Welcome, Governor",
    text:
      "This is your star cluster. Drag to turn it, scroll to zoom and right-drag to pan. Your stars are ringed in your colour. " +
      "Everything you order happens when you end the cycle, and every rival plans at the same moment.",
  },
  {
    id: "homeworld",
    title: "Your homeworld",
    text: "Open your homeworld: click its name in the empire list on the left, or double-click your star and then the planet.",
    done: (c) => c.colonyOpen,
  },
  {
    id: "build",
    title: "Build something",
    text:
      "Pick a building from the list and a tile to put it on; each tile holds one. Food makes the colony grow, " +
      "industry builds faster and research unlocks new technology. Buildings next to their kind work better.",
    done: (c) => myColonies(c).some((col) => col.queue.length > 0),
  },
  {
    id: "research",
    title: "Choose research",
    text:
      "Open Research (R) and pick a technology. New techs unlock buildings, ship parts and, in the end, the Keystone Gate. " +
      "Your empire starts without ships: Orbital Yards is the first step to a navy.",
    done: (c) => me(c).research.queue.length > 0,
  },
  {
    id: "endTurn",
    title: "End the cycle",
    text: "When your orders are in, press End cycle. A cycle is one turn: everyone moves, builds and fights at once. The report that follows links to everything that happened.",
    done: (c) => c.game.turn > c.startTurn,
  },
  {
    id: "shipyard",
    title: "A shipyard",
    text:
      "Once Orbital Yards is researched, build an Orbital Shipyard on your homeworld. It builds one ship a cycle. " +
      "Your navy is limited too: shipyards, dry docks and fleet commands each support a few more ships.",
    done: (c) =>
      myFleets(c).length > 0 ||
      myColonies(c).some(
        (col) => col.tiles.some((t) => t.building === "shipyard") || col.queue.some((q) => q.kind === "building" && q.building === "shipyard"),
      ),
    when: (c) => c.game.turn > c.startTurn,
  },
  {
    id: "settle",
    title: "Grow your empire",
    text:
      "Build a Settler at your shipyard, open your home system, select a free planet and choose Settle. " +
      "Ships fly between planets in a cycle, but reaching another star needs Lane Drives.",
    done: (c) => myColonies(c).length > 1,
    when: (c) => c.game.turn > c.startTurn,
  },
  {
    id: "fleet",
    title: "Cross the lanes",
    text:
      "You have a ship with a lane drive. Pick it from the empire list, then click a star to plot a course. " +
      "Scouts find worlds worth settling; star lanes are the only way between stars.",
    done: (c) => myFleets(c).some((f) => f.route.length > 0),
    when: (c) => myFleets(c).some((f) => fleetStats(me(c), f).speed > 0),
  },
  {
    id: "neighbours",
    title: "You are not alone",
    text:
      "Rivals appear once your ships or worlds see theirs. Diplomacy (E) spends influence on treaties and gifts; " +
      "war is declared there too. Press ? at any time for the keyboard shortcuts.",
    when: (c) => c.game.relations.some((r) => r.a === c.playerId || r.b === c.playerId) || c.game.turn > c.startTurn + 10,
  },
];

/** The tip to show now, or null when there's nothing left to teach. */
export function currentStep(c: CoachContext, seen: readonly string[]): CoachStep | null {
  for (const step of COACH_STEPS) {
    if (seen.includes(step.id)) continue;
    if (step.when && !step.when(c)) continue;
    if (step.done?.(c)) continue;
    return step;
  }
  return null;
}

/** Steps finished by play, so the coach can remember them even if they were never shown. */
export function finishedSteps(c: CoachContext, seen: readonly string[]): string[] {
  return COACH_STEPS.filter((s) => !seen.includes(s.id) && s.done?.(c) && (!s.when || s.when(c))).map((s) => s.id);
}
