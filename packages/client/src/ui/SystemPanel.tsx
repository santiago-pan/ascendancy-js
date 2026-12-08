import type { GameState, PlanetId, SystemId } from "@game/sim";
import { empireColor, hex } from "../render/palette";
import { PlanetRow, StarBadge } from "./common";

interface Props {
  game: GameState;
  systemId: SystemId;
  onSelectSystem(id: SystemId): void;
  onEnter(id: SystemId, planet?: PlanetId | null): void;
  onClose(): void;
}

export function SystemPanel({ game, systemId, onSelectSystem, onEnter, onClose }: Props) {
  const { galaxy } = game;
  const system = galaxy.systems[systemId]!;
  const homeIndex = game.empires.findIndex((e) => e.homeSystemId === systemId);
  const lanes = galaxy.lanes
    .filter((l) => l.a === systemId || l.b === systemId)
    .map((l) => ({ to: l.a === systemId ? l.b : l.a, length: l.length }))
    .sort((x, y) => x.length - y.length);

  return (
    <aside className="side panel">
      <button className="close" onClick={onClose} aria-label="Close">
        ×
      </button>
      <h2>{system.name}</h2>
      <StarBadge starClass={system.starClass} />
      {homeIndex !== -1 && (
        <p className="home-line" style={{ color: hex(empireColor(homeIndex)) }}>
          Home system of {game.empires[homeIndex]!.name}
        </p>
      )}

      <h3>Planets</h3>
      <ul className="planet-list">
        {system.planetIds.map((pid) => (
          <li key={pid}>
            <button className="row" onClick={() => onEnter(systemId, pid)}>
              <PlanetRow game={game} planet={galaxy.planets[pid]!} />
            </button>
          </li>
        ))}
      </ul>

      <h3>Star lanes</h3>
      <ul className="lane-list">
        {lanes.map(({ to, length }) => (
          <li key={to}>
            <button className="row" onClick={() => onSelectSystem(to)}>
              <span>{galaxy.systems[to]!.name}</span>
              <span className="muted">{length} ly</span>
            </button>
          </li>
        ))}
      </ul>

      <button className="primary" onClick={() => onEnter(systemId)}>
        Enter system <kbd>Enter</kbd>
      </button>
    </aside>
  );
}
