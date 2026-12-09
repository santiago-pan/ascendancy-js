import { personalityFor } from "@game/ai";
import { CONTENT } from "@game/content";
import { type FleetId, type GameState, type PlanetId, type SystemId, keystoneSites, stanceBetween } from "@game/sim";
import { fleetEta, myFleets } from "../game/knowledge";
import { PLAYER_ID } from "../game/player";
import { empireColor, hex } from "../render/palette";

interface Props {
  game: GameState;
  selectedFleet: FleetId | null;
  onSelectSystem(id: SystemId): void;
  onSelectFleet(id: FleetId): void;
  onOpenColony(id: PlanetId): void;
  onOpenDiplomacy(): void;
}

const STANCE_LABEL = { neutral: "neutral", war: "at war", peace: "at peace", alliance: "allied" } as const;

export function EmpireLegend({ game, selectedFleet, onSelectSystem, onSelectFleet, onOpenColony, onOpenDiplomacy }: Props) {
  const fleets = myFleets(game);
  const system = (id: SystemId) => game.galaxy.systems[id]!.name;
  const gates = keystoneSites(game);
  return (
    <aside className="legend panel">
      <h3>
        Empires{" "}
        <button className="link small" onClick={onOpenDiplomacy} title="Open diplomacy (E)">
          diplomacy →
        </button>
      </h3>
      <ul>
        {game.empires.map((e, i) => {
          const stance = e.id === PLAYER_ID ? null : stanceBetween(game, PLAYER_ID, e.id);
          const known = stance !== "unmet";
          const species = CONTENT.species[e.species]!;
          const persona = CONTENT.ai.personalities[personalityFor(game, e.id)]!;
          return (
            <li key={e.id}>
              <button
                className={`link ${e.eliminated ? "eliminated" : ""}`}
                onClick={() => onSelectSystem(e.homeSystemId)}
              >
                <span className="swatch" style={{ background: hex(empireColor(i)) }} />
                {e.name}
                {e.eliminated && <span className="muted"> · eliminated</span>}
                {e.id === PLAYER_ID && <span className="muted"> · {system(e.homeSystemId)}</span>}
              </button>
              {!e.eliminated && (
                <div className="legend-sub muted small">
                  {known ? (
                    <span title={`${species.description} ${species.abilityText}`}>{species.name}</span>
                  ) : (
                    <span>not yet met</span>
                  )}
                  {e.id !== PLAYER_ID && known && <span title={persona.description}> · {persona.name}</span>}
                  {stance && stance !== "unmet" && <span className={`stance ${stance}`}> · {STANCE_LABEL[stance]}</span>}
                </div>
              )}
              {gates
                .filter((g) => g.empireId === e.id)
                .map((g) => (
                  <button
                    key={g.planetId}
                    className="link manage keystone-warning"
                    onClick={() => onSelectSystem(game.galaxy.planets[g.planetId]!.systemId)}
                    title="Whoever completes a Keystone Gate wins"
                  >
                    Keystone Gate at {game.galaxy.planets[g.planetId]!.name} · {g.percent}%
                  </button>
                ))}
              {e.id === PLAYER_ID && (
                <button className="link manage" onClick={() => onOpenColony(e.homePlanetId)}>
                  Manage homeworld →
                </button>
              )}
            </li>
          );
        })}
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
                      : `→ ${system(f.route.at(-1)!)} · ${fleetEta(game, f)}c`}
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
