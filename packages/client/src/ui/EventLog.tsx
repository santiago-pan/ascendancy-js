import { CONTENT } from "@game/content";
import type { GameState, TurnEvent } from "@game/sim";

interface Props {
  game: GameState;
  turn: number;
  events: TurnEvent[];
  onOpenColony(planetId: number): void;
  onOpenResearch(): void;
  onSelectFleet(id: number): void;
  onSelectSystem(id: number): void;
  onClose(): void;
}

interface Line {
  text: string;
  planetId?: number;
  research?: boolean;
  fleetId?: number;
  systemId?: number;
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
    case "CommandRejected":
      return { text: `Order rejected: ${e.reason}` };
    default:
      return null;
  }
}

/** The player's report for the turn that just ended. */
export function EventLog(props: Props) {
  const { game, turn, events, onOpenColony, onOpenResearch, onSelectFleet, onSelectSystem, onClose } = props;
  const lines = events.map((e) => describe(game, e)).filter((x) => x !== null);
  return (
    <aside className="eventlog panel">
      <button className="close" onClick={onClose} aria-label="Close report">
        ×
      </button>
      <h3>Turn {turn} report</h3>
      {lines.length === 0 ? (
        <p className="muted small">Nothing to report.</p>
      ) : (
        <ul>
          {lines.map((l, i) => (
            <li key={i}>
              {l.research ? (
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
