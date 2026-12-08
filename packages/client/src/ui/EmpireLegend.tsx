import type { GameState, PlanetId, SystemId } from "@game/sim";
import { PLAYER_ID } from "../game/player";
import { empireColor, hex } from "../render/palette";

interface Props {
  game: GameState;
  onSelectSystem(id: SystemId): void;
  onOpenColony(id: PlanetId): void;
}

export function EmpireLegend({ game, onSelectSystem, onOpenColony }: Props) {
  return (
    <aside className="legend panel">
      <h3>Empires</h3>
      <ul>
        {game.empires.map((e, i) => (
          <li key={e.id}>
            <button className="link" onClick={() => onSelectSystem(e.homeSystemId)}>
              <span className="swatch" style={{ background: hex(empireColor(i)) }} />
              {e.name}
              <span className="muted"> · {game.galaxy.systems[e.homeSystemId]!.name}</span>
            </button>
            {e.id === PLAYER_ID && (
              <button className="link manage" onClick={() => onOpenColony(e.homePlanetId)}>
                Manage homeworld →
              </button>
            )}
          </li>
        ))}
      </ul>
      <p className="muted small">
        {game.galaxy.systems.length} stars · {game.galaxy.lanes.length} lanes · {game.galaxy.planets.length} planets
      </p>
    </aside>
  );
}
