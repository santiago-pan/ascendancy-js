import { CONTENT } from "@game/content";
import type { BattleReport, GameState, TurnEvent } from "@game/sim";
import { empireName } from "../game/knowledge";
import { PLAYER_ID } from "../game/player";
import { battleOutcome } from "./battle/BattleViewer";
import { TREATY_NAME } from "./diplomacy/DiplomacyScreen";

interface Props {
  game: GameState;
  turn: number;
  events: TurnEvent[];
  onOpenColony(planetId: number): void;
  onOpenResearch(): void;
  onOpenDiplomacy(): void;
  onSelectFleet(id: number): void;
  onSelectSystem(id: number): void;
  onViewBattle(report: BattleReport): void;
  onClose(): void;
}

interface Line {
  text: string;
  planetId?: number;
  research?: boolean;
  diplomacy?: boolean;
  fleetId?: number;
  systemId?: number;
  battle?: BattleReport;
  tone?: "good" | "bad";
}

function describe(game: GameState, e: TurnEvent): Line | null {
  const planet = (id: number) => game.galaxy.planets[id]!.name;
  const system = (id: number) => game.galaxy.systems[id]!.name;
  const fleet = (id: number) => game.fleets.find((f) => f.id === id);
  const design = (id: number) => game.empires.find((x) => x.id === e.empireId)?.designs.find((d) => d.id === id)?.name ?? "ship";
  const building = (id: string) => CONTENT.buildings[id]?.name ?? id;
  switch (e.type) {
    case "BuildingCompleted":
      return { text: `${building(e.building)} completed on ${planet(e.planetId)}`, planetId: e.planetId };
    case "BuildingCancelled":
      return { text: `${building(e.building)} on ${planet(e.planetId)} could not be built`, planetId: e.planetId };
    case "ColonyGrew":
      return { text: `${planet(e.planetId)} grew to ${e.population} population`, planetId: e.planetId };
    case "ColonyStarved":
      return { text: `${planet(e.planetId)} is starving: down to ${e.population}`, planetId: e.planetId };
    case "TechResearched":
      return { text: `Researched ${CONTENT.techs[e.tech]?.name ?? e.tech}`, research: true };
    case "ShipBuilt":
      return { text: `${design(e.design)} launched at ${planet(e.planetId)}`, fleetId: e.fleetId };
    case "ShipCancelled":
      return { text: `${design(e.design)} at ${planet(e.planetId)} could not be built`, planetId: e.planetId };
    case "FleetArrived":
      return { text: `${fleet(e.fleetId)?.name ?? "A fleet"} arrived at ${system(e.systemId)}`, fleetId: e.fleetId };
    case "SystemExplored":
      return { text: `Explored ${system(e.systemId)}`, systemId: e.systemId };
    case "ColonyFounded":
      return { text: `Founded a colony on ${planet(e.planetId)}`, planetId: e.planetId };
    case "ColonizeFailed":
      return { text: `Couldn't settle ${planet(e.planetId)}: ${e.reason}` };
    case "FleetBlockaded":
      return { text: `${fleet(e.fleetId)?.name ?? "A fleet"} was stopped by enemies at ${system(e.systemId)}`, systemId: e.systemId, tone: "bad" };
    case "Battle": {
      const outcome = battleOutcome(e.report);
      const word = outcome === "victory" ? "Victory" : outcome === "defeat" ? "Defeat" : "Battle";
      return {
        text: `${word} at ${system(e.systemId)} — view battle`,
        battle: e.report,
        ...(outcome === "draw" ? {} : { tone: outcome === "victory" ? "good" : "bad" }),
      };
    }
    case "Invasion": {
      const mine = e.attacker === PLAYER_ID;
      const them = empireName(game, mine ? e.defender : e.attacker);
      const odds = `${e.troops} troops against ${e.garrison}`;
      if (mine) {
        return e.success
          ? { text: `Captured ${planet(e.planetId)} from ${them} (${odds})`, planetId: e.planetId, tone: "good" }
          : { text: `Invasion of ${planet(e.planetId)} repelled (${odds})`, tone: "bad" };
      }
      return e.success
        ? { text: `${them} captured ${planet(e.planetId)} (${odds})`, tone: "bad" }
        : { text: `${planet(e.planetId)} repelled an invasion by ${them} (${odds})`, planetId: e.planetId, tone: "good" };
    }
    case "InvasionAborted":
      return { text: `Landing on ${planet(e.planetId)} called off: ${e.reason}`, tone: "bad" };
    case "EmpireEliminated":
      return { text: `${empireName(game, e.empireId)} has been eliminated`, tone: e.empireId === PLAYER_ID ? "bad" : "good" };
    case "Contact": {
      const peace = e.stance === "peace" ? ": their envoys bring peace" : "";
      return { text: `First contact with ${empireName(game, e.other)}${peace}`, diplomacy: true };
    }
    case "WarDeclared": {
      const broke = e.broke ? `, breaking a ${e.broke} treaty` : "";
      return e.by === PLAYER_ID
        ? { text: `You declared war on ${empireName(game, e.against)}${broke}`, diplomacy: true, tone: "bad" }
        : { text: `${empireName(game, e.by)} declared war on you${broke}`, diplomacy: true, tone: "bad" };
    }
    case "TreatySigned":
      return { text: `${TREATY_NAME[e.treaty]} treaty signed with ${empireName(game, e.other)}`, diplomacy: true, tone: "good" };
    case "TreatyCancelled":
      return {
        text:
          e.by === PLAYER_ID
            ? `You ended the ${TREATY_NAME[e.treaty].toLowerCase()} treaty with ${empireName(game, e.other)}`
            : `${empireName(game, e.by)} ended the ${TREATY_NAME[e.treaty].toLowerCase()} treaty`,
        diplomacy: true,
        ...(e.by === PLAYER_ID ? {} : { tone: "bad" as const }),
      };
    case "ProposalReceived":
      return { text: `${empireName(game, e.from)} offers ${TREATY_NAME[e.treaty].toLowerCase()} — answer this cycle`, diplomacy: true };
    case "ProposalExpired":
      return { text: `${empireName(game, e.to)} let your ${TREATY_NAME[e.treaty].toLowerCase()} offer lapse` };
    case "GiftReceived":
      return { text: `${empireName(game, e.from)} sent a gift of ${e.amount} influence`, diplomacy: true, tone: "good" };
    case "RandomEvent": {
      const def = CONTENT.events.events[e.event];
      const f = e.fleetId !== null ? fleet(e.fleetId)?.name ?? "A fleet" : "";
      const text = (def?.text ?? e.event)
        .replace("{planet}", e.planetId !== null ? planet(e.planetId) : "")
        .replace("{system}", e.systemId !== null ? system(e.systemId) : "")
        .replace("{fleet}", f)
        .replace("{amount}", String(e.amount));
      const good = def ? def.effect.amount > 0 && def.effect.kind !== "fleetDamage" : false;
      return {
        text: `${def?.name ?? "Event"}: ${text}`,
        tone: good ? "good" : "bad",
        ...(e.fleetId !== null ? { fleetId: e.fleetId } : e.planetId !== null ? { planetId: e.planetId } : {}),
      };
    }
    case "KeystoneBegun":
      return e.by === PLAYER_ID
        ? { text: `Work has begun on a Keystone Gate at ${planet(e.planetId)}. Everyone knows.`, planetId: e.planetId }
        : {
            text: `${empireName(game, e.by)} has begun raising a Keystone Gate at ${planet(e.planetId)}! Stop it before it wakes.`,
            systemId: game.galaxy.planets[e.planetId]!.systemId,
            tone: "bad",
          };
    case "CommandRejected":
      return { text: `Order rejected: ${e.reason}` };
    default:
      return null;
  }
}

