import type { FleetId, GameState, PlanetId, SystemId } from "@game/sim";
import { colorOf, empireName, fleetEta, isExplored, knownColonies, knownFleets } from "../game/knowledge";
import { PLAYER_ID } from "../game/player";
import { hex } from "../render/palette";
import { PlanetRow, StarBadge } from "./common";

interface Props {
  game: GameState;
  systemId: SystemId;
  onSelectSystem(id: SystemId): void;
  onEnter(id: SystemId, planet?: PlanetId | null): void;
  onSelectFleet(id: FleetId): void;
  onClose(): void;
}

export function SystemPanel({ game, systemId, onSelectSystem, onEnter, onSelectFleet, onClose }: Props) {
  const { galaxy } = game;
  const system = galaxy.systems[systemId]!;
  const explored = isExplored(game, systemId);
  const home = knownColonies(game).find(
    (c) => galaxy.planets[c.planetId]!.systemId === systemId && game.empires.some((e) => e.homePlanetId === c.planetId),
  );
  const fleets = knownFleets(game).filter((f) => f.systemId === systemId && f.progress === 0);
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
      {home && (
        <p className="home-line" style={{ color: hex(colorOf(game, home.empireId)) }}>
          Home system of {empireName(game, home.empireId)}
        </p>
      )}

      <h3>Planets</h3>
      {explored ? (
        <ul className="planet-list">
          {system.planetIds.map((pid) => (
            <li key={pid}>
              <button className="row" onClick={() => onEnter(systemId, pid)}>
                <PlanetRow game={game} planet={galaxy.planets[pid]!} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">Unexplored. Send a ship here to survey it.</p>
      )}

      {fleets.length > 0 && (
        <>
          <h3>Fleets here</h3>
          <ul className="fleet-list">
            {fleets.map((f) => (
              <li key={f.id}>
                {f.empireId === PLAYER_ID ? (
                  <button className="row" onClick={() => onSelectFleet(f.id)}>
                    <span>{f.name}</span>
                    <span className="muted small">
                      {f.ships.length} ship{f.ships.length === 1 ? "" : "s"}
                      {f.route.length > 0 ? ` · leaving, ${fleetEta(game, f)}t` : ""}
                    </span>
                  </button>
                ) : (
                  <div className="row static">
                    <span style={{ color: hex(colorOf(game, f.empireId)) }}>{empireName(game, f.empireId)}</span>
                    <span className="muted small">
                      {f.ships.length} ship{f.ships.length === 1 ? "" : "s"}
                    </span>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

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
