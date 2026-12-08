import { type GameState, type Planet, findColony } from "@game/sim";
import { PLANET_COLORS, STAR_CLASS_LABEL, STAR_COLORS, ZONE_LABEL, capitalize, empireColor, hex } from "../render/palette";

export function StarBadge({ starClass }: { starClass: keyof typeof STAR_COLORS }) {
  return (
    <span className="star-badge">
      <span className="dot" style={{ background: hex(STAR_COLORS[starClass]), color: hex(STAR_COLORS[starClass]) }} />
      {STAR_CLASS_LABEL[starClass]} <span className="muted">· class {starClass}</span>
    </span>
  );
}

/** The empire whose homeworld this planet is, if any. */
export function homeOwner(game: GameState, planetId: number) {
  const i = game.empires.findIndex((e) => e.homePlanetId === planetId);
  return i === -1 ? null : { empire: game.empires[i]!, color: empireColor(i) };
}

export function PlanetRow({ game, planet }: { game: GameState; planet: Planet }) {
  const owner = homeOwner(game, planet.id);
  const colony = findColony(game, planet.id);
  return (
    <>
      <span className="planet-dot" style={{ background: hex(PLANET_COLORS[planet.kind]) }} />
      <span className="planet-name">{planet.name}</span>
      <span className="muted">
        {capitalize(planet.size)} {planet.kind === "gas" ? "gas giant" : planet.kind} · {ZONE_LABEL[planet.zone]}
      </span>
      {owner && (
        <span className="home-tag" style={{ borderColor: hex(owner.color), color: hex(owner.color) }}>
          Home{colony ? ` · ${colony.population} pop` : ""}
        </span>
      )}
    </>
  );
}
