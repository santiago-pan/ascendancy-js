import { CONTENT } from "@game/content";
import type { GameState, TurnEvent } from "@game/sim";

interface Props {
  game: GameState;
  turn: number;
  events: TurnEvent[];
  onOpenColony(planetId: number): void;
  onOpenResearch(): void;
  onClose(): void;
}

function describe(game: GameState, e: TurnEvent): { text: string; planetId?: number; research?: boolean } | null {
  const planet = (id: number) => game.galaxy.planets[id]!.name;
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
    case "CommandRejected":
      return { text: `Order rejected: ${e.reason}` };
    default:
      return null;
  }
}

/** The player's report for the turn that just ended. */
export function EventLog({ game, turn, events, onOpenColony, onOpenResearch, onClose }: Props) {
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
