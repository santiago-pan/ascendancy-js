import { personalityFor } from "@game/ai";
import { CONTENT } from "@game/content";
import type { FleetId, GameState, PlanetId, SystemId } from "@game/sim";
import { fleetEta, myFleets } from "../game/knowledge";
import { PLAYER_ID } from "../game/player";
import { empireColor, hex } from "../render/palette";

interface Props {
  game: GameState;
  selectedFleet: FleetId | null;
  onSelectSystem(id: SystemId): void;
  onSelectFleet(id: FleetId): void;
  onOpenColony(id: PlanetId): void;
}

export function EmpireLegend({ game, selectedFleet, onSelectSystem, onSelectFleet, onOpenColony }: Props) {
  const fleets = myFleets(game);
  const system = (id: SystemId) => game.galaxy.systems[id]!.name;
  return (
    <aside className="legend panel">
      <h3>Empires</h3>
      <ul>
        {game.empires.map((e, i) => (
          <li key={e.id}>
            <button
              className={`link ${e.eliminated ? "eliminated" : ""}`}
              onClick={() => onSelectSystem(e.homeSystemId)}
            >
              <span className="swatch" style={{ background: hex(empireColor(i)) }} />
              {e.name}
              {e.eliminated && <span className="muted"> · eliminated</span>}
              {e.id === PLAYER_ID ? (
                <span className="muted"> · {system(e.homeSystemId)}</span>
              ) : (
                !e.eliminated && (
                  <span className="muted" title={CONTENT.ai.personalities[personalityFor(game.seed, e.id)]!.description}>
                    {" "}
                    · {CONTENT.ai.personalities[personalityFor(game.seed, e.id)]!.name}
                  </span>
                )
              )}
            </button>
            {e.id === PLAYER_ID && (
              <button className="link manage" onClick={() => onOpenColony(e.homePlanetId)}>
                Manage homeworld →
              </button>
            )}
          </li>
        ))}
      </ul>

      <h3>Your fleets</h3>
      {fleets.length === 0 ? (
        <p className="muted small">None. Build ships at a colony with a shipyard.</p>
      ) : (
        <ul className="fleet-list">
          {fleets.map((f) => (
            <li key={f.id}>
              <button className={`row ${f.id === selectedFleet ? "active" : ""}`} onClick={() => onSelectFleet(f.id)}>
                <span>{f.name}</span>
                <span className="muted small">
                  {f.colonize !== null
                    ? "settling"
                    : f.route.length === 0
                      ? system(f.systemId)
                      : `→ ${system(f.route.at(-1)!)} · ${fleetEta(game, f)}t`}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="muted small">
        {game.empires.find((e) => e.id === PLAYER_ID)!.explored.length} of {game.galaxy.systems.length} stars explored
      </p>
    </aside>
  );
}