/** The player's report for the turn that just ended. */
export function EventLog(props: Props) {
  const { game, turn, events, onOpenColony, onOpenResearch, onOpenDiplomacy, onSelectFleet, onSelectSystem, onViewBattle, onClose } = props;
  const lines = events.map((e) => describe(game, e)).filter((x) => x !== null);
  return (
    <aside className="eventlog panel">
      <button className="close" onClick={onClose} aria-label="Close report">
        ×
      </button>
      <h3>Cycle {turn} report</h3>
      {lines.length === 0 ? (
        <p className="muted small">Nothing to report.</p>
      ) : (
        <ul>
          {lines.map((l, i) => (
            <li key={i} className={l.tone ?? ""}>
              {l.battle ? (
                <button className="link" onClick={() => onViewBattle(l.battle!)}>
                  {l.text}
                </button>
              ) : l.diplomacy ? (
                <button className="link" onClick={onOpenDiplomacy}>
                  {l.text}
                </button>
              ) : l.research ? (
                <button className="link" onClick={onOpenResearch}>
                  {l.text}
                </button>
              ) : l.fleetId !== undefined && game.fleets.some((f) => f.id === l.fleetId) ? (
                <button className="link" onClick={() => onSelectFleet(l.fleetId!)}>
                  {l.text}
                </button>
              ) : l.systemId !== undefined ? (
                <button className="link" onClick={() => onSelectSystem(l.systemId!)}>
                  {l.text}
                </button>
              ) : l.planetId !== undefined ? (
                <button className="link" onClick={() => onOpenColony(l.planetId!)}>
                  {l.text}
                </button>
              ) : (
                <span className="muted">{l.text}</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
