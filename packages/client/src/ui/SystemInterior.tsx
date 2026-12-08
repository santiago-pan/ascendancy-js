import { type GameState, type PlanetId, type SystemId, canSettle, findColony } from "@game/sim";
import { PLAYER_ID } from "../game/player";
import { PLANET_COLORS, ZONE_LABEL, capitalize, hex } from "../render/palette";
import { PlanetRow, StarBadge, homeOwner } from "./common";

export function SystemHeader({ game, systemId, onBack }: { game: GameState; systemId: SystemId; onBack(): void }) {
  const system = game.galaxy.systems[systemId]!;
  return (
    <header className="topbar panel">
      <button onClick={onBack}>
        ← Cluster <kbd>Esc</kbd>
      </button>
      <div className="brand">{system.name}</div>
      <StarBadge starClass={system.starClass} />
    </header>
  );
}

interface Props {
  game: GameState;
  systemId: SystemId;
  selectedPlanet: PlanetId | null;
  onSelectPlanet(id: PlanetId | null): void;
  onOpenColony(id: PlanetId): void;
}

export function SystemInterior({ game, systemId, selectedPlanet, onSelectPlanet, onOpenColony }: Props) {
  const { galaxy } = game;
  const system = galaxy.systems[systemId]!;
  const planet = selectedPlanet === null ? null : galaxy.planets[selectedPlanet]!;
  const owner = planet ? homeOwner(game, planet.id) : null;

  return (
    <aside className="side panel">
      <h3>Planets</h3>
      <ul className="planet-list">
        {system.planetIds.map((pid) => (
          <li key={pid}>
            <button
              className={`row ${pid === selectedPlanet ? "active" : ""}`}
              onClick={() => onSelectPlanet(pid === selectedPlanet ? null : pid)}
            >
              <PlanetRow game={game} planet={galaxy.planets[pid]!} />
            </button>
          </li>
        ))}
      </ul>

      {planet && (
        <section className="planet-detail">
          <h2>
            <span className="planet-dot big" style={{ background: hex(PLANET_COLORS[planet.kind]) }} />
            {planet.name}
          </h2>
          <dl>
            <dt>Type</dt>
            <dd>{planet.kind === "gas" ? "Gas giant" : capitalize(planet.kind)}</dd>
            <dt>Size</dt>
            <dd>{capitalize(planet.size)}</dd>
            <dt>Orbit</dt>
            <dd>
              {planet.orbit} · {ZONE_LABEL[planet.zone]}
            </dd>
            {owner && (
              <>
                <dt>Homeworld</dt>
                <dd style={{ color: hex(owner.color) }}>{owner.empire.name}</dd>
              </>
            )}
          </dl>
          {(() => {
            const colony = findColony(game, planet.id);
            if (colony?.empireId === PLAYER_ID) {
              return (
                <button className="primary" onClick={() => onOpenColony(planet.id)}>
                  Manage colony
                </button>
              );
            }
            if (colony || canSettle(planet)) {
              return (
                <button className="primary secondary" onClick={() => onOpenColony(planet.id)}>
                  {colony ? "View colony" : "Survey surface"}
                </button>
              );
            }
            return <p className="muted small">Gas giants have no surface to settle.</p>;
          })()}
        </section>
      )}
    </aside>
  );
}
