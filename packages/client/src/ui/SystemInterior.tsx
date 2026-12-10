import {
  type Command,
  type GameState,
  type PlanetId,
  type SystemId,
  canSettle,
  colonyDefense,
  findColony,
  garrison,
  fleetStats,
  isStationary,
} from "@game/sim";
import { colorOf, isExplored, knownFleets, myFleets, player } from "../game/knowledge";
import { PLAYER_ID } from "../game/player";
import { PLANET_COLORS, ZONE_LABEL, capitalize, hex } from "../render/palette";
import { PlanetRow, StarBadge, planetOwner } from "./common";
import { useLayoutEffect, useRef, useState } from "react";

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
  onCommand(command: Command): void;
  /** Where the selected planet is in the window, so the panel can keep off it. */
  planetAt: { x: number; y: number } | null;
}

/** Gap kept between the panel and a planet it moves away from, in pixels. */
const CLEARANCE = 40;

export function SystemInterior({ game, systemId, selectedPlanet, onSelectPlanet, onOpenColony, onCommand, planetAt }: Props) {
  // The panel sits on the right, and moves to the left when the planet you picked is behind it (and back).
  const panel = useRef<HTMLElement>(null);
  const [onLeft, setOnLeft] = useState(false);
  useLayoutEffect(() => {
    if (!planetAt || !panel.current) return;
    const reach = panel.current.offsetWidth + 12 + CLEARANCE;
    if (!onLeft && planetAt.x > window.innerWidth - reach) setOnLeft(true);
    else if (onLeft && planetAt.x < reach) setOnLeft(false);
  }, [planetAt, onLeft]);
  const side = `side panel${onLeft ? " on-left" : ""}`;

  const { galaxy } = game;
  const system = galaxy.systems[systemId]!;
  const planet = selectedPlanet === null ? null : galaxy.planets[selectedPlanet]!;
  const owner = planet ? planetOwner(game, planet.id) : null;
  const me = player(game);
  const settlers = myFleets(game).filter(
    (f) => f.systemId === systemId && isStationary(f) && fleetStats(me, f).colonizers.length > 0,
  );
  const mine = myFleets(game).filter((f) => f.systemId === systemId && isStationary(f));
  const orbiting = planet ? knownFleets(game).filter((f) => f.systemId === systemId && isStationary(f) && f.orbit === planet.id) : [];
  const couldFly = planet ? mine.filter((f) => f.orbit !== planet.id && f.colonize === null && f.invade === null) : [];

  if (!isExplored(game, systemId)) {
    return (
      <aside className={side} ref={panel}>
        <h3>Unexplored</h3>
        <p className="muted small">No survey data. Send a ship here to see what orbits this star.</p>
      </aside>
    );
  }

  return (
    <aside className={side} ref={panel}>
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
                <dt>{owner.home ? "Homeworld" : "Colony"}</dt>
                <dd style={{ color: hex(owner.color) }}>
                  {owner.empire.name} · {owner.colony.population} pop
                </dd>
                <dt>Defence</dt>
                <dd>
                  {(() => {
                    const d = colonyDefense(owner.colony);
                    return `${d.attack > 0 ? `guns ${d.attack}` : "no guns"} · ${d.structure} structure${
                      d.shield ? ` · shield ${d.shield}` : ""
                    } · garrison ${garrison(owner.colony)}`;
                  })()}
                </dd>
              </>
            )}
          </dl>
          {orbiting.length > 0 && (
            <p className="small orbiting">
              In orbit:{" "}
              {orbiting.map((f, i) => (
                <span key={f.id} style={{ color: hex(colorOf(game, f.empireId)) }}>
                  {i > 0 ? ", " : ""}
                  {f.name}
                </span>
              ))}
            </p>
          )}
          {couldFly.length > 0 && (
            <div className="orbit-options">
              <span className="muted tiny">Fly here this cycle</span>
              {couldFly.map((f) => (
                <button
                  key={f.id}
                  className={`chip${f.bound === planet.id ? " active" : ""}`}
                  onClick={() =>
                    onCommand({ type: "MoveInSystem", fleetId: f.id, planetId: f.bound === planet.id ? (f.orbit ?? planet.id) : planet.id })
                  }
                >
                  {f.name}
                </button>
              ))}
            </div>
          )}
          {(() => {
            const colony = findColony(game, planet.id);
            if (colony?.empireId === PLAYER_ID) {
              return (
                <button className="primary" onClick={() => onOpenColony(planet.id)}>
                  Manage colony
                </button>
              );
            }
            if (colony || canSettle(planet, player(game))) {
              const settling = settlers.find((f) => f.colonize === planet.id);
              return (
                <>
                  {!colony &&
                    (settling ? (
                      <p className="small">
                        {settling.orbit === planet.id
                          ? `${settling.name} settles here at the end of the cycle.`
                          : `${settling.name} flies here this cycle and settles it the cycle after.`}{" "}
                        <button
                          className="link"
                          onClick={() => onCommand({ type: "MoveFleet", fleetId: settling.id, to: settling.systemId })}
                        >
                          Cancel
                        </button>
                      </p>
                    ) : (
                      settlers.map((f) => (
                        <button
                          key={f.id}
                          className="primary"
                          onClick={() => onCommand({ type: "Colonize", fleetId: f.id, planetId: planet.id })}
                        >
                          Settle with {f.name}
                          {f.orbit === planet.id ? "" : " · 2 cycles"}
                        </button>
                      ))
                    ))}
                  <button className="primary secondary" onClick={() => onOpenColony(planet.id)}>
                    {colony ? "View colony" : "Survey surface"}
                  </button>
                </>
              );
            }
            return (
              <>
                <p className="muted small">Only a species at home in crushing skies could settle a gas giant.</p>
                <button className="primary secondary" onClick={() => onOpenColony(planet.id)}>
                  Survey surface
                </button>
              </>
            );
          })()}
        </section>
      )}
    </aside>
  );
}
